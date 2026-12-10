import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SuggestTestsInput, TestIdea } from "../src/shared/types.ts";
import { criterionMet } from "../src/shared/testing.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { buildOst } from "../src/server/engine/ost-view.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { TestingEngine, type TestCardInput } from "../src/server/engine/testing-engine.ts";
import { checkSuggestTests } from "../src/server/providers/assumptions.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { SUGGEST_TESTS_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-013b: assumption testing. Test names carry the spec's AC ids. */

const idea = (over: Partial<Record<string, unknown>> = {}) => ({ type: "survey", plan: "Ask about the last visit", participants: "10 drivers", criterion: "At least 6 of 10 looked for signs", n: 6, m: 10, ...over });

describe("check and criterion (CHG-013b)", () => {
  it("AC-11: one to three ideas, a valid type, a plan, participants, and whole numbers 0 < N ≤ M", () => {
    expect(checkSuggestTests([idea()])).toEqual([{ type: "survey", plan: "Ask about the last visit", participants: "10 drivers", criterion: { text: "At least 6 of 10 looked for signs", n: 6, m: 10 } }]);
    expect(checkSuggestTests([idea(), idea({ type: "data" }), idea({ type: "spike" })])).toHaveLength(3);
    for (const bad of [[], [idea(), idea(), idea(), idea()], [idea({ type: "poll" })], [idea({ plan: " " })], [idea({ participants: "" })], [idea({ criterion: "" })], [idea({ n: 11 })], [idea({ n: 0 })], [idea({ m: 2.5 })], [idea({ n: null })], null]) {
      expect(() => checkSuggestTests(bad)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
  });

  it("AC-07, AC-08: met needs at least M people and a share of at least N/M", () => {
    expect(criterionMet({ n: 6, m: 10 }, 7, 10)).toEqual({ met: true, fewerThanPlanned: false });
    expect(criterionMet({ n: 6, m: 10 }, 6, 10)).toEqual({ met: true, fewerThanPlanned: false });
    expect(criterionMet({ n: 6, m: 10 }, 5, 10)).toEqual({ met: false, fewerThanPlanned: false });
    expect(criterionMet({ n: 6, m: 10 }, 5, 6)).toEqual({ met: false, fewerThanPlanned: true });
    expect(criterionMet({ n: 6, m: 10 }, 13, 20)).toEqual({ met: true, fewerThanPlanned: false });
  });

  it("Claude Code uses the suggest-tests prompt and sends the solution, step and opportunity", async () => {
    const requests: RunRequest[] = [];
    const run: ProcessRunner = async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: { ideas: [idea()] } }), stderr: "" };
    };
    const input: SuggestTestsInput = { assumption: { text: "Drivers look up at signs", category: "usability" }, solution: { text: "Signs to free spaces", howItSolves: "Signs show free levels" }, step: "Drive in", opportunity: "I can't tell if there are free spots." };
    const out = await new ClaudeCodeProvider(run, "claude", 1000, { PATH: "/bin" }).suggestTests(input, { model: "sonnet", simulatedMode: "normal" });
    expect(out[0]!.criterion).toEqual({ text: "At least 6 of 10 looked for signs", n: 6, m: 10 });
    expect(requests[0]!.args[requests[0]!.args.indexOf("--system-prompt") + 1]).toBe(SUGGEST_TESTS_SYSTEM_PROMPT);
    expect(requests[0]!.stdin).toContain("Story map step: Drive in");
    expect(requests[0]!.stdin).toContain("Opportunity: I can't tell if there are free spots.");
  });
});

/** A double whose suggest-tests answers come from a queue. */
class TestingDouble extends RecordingProvider {
  readonly answers: (TestIdea[] | ProviderError)[] = [];
  constructor() {
    super("tests");
  }
  override async suggestTests(i: SuggestTestsInput, options: ProviderCallOptions): Promise<TestIdea[]> {
    const next = this.answers.shift();
    if (next instanceof ProviderError) {
      this.suggestTestsCalls.push(i);
      throw next;
    }
    if (next) {
      this.suggestTestsCalls.push(i);
      return next;
    }
    return super.suggestTests(i, options);
  }
}

