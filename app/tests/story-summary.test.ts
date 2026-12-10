import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProviderInput } from "../src/shared/types.ts";
import { STEPS } from "../src/shared/steps.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { STORY_SYSTEM_PROMPT, SUMMARY_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError, checkStory, checkSummary } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-006b: story line and Block A summary. Test names carry the spec's AC ids. */

const TRIGGER = "We want a car park for our new mall";

function input(previous: ProviderInput["previous"] = []): ProviderInput {
  const def = STEPS[2]!;
  return { trigger: TRIGGER, block: "A", step: { id: def.id, name: def.name, purpose: def.purpose }, previous, language: "en" };
}

const card = (answer: string) => ({
  step: 2,
  stepName: "Business goal",
  asked: "More visits and longer stays in the shops.",
  answer,
  kind: "proposal" as const,
});

type Outcome = string | ProviderError | Promise<string>;

/** A provider whose story and summary results come from queues: text, an error, or a pending promise. */
class ReadBackProvider extends RecordingProvider {
  readonly stories: Outcome[] = [];
  readonly summaries: Outcome[] = [];

  constructor() {
    super("readback");
  }

  override async tellStory(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    await super.tellStory(input, options);
    return this.next(this.stories, `story ${this.storyCalls.length}`);
  }

  override async summarizeBlockA(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    await super.summarizeBlockA(input, options);
    return this.next(this.summaries, `summary ${this.summaryCalls.length}`);
  }

  private async next(queue: Outcome[], fallback: string): Promise<string> {
    const item = queue.shift() ?? fallback;
    if (item instanceof ProviderError) throw item;
    return item;
  }
}

function session(entry: "A" | "B" = "A") {
  const provider = new ReadBackProvider();
  const ctx = makeEngine([provider]);
  ctx.settings.update({ provider: provider.id });
  const id = ctx.engine.createSession(ctx.store.createProduct("Mall").id, "Mall owner", TRIGGER, entry).session.id;
  return { ...ctx, provider, id };
}

/** Moves the session from its current step to `step` with Next. */
function goTo(engine: ReturnType<typeof session>["engine"], id: string, step: number) {
  while (engine.view(id).currentStep < step) engine.next(id);
}

function deferred() {
  let resolve!: (v: string) => void;
  const promise = new Promise<string>((r) => (resolve = r));
  return { promise, resolve };
}

