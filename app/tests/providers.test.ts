import http from "node:http";
import https from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderInput } from "../src/shared/types.ts";
import { ACTIVE_STEPS, LAST_STEP, STEPS } from "../src/shared/steps.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest, loginOnlyEnv } from "../src/server/providers/claude-code.ts";
import { SimulatedProvider, simulatedHypothesis } from "../src/server/providers/simulated.ts";
import { ProviderError } from "../src/server/providers/types.ts";
import { maskKey } from "../src/server/secrets/key-store.ts";
import { makeEngine } from "./helpers.ts";
import { withoutBoard } from "./helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

const TRIGGER = "Design a parking solution";

function input(step: number, previous: ProviderInput["previous"] = []): ProviderInput {
  const def = STEPS[step]!;
  return { trigger: TRIGGER, block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous, language: "en" };
}

afterEach(() => vi.restoreAllMocks());

describe("Simulated provider", () => {
  it("AC-09: gives the questions of every step with no network access", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new Error("network used");
    });
    const httpSpy = vi.spyOn(http, "request").mockImplementation(() => {
      throw new Error("network used");
    });
    const httpsSpy = vi.spyOn(https, "request").mockImplementation(() => {
      throw new Error("network used");
    });
    const { engine, store } = makeEngine();
    const product = store.createProduct("Mall parking");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    engine.setUserPerson(id, "Ana"); // CHG-034: Block B follows
    // CHG-026: the steps of the flow; Next passes over the retired steps 7 and 8.
    for (const { id: step, mode } of ACTIVE_STEPS) {
      expect(engine.view(id).currentStep).toBe(step);
      // CHG-028: the note step asks the provider for nothing.
      if (mode === "note") {
        engine.next(id);
        continue;
      }
      const v = await engine.ensureSuggestions(id);
      expect(v.steps[step]!.error).toBeNull();
      // CHG-017/CHG-019: steps 1 and 2 have one question; CHG-029: every skill step has one too.
      expect(v.steps[step]!.suggestions!.filter((s) => s.kind === "question")).toHaveLength(step === 4 ? 2 : step === 0 || step === 5 ? 3 : 1);
      // CHG-029: the skill steps build on proposals the person reacted to (a player, stages, pains).
      const proposal = v.steps[step]!.suggestions!.find((s) => s.kind === "hypothesis");
      if (step >= 9 && proposal) {
        engine.toggleTick(id, proposal.index);
        engine.addAnswer(id, `answer ${step}`);
      } else engine.addAnswer(id, `answer ${step}`, `question ${step}`);
      engine.next(id);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(httpSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
  });

  it("builds on the latest answer using the interviewee's own words", async () => {
    const q = await new SimulatedProvider().suggest(
      input(1, [{ step: 0, stepName: "Clarify the request", asked: "What kind?", answer: "A physical car park next to the shopping mall, for weekends", kind: "question" as const }]),
      { model: "default", simulatedMode: "normal" },
    );
    expect(q.questions[2]).toBe('You said "A physical car park next to the shopping…". Can you tell me more about that?');
  });

  it("CHG-005: no hypothesis without an answer in this block; in block B it never carries block A answers", () => {
    expect(simulatedHypothesis(input(0))).toBeNull();
    const a = { step: 2, stepName: "Business goal", asked: "Goal?", answer: "More spending in the shops", kind: "question" as const };
    expect(simulatedHypothesis(input(11, [a]))).toBeNull();
    const b = { step: 11, stepName: "Context and habits", asked: "Last time?", answer: "I drove around for twenty minutes", kind: "question" as const };
    const h = simulatedHypothesis(input(12, [a, b]))!;
    expect(h).toContain("I drove around for twenty minutes");
    expect(h).not.toContain("spending");
  });

  it("AC-12: fail and timeout modes raise typed errors", async () => {
    const p = new SimulatedProvider();
    await expect(p.suggest(input(0), { model: "default", simulatedMode: "fail" })).rejects.toMatchObject({ code: "unavailable" });
    await expect(p.suggest(input(0), { model: "default", simulatedMode: "timeout" })).rejects.toMatchObject({ code: "timeout" });
  });

  it("AC-12: after a failure the PM can still answer with an own question, and Retry works once fixed (R8)", async () => {
    const { engine, store, settings } = makeEngine();
    settings.update({ simulatedMode: "fail" });
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    engine.setUserPerson(id, "Ana"); // CHG-034: Block B follows
    let v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.suggestions).toBeNull();
    expect(v.steps[0]!.error).toMatchObject({ code: "unavailable" });
    v = engine.addAnswer(id, "Both", "Physical or digital?");
    expect(v.cards).toHaveLength(1);
    settings.update({ simulatedMode: "normal" });
    v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.error).toBeNull();
    // CHG-044: the own card uses round 1, so round 2 is written too: three round 1 questions, two in round 2.
    expect(v.steps[0]!.suggestions!.filter((s) => s.kind === "question" && s.meta?.round !== 2)).toHaveLength(3);
    expect(v.steps[0]!.suggestions!.filter((s) => s.kind === "question" && s.meta?.round === 2)).toHaveLength(2);
  });
});