const card = (over: Partial<TestCardInput> = {}): TestCardInput => ({
  type: "survey",
  plan: "Ask drivers about their last visit",
  participants: "10 drivers",
  criterion: { text: "At least 6 of 10 looked for signs", n: 6, m: 10 },
  ...over,
});

/** A target with two chosen solutions; "look" (signs, on a story step) and "trust" (live map) are test first. */
async function setup() {
  const double = new TestingDouble();
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const productId = ctx.store.createProduct("Mall").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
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
  const steps = (await ideation.solution(signs)).steps;
  const add = (text: string, solutionId: string, stepId: string | null = null) =>
    assumptions.add(productId, { solutionId, text, category: "usability", origin: "team", exercise: stepId ? "walk" : "check", stepId }).addedId;
  const first = (id: string) => {
    mapping.place(id, "high", "little", null);
    mapping.testFirst(id, true, null);
    return id;
  };
  const look = first(add("Drivers look up at signs while driving", signs, steps[0]!.id));
  const trust = first(add("Drivers trust a live map", live));
  return { ...ctx, double, assumptions, mapping, testing, priorities, productId, signs, live, look, trust, add, first, stepText: steps[0]!.text };
}

describe("testing page (CHG-013b)", () => {
  it("AC-01: test-first assumptions are listed with No test yet; a shared one shows under both solutions", async () => {
    const { testing, assumptions, productId, add, signs, live, trust } = await setup();
    add("Not test first", signs);
    assumptions.link(trust, signs, true, live);
    const all = testing.page(productId, null);
    expect(all.items.map((i) => [i.assumption.text, i.state])).toEqual([
      ["Drivers look up at signs while driving", "none"],
      ["Drivers trust a live map", "none"],
    ]);
    expect(testing.page(productId, signs).items.map((i) => i.assumption.id)).toContain(trust);
    expect(testing.page(productId, live).items.map((i) => i.assumption.id)).toEqual([trust]);
    expect(all.items.find((i) => i.assumption.id === trust)!.assumption.solutionIds).toHaveLength(2);
  });

  it("AC-02: a card without N or M, or with N > M, is not saved and the field is named", async () => {
    const { testing, look, productId } = await setup();
    const tryAdd = (c: TestCardInput) => {
      try {
        testing.addTest(look, c, null);
        return "saved";
      } catch (e) {
        return (e as EngineError).message;
      }
    };
    expect(tryAdd(card({ criterion: { text: "At least 6", n: null as unknown as number, m: 10 } }))).toMatch(/needs N/);
    expect(tryAdd(card({ criterion: { text: "At least 6", n: 6, m: null as unknown as number } }))).toMatch(/needs M/);
    expect(tryAdd(card({ criterion: { text: "At least 11 of 10", n: 11, m: 10 } }))).toBe("N cannot be more than M");
    expect(tryAdd(card({ plan: " " }))).toBe("Say what you will do");
    expect(testing.page(productId, null).items[0]!.tests).toEqual([]);
    expect(tryAdd(card())).toBe("saved");
    expect(testing.page(productId, null).items[0]).toMatchObject({ state: "planned", tests: [expect.objectContaining({ state: "planned", origin: "team" })] });
  });

  it("only test-first assumptions get a test", async () => {
    const { testing, add, signs } = await setup();
    expect(() => testing.addTest(add("Not test first", signs), card(), null)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("AC-03: once started, the criterion is fixed; Change criterion keeps the original", async () => {
    const { testing, look, productId } = await setup();
    let page = testing.addTest(look, card(), null);
    const id = page.items[0]!.tests[0]!.id;
    testing.updateTest(id, card({ criterion: { text: "At least 5 of 10 looked for signs", n: 5, m: 10 } }), false, null);
    testing.start(id, null);
    expect(() => testing.updateTest(id, card({ criterion: { text: "At least 3 of 10", n: 3, m: 10 } }), false, null)).toThrow(expect.objectContaining({ status: 409 }));
    page = testing.updateTest(id, card({ plan: "Ask at the exit", criterion: { text: "At least 5 of 10 looked for signs", n: 5, m: 10 } }), false, null);
    expect(page.items[0]!.tests[0]).toMatchObject({ plan: "Ask at the exit", originalCriterion: null });
    page = testing.updateTest(id, card({ criterion: { text: "At least 3 of 10", n: 3, m: 10 } }), true, null);
    expect(page.items[0]!.tests[0]).toMatchObject({ criterion: { n: 3, m: 10 }, originalCriterion: { text: "At least 5 of 10 looked for signs", n: 5, m: 10 } });
    page = testing.updateTest(id, card({ criterion: { text: "At least 2 of 10", n: 2, m: 10 } }), true, null);
    expect(page.items[0]!.tests[0]!.originalCriterion).toMatchObject({ n: 5, m: 10 });
    expect(page.items[0]).toMatchObject({ state: "running" });
  });

  it("AC-04: suggestTests holds this assumption, its solution, its story step and the target only", async () => {
    const { testing, double, look, trust, productId, stepText } = await setup();
    const other = new Store(openDb(":memory:"));
    expect(other).toBeTruthy();
    testing.addTest(trust, card({ plan: "OTHER-TEST" }), null);
    await testing.suggest(look, null);
    const sent = double.suggestTestsCalls.at(-1)!;
    expect(sent).toEqual({
      assumption: { text: "Drivers look up at signs while driving", category: "usability" },
      solution: { text: "Signs to free spaces", howItSolves: expect.any(String) },
      step: stepText,
      opportunity: "I can't tell if there are free spots.",
    });
    expect(JSON.stringify(sent)).not.toMatch(/trust a live map|OTHER-TEST|A live map|I never know/);
    expect(testing.page(productId, null).items[0]!.ideas).toHaveLength(1);
  });

  it("AC-05: ideas are generated once; after the assumption's text is edited, the next opening makes new ones", async () => {
    const { testing, assumptions, double, look, productId } = await setup();
    await testing.suggest(look, null);
    await testing.suggest(look, null);
    expect(double.suggestTestsCalls).toHaveLength(1);
    assumptions.update(look, "Drivers read signs at the entrance", "usability", null);
    expect(testing.page(productId, null).items.find((i) => i.assumption.id === look)!.ideas).toBeNull();
    await testing.suggest(look, null);
    expect(double.suggestTestsCalls).toHaveLength(2);
  });

  it("AC-06: an idea becomes a Planned card only on Use; it is suggested until edited", async () => {
    const { testing, look } = await setup();
    let page = await testing.suggest(look, null);
    expect(page.items[0]!.tests).toEqual([]);
    page = testing.useIdea(look, 0, null);
    const t = page.items[0]!.tests[0]!;
    expect(t).toMatchObject({ origin: "guide", edited: false, state: "planned", type: "survey", criterion: { n: 6, m: 10 } });
    page = testing.updateTest(t.id, { type: t.type, plan: "Ask at the pay machine", participants: t.participants, criterion: t.criterion }, false, null);
    expect(page.items[0]!.tests[0]).toMatchObject({ edited: true });
    expect(() => testing.useIdea(look, 5, null)).toThrow(EngineError);
  });

  it("AC-07: 7 of 10 meets 6 of 10; a verdict against the numbers is kept and flagged; changes keep their history", async () => {
    const { testing, look } = await setup();
    const id = testing.addTest(look, card(), null).items[0]!.tests[0]!.id;
    expect(() => testing.learn(id, { n: 7, m: 10, learning: "x", verdict: "supported", decision: "continue" }, null)).toThrow(expect.objectContaining({ status: 409 }));
    testing.start(id, null);
    expect(() => testing.learn(id, { n: 7, m: 10, learning: " ", verdict: "supported", decision: "continue" }, null)).toThrow("Write what you learned");
    expect(() => testing.learn(id, { n: 11, m: 10, learning: "x", verdict: "supported", decision: "continue" }, null)).toThrow(EngineError);
    let page = testing.learn(id, { n: 7, m: 10, learning: "Most looked up at the first sign", verdict: "inconclusive", decision: "continue" }, null);
    expect(page.items[0]!.tests[0]).toMatchObject({ state: "learned", criterionMet: true, fewerThanPlanned: false, verdict: "inconclusive", verdictDiffers: true });
    page = testing.setVerdict(id, "supported", null);
    expect(page.items[0]!.tests[0]).toMatchObject({ verdict: "supported", verdictDiffers: false });
    expect(page.items[0]!.tests[0]!.verdictHistory.map((h) => h.verdict)).toEqual(["inconclusive", "supported"]);
    expect(page.items[0]).toMatchObject({ state: "learned", verdict: "supported" });
  });

  it("AC-08: 5 of 6 against 6 of 10 is fewer than planned and not met", async () => {
    const { testing, look } = await setup();
    const id = testing.addTest(look, card(), null).items[0]!.tests[0]!.id;
    testing.start(id, null);
    const t = testing.learn(id, { n: 5, m: 6, learning: "Only six came", verdict: "refuted", decision: "continue" }, null).items[0]!.tests[0]!;
    expect(t).toMatchObject({ criterionMet: false, fewerThanPlanned: true, verdictDiffers: false });
  });

  it("AC-09, AC-10: a shared verdict counts for both solutions; choosing warns about refuted and open ones and supersedes", async () => {
    const { testing, assumptions, priorities, productId, signs, live, look, trust, add, first } = await setup();
    assumptions.link(trust, signs, true, live);
    const learn = (assumptionId: string, n: number, verdict: "supported" | "refuted") => {
      const id = testing.addTest(assumptionId, card(), null).items.find((i) => i.assumption.id === assumptionId)!.tests.at(-1)!.id;
      testing.start(id, null);
      testing.learn(id, { n, m: 10, learning: "Seen", verdict, decision: "continue" }, null);
    };
    learn(trust, 8, "supported");
    learn(look, 2, "refuted");
    const open = first(add("Drivers notice a sign at night", signs));
    let page = testing.page(productId, null);
    const col = (id: string) => page.compare.find((c) => c.solutionId === id)!;
    expect(col(live)).toMatchObject({ supported: 1, refuted: 0, open: 0 });
    expect(col(signs)).toMatchObject({ supported: 1, refuted: 1, open: 1 });
    expect(col(signs).assumptions.find((a) => a.id === open)).toMatchObject({ state: "none", verdict: null });

    expect(() => testing.choose(productId, signs, " ")).toThrow("Say why");
    page = testing.choose(productId, signs, "Cheapest to try");
    expect(page.warning).toContain("refuted: “Drivers look up at signs while driving”");
    expect(page.warning).toContain("still open: “Drivers notice a sign at night”");
    expect(page.current).toMatchObject({ solutionId: signs, solutionText: "Signs to free spaces", reason: "Cheapest to try" });
    expect(testing.page(productId, null).warning).toBeNull();

    page = testing.choose(productId, live, "Everything it rests on held");
    expect(page.warning).toBeNull();
    expect(page.decisions.map((d) => [d.solutionId, d.supersededBy === null])).toEqual([
      [live, true],
      [signs, false],
    ]);
    page = testing.choose(productId, null, "Neither is good enough");
    expect(page.current).toMatchObject({ solutionId: null, solutionText: null });
    // The target decision log still holds only targets.
    expect(priorities.log(productId).log.every((d) => d.kind === "target_opportunity")).toBe(true);
    expect(priorities.log(productId).target).not.toBeNull();
  });

  it("AC-11: an invalid output twice leaves Retry; a card can still be written by hand", async () => {
    const { testing, double, look, trust } = await setup();
    double.answers.push(new ProviderError("invalid-output", "bad"));
    expect((await testing.suggest(look, null)).items[0]!.ideas).toHaveLength(1);
    double.answers.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "A test idea's criterion needs whole numbers with 0 < N ≤ M."));
    const item = (await testing.suggest(trust, null)).items.find((i) => i.assumption.id === trust)!;
    expect(item).toMatchObject({ ideas: null, ideasError: "A test idea's criterion needs whole numbers with 0 < N ≤ M." });
    expect(testing.addTest(trust, card(), null).items.find((i) => i.assumption.id === trust)!.tests).toHaveLength(1);
  });

  it("the map shows each assumption's latest verdict", async () => {
    const { testing, mapping, productId, look } = await setup();
    const id = testing.addTest(look, card(), null).items[0]!.tests[0]!.id;
    testing.start(id, null);
    testing.learn(id, { n: 9, m: 10, learning: "Yes", verdict: "supported", decision: "continue" }, null);
    expect(mapping.map(productId, null).items.find((i) => i.assumption.id === look)).toMatchObject({ verdict: "supported" });
  });
});

describe("tests in the product tree (CHG-013b)", () => {
  it("AC-14, AC-15, AC-16: tests hang under their assumption with result and verdict; Going forward marks the chosen solution", async () => {
    const { testing, store, productId, look, signs } = await setup();
    const first = testing.addTest(look, card(), null).items[0]!.tests[0]!.id;
    testing.start(first, null);
    testing.learn(first, { n: 4, m: 10, learning: "Few looked up", verdict: "refuted", decision: "continue" }, null);
    testing.addTest(look, card({ type: "prototype", criterion: { text: "At least 5 of 8", n: 5, m: 8 } }), null);
    testing.choose(productId, signs, "Try it anyway");
    const solution = buildOst(store, productId).branches[0]!.solutions.find((s) => s.solutionId === signs)!;
    expect(solution.goingForward).toBe(true);
    const tests = solution.assumptions.find((a) => a.id === look)!.tests;
    expect(tests.map((t) => [t.type, t.state, t.resultN, t.resultM, t.verdict])).toEqual([
      ["survey", "learned", 4, 10, "refuted"],
      ["prototype", "planned", null, null, null],
    ]);
    testing.setVerdict(first, "inconclusive", null);
    expect(buildOst(store, productId).branches[0]!.solutions.find((s) => s.solutionId === signs)!.assumptions.find((a) => a.id === look)!.tests[0]!.verdict).toBe("inconclusive");
  });
});

describe("assumption lifecycle with tests (CHG-013b)", () => {
  it("merging moves tests to the kept one; deleting needs confirmation naming how many; deleting the product removes them", async () => {
    const { testing, assumptions, store, productId, look, trust, signs, add, first } = await setup();
    testing.addTest(look, card(), null);
    await testing.suggest(look, null);
    assumptions.mergeInto(look, trust, null);
    const count = (table: string) => (store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(store.testing.list(productId).map((t) => t.assumptionId)).toEqual([trust]);
    expect(count("test_suggestions")).toBe(0);
    expect(() => assumptions.delete(trust, null)).toThrow("This assumption has 1 test. Delete it and its tests?");
    assumptions.delete(trust, null, true);
    expect(count("tests")).toBe(0);
    const again = first(add("Signs are visible", signs));
    testing.addTest(again, card(), null);
    store.tx(() => store.deleteProduct(productId));
    expect(count("tests")).toBe(0);
  });
});

describe("migration 14 (CHG-013b)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v13(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 13)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 13;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m14-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v13 database", () => {
    const path = tempPath();
    v13(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.db.prepare("SELECT name FROM pragma_table_info('decisions') WHERE name = 'solution_id'").all()).toHaveLength(1);
    store.db.close();
  });
  it("AC-12: migration 14 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v13(path);
    expect(() => migrate(raw, [{ version: 14, sql: `${MIGRATIONS[13]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(13);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('tests', 'test_suggestions')").all()).toEqual([]);
    expect(raw.prepare("SELECT name FROM pragma_table_info('decisions') WHERE name = 'solution_id'").all()).toEqual([]);
    raw.close();
  });
});