describe("story and summary checks (CHG-006b)", () => {
  it("checkStory accepts one short line and rejects empty, long, multi-line or unsaid numbers (AC-06)", () => {
    expect(checkStory("  The mall wants more weekend visits.  ", input())).toBe("The mall wants more weekend visits.");
    for (const bad of ["", "   ", "a".repeat(201), "First line\nsecond line", "The mall wants 30% more visits."]) {
      expect(() => checkStory(bad, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
    expect(checkStory("Weekends matter, 2 days a week.", input([card("Weekends: 2 days a week")]))).toContain("2 days");
  });

  it("checkSummary accepts a paragraph and rejects empty, long or unsaid numbers", () => {
    expect(checkSummary("For first-time drivers. The pain is circling. The first bet is guidance.", input())).toContain("circling");
    for (const bad of ["", "a".repeat(801), "Thousands of drivers circle every weekend."]) {
      expect(() => checkSummary(bad, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
  });
});

describe("providers (CHG-006b)", () => {
  it("AC-04 (simulated): the story and the summary use the cards", async () => {
    const p = new SimulatedProvider();
    const opts = { model: "default", simulatedMode: "normal" as const };
    expect(await p.tellStory(input([card("Yes, but weekends are what matter")]), opts)).toContain("weekends");
    expect(await p.summarizeBlockA(input([card("Yes, but weekends are what matter")]), opts)).toContain("weekends");
    await expect(p.tellStory(input(), { ...opts, simulatedMode: "fail" })).rejects.toMatchObject({ code: "unavailable" });
  });

  it("Claude Code uses the story and summary prompts and schemas, and checks the result", async () => {
    const requests: RunRequest[] = [];
    const reply = (structured: unknown): ProcessRunner => async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: structured }), stderr: "" };
    };
    const opts = { model: "sonnet", simulatedMode: "normal" as const };
    const story = await new ClaudeCodeProvider(reply({ story: "The mall wants weekend visits." }), "claude", 1000, { PATH: "/bin" }).tellStory(input([card("Agreed")]), opts);
    expect(story).toBe("The mall wants weekend visits.");
    const summary = await new ClaudeCodeProvider(reply({ summary: "For drivers. Circling. Guidance." }), "claude", 1000, { PATH: "/bin" }).summarizeBlockA(input([card("Agreed")]), opts);
    expect(summary).toBe("For drivers. Circling. Guidance.");
    const prompts = requests.map((r) => r.args[r.args.indexOf("--system-prompt") + 1]);
    expect(prompts).toEqual([STORY_SYSTEM_PROMPT, SUMMARY_SYSTEM_PROMPT]);
    await expect(
      new ClaudeCodeProvider(reply({ story: "Malls lose 30% of visitors." }), "claude", 1000, { PATH: "/bin" }).tellStory(input([card("Agreed")]), opts),
    ).rejects.toMatchObject({ code: "invalid-output" });
  });

  it("the story prompt keeps to what was said and never looks ahead", () => {
    expect(STORY_SYSTEM_PROMPT).toContain("never say what comes next");
    expect(STORY_SYSTEM_PROMPT).toContain("Use only the trigger and the cards listed");
  });
});

describe("story line (CHG-006b)", () => {
  it("AC-01: an answer in Block A writes a story line in the background, shown in the view", async () => {
    const { engine, provider, id } = session();
    engine.addAnswer(id, "The physical car park", "What do you mean by car park?");
    expect(engine.view(id).story.updating).toBe(true);
    await engine.settle();
    expect(provider.storyCalls).toHaveLength(1);
    expect(engine.view(id).story).toEqual({ text: "story 1", updating: false, failed: false });
  });

  it("AC-02: with no Block A cards there is no story call and no story", async () => {
    const { engine, provider, id } = session();
    await engine.ensureSuggestions(id);
    engine.next(id);
    await engine.ensureSuggestions(id);
    await engine.settle();
    expect(provider.storyCalls).toHaveLength(0);
    expect(engine.view(id).story.text).toBeNull();
    await expect(engine.refreshStory(id)).rejects.toBeInstanceOf(EngineError);
  });

  it("AC-03: the story input holds the trigger and Block A cards only, at the last step with a card", async () => {
    const { engine, provider, id } = session();
    engine.addAnswer(id, "The physical car park", "What do you mean?");
    goTo(engine, id, 2);
    engine.addAnswer(id, "More weekend visits", "What does the mall want?");
    await engine.settle();
    const last = provider.storyCalls.at(-1)!;
    expect(last.trigger).toBe(TRIGGER);
    expect(last.step.id).toBe(2);
    expect(last.previous.map((p) => p.answer)).toEqual(["The physical car park", "More weekend visits"]);
    expect(JSON.stringify(last)).not.toMatch(/readback (q|say|why)/); // no options of any step

    // A Block B card never reaches the story, nor triggers a new one.
    goTo(engine, id, 15);
    engine.setUserPerson(id, "Ana"); // CHG-034
    await engine.settle();
    const before = provider.storyCalls.length;
    engine.addAnswer(id, "Last Saturday", "When was the last time?");
    await engine.settle();
    expect(provider.storyCalls).toHaveLength(before);
  });

  it("AC-04, AC-07: a new card and an edit write the story again", async () => {
    const { engine, provider, id } = session();
    await engine.ensureSuggestions(id);
    const c = engine.addAnswer(id, "Agreed", "It must not push traffic onto the neighbors' streets").cards[0]!;
    await engine.settle();
    expect(provider.storyCalls.at(-1)!.previous[0]).toMatchObject({ kind: "proposal" });
    engine.editCard(id, c.id, c.asked, "Yes, the council insists on it");
    await engine.settle();
    expect(provider.storyCalls).toHaveLength(2);
    expect(provider.storyCalls.at(-1)!.previous[0]).toMatchObject({ answer: "Yes, the council insists on it" });
  });

  it("AC-05: when two changes overlap, only the newer story is kept", async () => {
    const { engine, provider, id } = session();
    const slow = deferred();
    provider.stories.push(slow.promise, "newer story");
    engine.addAnswer(id, "First answer", "First?");
    engine.addAnswer(id, "Second answer", "Second?");
    await new Promise((r) => setTimeout(r, 10));
    slow.resolve("older story");
    await engine.settle();
    expect(engine.view(id).story).toEqual({ text: "newer story", updating: false, failed: false });
  });

  it("AC-06: an invalid story is retried once; a second failure keeps the last line and marks it failed; Retry works", async () => {
    const { engine, provider, id } = session();
    engine.addAnswer(id, "First answer", "First?");
    await engine.settle();
    const bad = () => new ProviderError("invalid-output", "too long");
    provider.stories.push(bad(), "retried story");
    engine.addAnswer(id, "Second answer", "Second?");
    await engine.settle();
    expect(engine.view(id).story).toEqual({ text: "retried story", updating: false, failed: false });

    provider.stories.push(bad(), bad());
    engine.addAnswer(id, "Third answer", "Third?");
    await engine.settle();
    expect(engine.view(id).story).toEqual({ text: "retried story", updating: false, failed: true });

    const v = await engine.refreshStory(id);
    expect(v.story.failed).toBe(false);
    expect(v.story.text).toMatch(/^story \d+$/);
  });

  it("a timeout is not retried", async () => {
    const { engine, provider, id } = session();
    provider.stories.push(new ProviderError("timeout", "slow"));
    engine.addAnswer(id, "First answer", "First?");
    await engine.settle();
    expect(provider.storyCalls).toHaveLength(1);
    expect(engine.view(id).story.failed).toBe(true);
  });
});

describe("Block A summary (CHG-006b)", () => {
  async function pastBlockA(how: "next" | "skip" = "next") {
    const ctx = session();
    ctx.engine.setUserPerson(ctx.id, "Ana"); // CHG-034: Block B follows
    ctx.engine.addAnswer(ctx.id, "The physical car park", "What do you mean?");
    goTo(ctx.engine, ctx.id, 10); // CHG-029: Block A ends at Segments and target
    if (how === "next") ctx.engine.next(ctx.id);
    else ctx.engine.skip(ctx.id);
    await ctx.engine.settle();
    return ctx;
  }

  it("AC-08: leaving the last Block A step (Segments and target, CHG-029) with Next writes the summary in the background", async () => {
    const { engine, provider, id } = await pastBlockA("next");
    expect(provider.summaryCalls).toHaveLength(1);
    expect(engine.view(id).summary).toEqual({ text: "summary 1", stale: false });
    expect(provider.summaryCalls[0]!.previous.every((p) => p.step <= 10)).toBe(true);
  });

  it("AC-08: leaving it with Skip writes it too", async () => {
    const { engine, id } = await pastBlockA("skip");
    expect(engine.view(id).summary?.text).toBe("summary 1");
  });

  it("AC-09: no summary for a session entered at Block B, or a Block A with no cards", async () => {
    const b = session("B");
    goTo(b.engine, b.id, 18);
    await b.engine.settle();
    expect(b.provider.summaryCalls).toHaveLength(0);
    await expect(b.engine.refreshSummary(b.id)).rejects.toMatchObject({ status: 400 });

    const empty = session();
    goTo(empty.engine, empty.id, 15);
    await empty.engine.settle();
    expect(empty.provider.summaryCalls).toHaveLength(0);
    expect(empty.engine.view(empty.id).summary).toBeNull();
  });

  it("AC-10: going back to the last Block A step and leaving again does not rewrite it", async () => {
    const { engine, provider, id } = await pastBlockA();
    engine.previous(id);
    engine.next(id);
    await engine.settle();
    expect(provider.summaryCalls).toHaveLength(1);
  });

  it("AC-11, AC-12: a Block A change marks it stale without rewriting; Refresh rewrites it", async () => {
    const { engine, provider, id } = await pastBlockA();
    const blockA = engine.view(id).cards[0]!;
    engine.editCard(id, blockA.id, blockA.asked, "Both the car park and a service");
    await engine.settle();
    expect(engine.view(id).summary).toEqual({ text: "summary 1", stale: true });
    expect(provider.summaryCalls).toHaveLength(1);

    const v = await engine.refreshSummary(id);
    expect(v.summary).toEqual({ text: "summary 2", stale: false });
  });

  it("a Block B card does not make the summary stale", async () => {
    const { engine, id } = await pastBlockA();
    engine.addAnswer(id, "Last Saturday", "When was the last time?");
    expect(engine.view(id).summary?.stale).toBe(false);
  });

  it("Refresh is refused while still in Block A", async () => {
    const { engine, id } = session();
    engine.addAnswer(id, "The physical car park", "What do you mean?");
    await expect(engine.refreshSummary(id)).rejects.toMatchObject({ status: 409 });
  });

  it("AC-13: a failed summary stores nothing and shows the error; Write summary retries", async () => {
    const ctx = session();
    ctx.provider.summaries.push(new ProviderError("unavailable", "Claude Code reported an error."));
    ctx.engine.addAnswer(ctx.id, "The physical car park", "What do you mean?");
    goTo(ctx.engine, ctx.id, 15);
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id)).toMatchObject({ summary: null, summaryPending: false, summaryError: "Claude Code reported an error." });
    const v = await ctx.engine.refreshSummary(ctx.id);
    expect(v).toMatchObject({ summary: { text: "summary 2", stale: false }, summaryError: null });
  });

  it("AC-14: a Block B step never receives the story or the summary", async () => {
    const { engine, provider, id } = await pastBlockA();
    await engine.ensureSuggestions(id);
    await engine.settle();
    const call = provider.calls.filter((c) => c.input.step.id === 15).at(-1)!;
    const serialized = JSON.stringify(call.input);
    expect(serialized).not.toContain("summary 1");
    expect(serialized).not.toMatch(/story \d/);
  });
});