function fakeRunner(result: { exitCode?: number; stdout?: string; stderr?: string } | Error) {
  const requests: RunRequest[] = [];
  const runner: ProcessRunner = async (req) => {
    requests.push(req);
    if (result instanceof Error) throw result;
    return { exitCode: result.exitCode ?? 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  return { runner, requests };
}

const ok = (questions: string[], hypothesis: string | null = null) =>
  JSON.stringify({ type: "result", is_error: false, result: "", structured_output: { questions, hypothesis } });

describe("Claude Code provider", () => {
  const env = { PATH: "/bin", ANTHROPIC_API_KEY: "sk-ant-secret", ANTHROPIC_BASE_URL: "http://proxy", CLAUDE_CODE_SIMPLE: "1", CLAUDECODE: "1", HOME: "/home/pm" };

  it("AC-16: runs claude with the chosen model, tools off, prompt on stdin, and no API key", async () => {
    const { runner, requests } = fakeRunner({ stdout: ok(["a?", "b?", "c?"]) });
    const p = new ClaudeCodeProvider(runner, "claude", 1000, env);
    const q1 = await p.suggest(input(1), { model: "sonnet", simulatedMode: "normal", apiKey: "sk-should-never-be-used" });
    await p.suggest(input(2), { model: "haiku", simulatedMode: "normal" });
    expect(q1).toEqual({ questions: ["a?", "b?", "c?"], hypothesis: null });

    const [r1, r2] = requests;
    expect(r1!.command).toBe("claude");
    expect(r1!.args.slice(0, 3)).toEqual(["--print", "--model", "sonnet"]);
    expect(r2!.args.slice(0, 3)).toEqual(["--print", "--model", "haiku"]);
    expect(r1!.args).toEqual(expect.arrayContaining(["--output-format", "json", "--json-schema", "--tools", "", "--no-session-persistence"]));
    expect(r1!.args).not.toContain("--bare");
    expect(r1!.stdin).toContain(`Trigger: ${TRIGGER}`);
    expect(r1!.stdin).toContain("Current step: 1 — Mission and vision");
    expect(r1!.env).toEqual({ PATH: "/bin", HOME: "/home/pm" });
    expect(JSON.stringify(requests)).not.toContain("sk-");
  });

  it("strips API keys and inherited session variables from the child environment", () => {
    expect(loginOnlyEnv(env)).toEqual({ PATH: "/bin", HOME: "/home/pm" });
  });

  it("reads questions from a JSON string result as a fallback", async () => {
    const stdout = JSON.stringify({ is_error: false, result: JSON.stringify({ questions: ["x?", "y?", "z?"] }) });
    const p = new ClaudeCodeProvider(fakeRunner({ stdout }).runner, "claude", 1000, env);
    await expect(p.suggest(input(0), { model: "haiku", simulatedMode: "normal" })).resolves.toEqual({ questions: ["x?", "y?", "z?"], hypothesis: null });
  });

  it("AC-17: a missing claude command says it is not installed", async () => {
    const enoent = Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" });
    const p = new ClaudeCodeProvider(fakeRunner(enoent).runner, "claude", 1000, env);
    const err = await p.suggest(input(0), { model: "haiku", simulatedMode: "normal" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ code: "unavailable", message: expect.stringContaining("not installed") });
  });

  it("AC-17: a not-logged-in reply (exit code 0) says to sign in", async () => {
    const stdout = JSON.stringify({ type: "result", is_error: true, result: "Not logged in · Please run /login" });
    const p = new ClaudeCodeProvider(fakeRunner({ exitCode: 0, stdout }).runner, "claude", 1000, env);
    await expect(p.suggest(input(0), { model: "haiku", simulatedMode: "normal" })).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("not logged in"),
    });
  });

  it("rejects malformed output and wrong question counts", async () => {
    const bad = new ClaudeCodeProvider(fakeRunner({ stdout: "not json" }).runner, "claude", 1000, env);
    await expect(bad.suggest(input(0), { model: "haiku", simulatedMode: "normal" })).rejects.toMatchObject({ code: "invalid-output" });
    const two = new ClaudeCodeProvider(fakeRunner({ stdout: ok(["a?", "b?"]) }).runner, "claude", 1000, env);
    await expect(two.suggest(input(0), { model: "haiku", simulatedMode: "normal" })).rejects.toMatchObject({ code: "invalid-output" });
  });

  it("CHG-005: returns the hypothesis; empty means none; one that repeats a question is rejected", async () => {
    const run = (stdout: string) => new ClaudeCodeProvider(fakeRunner({ stdout }).runner, "claude", 1000, env).suggest(input(0), { model: "haiku", simulatedMode: "normal" });
    await expect(run(ok(["a?", "b?", "c?"], " I'm assuming X. Is that right? "))).resolves.toEqual({
      questions: ["a?", "b?", "c?"],
      hypothesis: "I'm assuming X. Is that right?",
    });
    await expect(run(ok(["a?", "b?", "c?"], "  "))).resolves.toMatchObject({ hypothesis: null });
    await expect(run(ok(["a?", "b?", "c?"], "b?"))).rejects.toMatchObject({ code: "invalid-output" });
  });

  it("CHG-005: the schema asks for a hypothesis that may be null", async () => {
    const { runner, requests } = fakeRunner({ stdout: ok(["a?", "b?", "c?"]) });
    await new ClaudeCodeProvider(runner, "claude", 1000, env).suggest(input(0), { model: "haiku", simulatedMode: "normal" });
    const args = requests[0]!.args;
    const schema = JSON.parse(args[args.indexOf("--json-schema") + 1]!) as { properties: { hypothesis: { type: string[] } } };
    expect(schema.properties.hypothesis.type).toEqual(["string", "null"]);
  });

  it("maps a runner timeout to a timeout error", async () => {
    const timeout = Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
    const p = new ClaudeCodeProvider(fakeRunner(timeout).runner, "claude", 1000, env);
    await expect(p.suggest(input(0), { model: "haiku", simulatedMode: "normal" })).rejects.toMatchObject({ code: "timeout" });
  });
});

