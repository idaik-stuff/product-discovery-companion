import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { INTENT_SECTIONS, type DraftIntentInput, type DraftIntentResult } from "../src/shared/intent.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { IntentEngine } from "../src/server/engine/intent-engine.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { TestingEngine } from "../src/server/engine/testing-engine.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { checkDraftIntent, factsAsSections } from "../src/server/providers/intent.ts";
import { DRAFT_INTENT_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-014: the intent document. Test names carry the spec's AC ids. */

const input: DraftIntentInput = {
  solution: "A live map at the entrance",
  facts: [
    { n: 1, section: "problem", line: "Target opportunity: I can't tell if there are free spots." },
    { n: 2, section: "problem", line: "“I never know which level has free spaces” — Ana (user)" },
    { n: 3, section: "evidence", line: "Test of “Drivers trust a live map”: result 8 of 10, verdict supported" },
  ],
};
const full = (over: Partial<Record<string, { text: string; facts: number[] }>> = {}) =>
  INTENT_SECTIONS.map((key) => ({ key, text: "None recorded.", facts: [] as number[], ...(key === "problem" ? { text: "Drivers cannot tell where the free spaces are.", facts: [1, 2] } : {}), ...(key === "evidence" ? { text: "A test held: 8 of 10.", facts: [3] } : {}), ...over[key] }));

describe("check (CHG-014)", () => {
  it("AC-06: nine sections once each, existing fact numbers, quotes from the facts, numbers from the facts", () => {
    expect(checkDraftIntent(full(), input).map((s) => s.key)).toEqual([...INTENT_SECTIONS]);
    expect(checkDraftIntent(full({ problem: { text: "Ana said “I never know which level has free spaces”.", facts: [2] } }), input)[0]!.text).toContain("Ana said");
    const bad: unknown[] = [
      full().slice(1),
      [...full(), full()[0]],
      full({ problem: { text: "x", facts: [9] } }),
      full({ problem: { text: "Ana said “parking is a nightmare”.", facts: [2] } }),
      full({ evidence: { text: "80% held.", facts: [3] } }),
      full({ evidence: { text: "It held.", facts: [] } }),
      full({ risks: { text: "  ", facts: [] } }),
      null,
    ];
    for (const b of bad) expect(() => checkDraftIntent(b, input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("Start from the facts lists each section's own facts and passes the check", () => {
    const sections = factsAsSections(input);
    expect(sections.find((s) => s.key === "problem")).toEqual({ key: "problem", text: `- ${input.facts[0]!.line}\n- ${input.facts[1]!.line}`, facts: [1, 2] });
    expect(sections.find((s) => s.key === "guardrails")).toEqual({ key: "guardrails", text: "None recorded.", facts: [] });
    expect(checkDraftIntent(sections, input)).toHaveLength(9);
  });

  it("Claude Code uses the intent prompt and numbers the facts", async () => {
    const requests: RunRequest[] = [];
    const run: ProcessRunner = async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: { sections: full() } }), stderr: "" };
    };
    const out = await new ClaudeCodeProvider(run, "claude", 1000, { PATH: "/bin" }).draftIntent(input, { model: "sonnet", simulatedMode: "normal" });
    expect(out).toHaveLength(9);
    expect(requests[0]!.args[requests[0]!.args.indexOf("--system-prompt") + 1]).toBe(DRAFT_INTENT_SYSTEM_PROMPT);
    expect(requests[0]!.stdin).toContain("2. [problem] “I never know which level has free spaces” — Ana (user)");
  });
});

/** A double whose drafts come from a queue; by default each section is its own facts. */
class IntentDouble extends RecordingProvider {
  readonly answers: (DraftIntentResult | ProviderError)[] = [];
  constructor() {
    super("intent");
  }
  override async draftIntent(i: DraftIntentInput, options: ProviderCallOptions): Promise<DraftIntentResult> {
    const next = this.answers.shift();
    if (next instanceof ProviderError) {
      this.draftIntentCalls.push(i);
      throw next;
    }
    if (next) {
      this.draftIntentCalls.push(i);
      return next;
    }
    return super.draftIntent(i, options);
  }
}

/**
 * A guardrail from Block A, a user quote on the target, two chosen solutions. The live map has a
 * Supported test ("trust") and a refuted one ("night"); the signs' assumption is refuted.
 */
async function setup() {
  const double = new IntentDouble();
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const intent = new IntentEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities, testing);
  const productId = ctx.store.createProduct("Mall").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const owner = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  ctx.engine.next(owner);
  ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "Agreed", "It must not push traffic onto the neighbors' streets");
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I never know which level has free spaces", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  ctx.settings.update({ provider: double.id });
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ideation.addIdea(productId, { text: "Signs to free spaces", type: "physical" });
  ideation.addIdea(productId, { text: "A live map at the entrance", type: "digital" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  const [signs, live] = ideation.board(productId).ideas.map((i) => i.solutionId!) as [string, string];
  await ideation.solution(live);
  const first = (text: string, solutionId: string) => {
    const id = assumptions.add(productId, { solutionId, text, category: "desirability", origin: "team", exercise: "check" }).addedId;
    mapping.place(id, "high", "little", null);
    mapping.testFirst(id, true, null);
    return id;
  };
  const learn = (assumptionId: string, n: number, verdict: "supported" | "refuted", learning: string) => {
    const page = testing.addTest(assumptionId, { type: "survey", plan: "Ask about the last visit", participants: "10 drivers", criterion: { text: "At least 6 of 10 used it", n: 6, m: 10 } }, null);
    const id = page.items.find((i) => i.assumption.id === assumptionId)!.tests.at(-1)!.id;
    testing.start(id, null);
    testing.learn(id, { n, m: 10, learning, verdict, decision: "continue" }, null);
    return id;
  };
  const look = first("OTHER-SIGNS-ASSUMPTION drivers look up", signs);
  learn(look, 2, "refuted", "OTHER-SIGNS-LEARNING");
  const trust = first("Drivers trust a live map", live);
  const trustTest = learn(trust, 8, "supported", "They followed it");
  const night = first("Drivers can read the map at night", live);
  learn(night, 3, "refuted", "Too dark");
  testing.choose(productId, live, "Everything held but night use");
  return { ...ctx, double, intent, testing, assumptions, productId, signs, live, trust, trustTest, night };
}

describe("intent document (CHG-014)", () => {
  it("AC-01: Ready to build drafts nine suggested sections, each with its facts", async () => {
    const { intent, productId } = await setup();
    const page = await intent.ready(productId);
    expect(page.document!.title).toBe("A live map at the entrance");
    expect(page.document!.sections.map((s) => s.key)).toEqual([...INTENT_SECTIONS]);
    expect(page.document!.sections.every((s) => s.suggested)).toBe(true);
    const problem = page.document!.sections.find((s) => s.key === "problem")!;
    expect(problem.facts).toContainEqual(expect.objectContaining({ text: "I never know which level has free spaces", quote: { person: "Ana", role: "user" } }));
  });

  it("AC-02: with no solution going forward, or None of them, the page is blocked and no model is called", async () => {
    const { intent, testing, double, productId } = await setup();
    testing.choose(productId, null, "Neither");
    expect(intent.page(productId).blocked).toMatch(/testing page/);
    await expect(intent.ready(productId)).rejects.toMatchObject({ status: 409 });
    expect(double.draftIntentCalls).toHaveLength(0);
  });

  it("AC-03: draftIntent holds this document's numbered facts only", async () => {
    const { intent, double, productId, store } = await setup();
    store.createProduct("Other product");
    await intent.ready(productId);
    const sent = double.draftIntentCalls[0]!;
    expect(Object.keys(sent)).toEqual(["solution", "facts"]);
    expect(sent.facts.map((f) => f.n)).toEqual(sent.facts.map((_, i) => i + 1));
    expect(JSON.stringify(sent)).not.toMatch(/OTHER-SIGNS|Other product/);
  });

  it("AC-04: a refuted assumption is an open risk; a Supported test's criterion is a success metric; guardrails and decisions are there", async () => {
    const { intent, productId, live } = await setup();
    const facts = intent.gather(productId, live);
    const of = (section: string) => facts.filter((f) => f.section === section).map((f) => f.text);
    expect(of("risks")).toEqual([expect.stringMatching(/^Assumption “Drivers can read the map at night” \(desirability\): refuted by a test; important, little evidence$/)]);
    expect(of("metrics")).toContainEqual("Proven in testing: At least 6 of 10 used it (result 8 of 10)");
    expect(of("evidence")).toContainEqual(expect.stringContaining("result 3 of 10, criterion not met; verdict refuted; learned: Too dark"));
    expect(of("guardrails")).toEqual(["Guardrail: It must not push traffic onto the neighbors' streets"]);
    expect(of("trail")).toEqual([
      expect.stringMatching(/^Target chosen on \d{4}-\d{2}-\d{2}: “I can't tell if there are free spots.”, because: Felt by users$/),
      expect.stringMatching(/^Solution chosen to go forward on .*because: Everything held but night use$/),
      "Also compared: “Signs to free spaces” (supported 0, refuted 1, open 0)",
    ]);
    expect(of("direction")[0]).toBe("Solution: A live map at the entrance");
    expect(of("direction").some((t) => t.startsWith("Story map step 1:"))).toBe(true);
  });

  it("AC-05: an invalid draft twice offers Retry and Start from the facts", async () => {
    const { intent, double, productId } = await setup();
    double.answers.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "The problem section quotes words that are not in the facts."));
    let page = await intent.ready(productId);
    expect(page).toMatchObject({ draftError: "The problem section quotes words that are not in the facts." });
    expect(page.document!.sections).toEqual([]);
    page = intent.fromFacts(page.document!.id);
    expect(page.draftError).toBeNull();
    expect(page.document!.sections).toHaveLength(9);
    expect(page.document!.sections.find((s) => s.key === "risks")!.text).toContain("Drivers can read the map at night");
  });

  it("AC-07, AC-08: an edit is saved and no longer suggested; opening again makes no model call", async () => {
    const { intent, double, productId } = await setup();
    const id = (await intent.ready(productId)).document!.id;
    const page = intent.edit(id, "problem", "  Drivers waste time looking for a space.  ");
    expect(page.document!.sections[0]).toMatchObject({ key: "problem", text: "Drivers waste time looking for a space.", suggested: false, editedAt: expect.any(String) });
    await intent.ready(productId);
    intent.page(productId);
    expect(double.draftIntentCalls).toHaveLength(1);
  });

  it("AC-09: a changed verdict is named; Draft again rewrites only the sections not edited", async () => {
    const { intent, testing, double, productId, trustTest } = await setup();
    const id = (await intent.ready(productId)).document!.id;
    intent.edit(id, "metrics", "MY METRICS");
    expect(intent.page(productId).changes).toEqual([]);
    testing.setVerdict(trustTest, "inconclusive", null);
    const changes = intent.page(productId).changes;
    expect(changes.some((c) => c.startsWith("New:") && c.includes("verdict inconclusive"))).toBe(true);
    expect(changes.some((c) => c.startsWith("No longer true:") && c.includes("verdict supported"))).toBe(true);
    const page = await intent.draftAgain(id);
    expect(double.draftIntentCalls).toHaveLength(2);
    expect(page.changes).toEqual([]);
    expect(page.document!.sections.find((s) => s.key === "metrics")!.text).toBe("MY METRICS");
    expect(page.document!.sections.find((s) => s.key === "risks")!.text).toContain("Drivers trust a live map");
  });

  it("AC-10: a new decision makes a new document; the earlier one is read-only", async () => {
    const { intent, testing, productId, signs } = await setup();
    const first = (await intent.ready(productId)).document!.id;
    testing.choose(productId, signs, "Cheaper after all");
    const page = await intent.ready(productId);
    expect(page.document!.id).not.toBe(first);
    expect(page.document!.title).toBe("Signs to free spaces");
    expect(page.earlier).toEqual([expect.objectContaining({ id: first, title: "A live map at the entrance" })]);
    expect(intent.page(productId, first).document).toMatchObject({ current: false });
    expect(() => intent.edit(first, "problem", "x")).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("AC-11: the Markdown holds the title, the what-and-why line, the edited sections and Sources with quotes", async () => {
    const { intent, productId } = await setup();
    const id = (await intent.ready(productId)).document!.id;
    intent.edit(id, "problem", "Drivers waste time looking for a space.");
    const { filename, markdown } = intent.markdown(id);
    expect(filename).toBe("intent-a-live-map-at-the-entrance.md");
    expect(markdown.startsWith("# A live map at the entrance\n\n_Intent document: what and why, not how._\n\n## Problem\n\nDrivers waste time looking for a space.\n")).toBe(true);
    for (const label of ["## For whom", "## Why it matters", "## Validated direction", "## Evidence", "## Success metrics", "## Guardrails and constraints", "## Open risks", "## Decision trail", "## Sources"]) {
      expect(markdown).toContain(label);
    }
    expect(markdown).toMatch(/\n\d+\. “I never know which level has free spaces” — Ana \(user\)\n/);
  });

  it("deleting the product deletes its documents", async () => {
    const { intent, store, productId } = await setup();
    await intent.ready(productId);
    store.tx(() => store.deleteProduct(productId));
    const count = (t: string) => (store.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect([count("intent_documents"), count("intent_sections")]).toEqual([0, 0]);
  });
});

describe("migration 15 (CHG-014)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v14(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 14)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 14;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m15-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v14 database", () => {
    const path = tempPath();
    v14(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    store.db.close();
  });
  it("AC-12: migration 15 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v14(path);
    expect(() => migrate(raw, [{ version: 15, sql: `${MIGRATIONS[14]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(14);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('intent_documents', 'intent_sections')").all()).toEqual([]);
    raw.close();
  });
});