describe("migration 6 (CHG-006b)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  /** A v5 database: session "mid" on Block A step 2 with a card, "late" past Block A. */
  function v5Database(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 5)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 5;");
    raw.exec("INSERT INTO products VALUES ('p', 'P', '2026-11-10');");
    for (const [id, current] of [["mid", 2], ["late", 10]] as const) {
      raw.exec(`INSERT INTO sessions (id, product_id, person, trigger_text, entry_block, current_step, created_at) VALUES ('${id}', 'p', 'Owner', 'T', 'A', ${current}, '2026-11-10');`);
      for (let step = 0; step <= 11; step++) {
        const status = step < current ? "done" : step === current ? "current" : "pending";
        raw.exec(`INSERT INTO step_states (session_id, step, status, reached) VALUES ('${id}', ${step}, '${status}', ${step <= current ? 1 : 0});`);
      }
      raw.exec(`INSERT INTO cards (id, session_id, step, asked, answer, source, created_at, kind) VALUES ('c-${id}', '${id}', 0, 'What kind?', 'A car park', 'own', '2026-11-10', 'question');`);
    }
    return raw;
  }

  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m6-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }

  it("AC-15: old data is kept; a story is written when a Block A step is opened; old sessions past step 8 have no summary", async () => {
    const path = tempPath();
    v5Database(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.listCards("mid").map((c) => c.answer)).toEqual(["A car park"]);
    expect(store.getStory("mid")).toBeNull();
    expect(store.getSummary("late")).toBeNull();
    store.db.close();

    const { SessionEngine } = await import("../src/server/engine/session-engine.ts");
    const { ProviderRegistry } = await import("../src/server/providers/registry.ts");
    const { SettingsService } = await import("../src/server/settings.ts");
    const reopened = new Store(openDb(path));
    const registry = new ProviderRegistry([new SimulatedProvider()]);
    const engine = new SessionEngine(reopened, registry, new SettingsService(reopened, registry));
    await engine.ensureSuggestions("mid");
    await engine.settle();
    expect(engine.view("mid").story.text).toContain("A car park");
    expect(engine.view("late").summary).toBeNull();
    await engine.close();
    reopened.db.close();
  });

  it("AC-16: migration 6 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v5Database(path);
    expect(() => migrate(raw, [{ version: 6, sql: `${MIGRATIONS[5]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(5);
    const cols = raw.prepare("PRAGMA table_info(sessions)").all() as { name: string }[];
    expect(cols.map((c) => c.name)).not.toContain("story");
    raw.close();
  });
});