describe("API key masking (R7)", () => {
  it("never shows more than the last four characters", () => {
    expect(maskKey("sk-ant-api03-abcdefghijklmnop")).toBe("••••••••mnop");
    expect(maskKey("short")).toBe("••••••••");
  });

  it("settings expose only the masked key and pass it to no current provider", () => {
    const { settings } = makeEngine();
    const view = settings.update({ apiKey: "sk-ant-api03-abcdefghijklmnop" });
    expect(view.apiKeyMasked).toBe("••••••••mnop");
    expect(JSON.stringify(view)).not.toContain("abcdefghijkl");
    expect(settings.callOptions().apiKey).toBeUndefined();
    expect(settings.update({ apiKey: null }).apiKeyMasked).toBeNull();
  });
});

describe("providers offered to the PM", () => {
  it("hides Simulated unless DC_SIMULATED=1, and defaults to Claude Code with sonnet", async () => {
    const { defaultProviders } = await import("../src/server/server.ts");
    expect(defaultProviders({}).map((p) => p.id)).toEqual(["claude-code"]);
    expect(defaultProviders({ DC_SIMULATED: "1" }).map((p) => p.id)).toEqual(["claude-code", "simulated"]);

    const { openDb } = await import("../src/server/storage/db.ts");
    const { Store } = await import("../src/server/storage/store.ts");
    const { ProviderRegistry } = await import("../src/server/providers/registry.ts");
    const { SettingsService } = await import("../src/server/settings.ts");
    const settings = new SettingsService(new Store(openDb(":memory:")), new ProviderRegistry(defaultProviders({ DC_SIMULATED: "1" })));
    expect(settings.view()).toMatchObject({ provider: "claude-code", model: "sonnet" });
  });

  it("the Simulated provider no longer pastes the trigger in quotes", async () => {
    const q = await new SimulatedProvider().suggest(input(0), { model: "default", simulatedMode: "normal" });
    expect([...q.questions, q.hypothesis ?? ""].join(" ")).not.toContain(TRIGGER);
  });
});
