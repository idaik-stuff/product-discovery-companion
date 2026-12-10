import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expectedDecision } from "../src/shared/testing.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { TestingEngine } from "../src/server/engine/testing-engine.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-015a: closing the loop. Test names carry the spec's AC ids. */

const card = { type: "survey" as const, plan: "Ask about the last visit", participants: "10 drivers", criterion: { text: "At least 6 of 10 used it", n: 6, m: 10 } };

/** A target with two chosen solutions, each with one test-first assumption and a running test. */
async function setup() {
  const double = new RecordingProvider("loops");
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const productId = ctx.store.createProduct("Mall").id;
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I never know which level has free spaces", "I can't tell if there are free spots.");
  merge.close(ana);
  for (const i of (await merge.startReview(ana)).items) merge.decide(ana, i.cardId, "accepted");
  const tree = merge.finish(ana);
  ctx.settings.update({ provider: double.id });
  const target = tree.nodes.find((n) => n.kind === "opportunity")!.id;
  priorities.choose(productId, target, "Felt by users");
  ideation.addIdea(productId, { text: "Signs to free spaces", type: "physical" });
  ideation.addIdea(productId, { text: "A live map at the entrance", type: "digital" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  const [signs, live] = ideation.board(productId).ideas.map((i) => i.solutionId!) as [string, string];
  const running = (text: string, solutionId: string) => {
    const id = assumptions.add(productId, { solutionId, text, category: "desirability", origin: "team", exercise: "check" }).addedId;
    mapping.place(id, "high", "little", null);
    mapping.testFirst(id, true, null);
    const testId = testing.addTest(id, card, null).items.find((i) => i.assumption.id === id)!.tests[0]!.id;
    testing.start(testId, null);
    return { id, testId };
  };
  const look = running("Drivers look up at signs", signs);
  const trust = running("Drivers trust a live map", live);
  return { ...ctx, testing, mapping, priorities, ideation, productId, target, signs, live, look, trust };
}

describe("the learning card's decision (CHG-015a)", () => {
  it("AC-01: a learning card without a decision is not saved", async () => {
    const { testing, look } = await setup();
    expect(() => testing.learn(look.testId, { n: 2, m: 10, learning: "Few", verdict: "refuted" }, null)).toThrow("Choose what you will do: continue, adjust or drop");
    expect(() => testing.learn(look.testId, { n: 2, m: 10, learning: "Few", verdict: "refuted", decision: "maybe" as never }, null)).toThrow(/Choose what you will do/);
  });

  it("AC-02: the verdict points to a decision; the PM may choose another", () => {
    expect([expectedDecision("supported"), expectedDecision("refuted"), expectedDecision("inconclusive")]).toEqual(["continue", "drop", "adjust"]);
  });

  it("AC-03: Drop greys the solution out of Compare and it cannot go forward; Restore makes it choosable", async () => {
    const { testing, productId, signs, look } = await setup();
    let page = testing.learn(look.testId, { n: 2, m: 10, learning: "Few looked up", verdict: "refuted", decision: "drop" }, null);
    expect(page.compare.find((c) => c.solutionId === signs)).toMatchObject({ dropped: true });
    expect(page.items.find((i) => i.assumption.id === look.id)!.tests[0]).toMatchObject({ decision: "drop" });
    expect(() => testing.choose(productId, signs, "Anyway")).toThrow(expect.objectContaining({ status: 409 }));
    page = testing.restore(productId, signs);
    expect(page.compare.find((c) => c.solutionId === signs)).toMatchObject({ dropped: false });
    expect(testing.choose(productId, signs, "Anyway").current).toMatchObject({ solutionId: signs });
  });

  it("AC-04: Move to Some evidence happens only on the PM's click, for a Supported result they continue with", async () => {
    const { testing, mapping, productId, trust, look } = await setup();
    testing.learn(trust.testId, { n: 8, m: 10, learning: "They trusted it", verdict: "supported", decision: "continue" }, null);
    const where = (id: string) => mapping.map(productId, null).items.find((i) => i.assumption.id === id)!;
    expect(where(trust.id)).toMatchObject({ importance: "high", evidence: "little" });
    const page = testing.moveToSomeEvidence(trust.testId, null);
    expect(where(trust.id)).toMatchObject({ importance: "high", evidence: "some", verdict: "supported" });
    // Still on the testing page and in Compare, now that it is no longer test first.
    expect(page.items.find((i) => i.assumption.id === trust.id)).toMatchObject({ evidence: "some", verdict: "supported" });
    testing.learn(look.testId, { n: 2, m: 10, learning: "Few", verdict: "refuted", decision: "adjust" }, null);
    expect(() => testing.moveToSomeEvidence(look.testId, null)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("AC-05: Adjust keeps the solution and leaves the assumption open for a new test", async () => {
    const { testing, productId, signs, look } = await setup();
    let page = testing.learn(look.testId, { n: 4, m: 10, learning: "Mixed", verdict: "inconclusive", decision: "adjust" }, null);
    expect(page.compare.find((c) => c.solutionId === signs)).toMatchObject({ dropped: false, open: 1 });
    page = testing.addTest(look.id, card, null);
    expect(page.items.find((i) => i.assumption.id === look.id)).toMatchObject({ state: "planned" });
    expect(productId).toBeTruthy();
  });

  it("AC-06: when every chosen solution is dropped, the way back to ideation shows and nothing is decided", async () => {
    const { testing, productId, look, trust, ideation } = await setup();
    testing.learn(look.testId, { n: 2, m: 10, learning: "No", verdict: "refuted", decision: "drop" }, null);
    expect(testing.page(productId, null).allDropped).toBe(false);
    const page = testing.learn(trust.testId, { n: 1, m: 10, learning: "No", verdict: "refuted", decision: "drop" }, null);
    expect(page).toMatchObject({ allDropped: true, current: null, decisions: [] });
    expect(ideation.board(productId).ideas.filter((i) => i.dropped)).toHaveLength(2);
  });

  it("AC-07: a result that questions the opportunity shows in the review notice; the target stays", async () => {
    const { testing, priorities, productId, target, look } = await setup();
    expect(() => testing.learn(look.testId, { n: 2, m: 10, learning: "No", verdict: "refuted", decision: "adjust", questionsReason: "  " }, null)).toThrow(/Say why/);
    const page = testing.learn(look.testId, { n: 2, m: 10, learning: "No", verdict: "refuted", decision: "adjust", questionsReason: "Drivers do not look for spaces at all" }, null);
    expect(page.questioning).toEqual([{ testId: look.testId, assumption: "Drivers look up at signs", reason: "Drivers do not look for spaces at all" }]);
    const log = priorities.log(productId);
    expect(log.target).toMatchObject({ nodeId: target });
    expect(log.notice!.changes).toContain("A test of “Drivers look up at signs” questions this opportunity: Drivers do not look for spaces at all");
    testing.setQuestions(look.testId, null, null);
    expect(priorities.log(productId).notice).toBeNull();
  });

  it("AC-08: a learning card without a decision shows none and can get one; a later Drop drops its solution", async () => {
    const { testing, store, productId, signs, look } = await setup();
    // As if saved before migration 16.
    store.tx(() => store.testing.learn(look.testId, 2, 10, "Few", "refuted", "continue", null));
    store.db.prepare("UPDATE tests SET decision = NULL WHERE id = ?").run(look.testId);
    expect(testing.page(productId, null).items.find((i) => i.assumption.id === look.id)!.tests[0]).toMatchObject({ decision: null });
    const page = testing.setDecision(look.testId, "drop", null);
    expect(page.compare.find((c) => c.solutionId === signs)).toMatchObject({ dropped: true });
  });
});

describe("migration 16 (CHG-015a)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v15(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 15)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 15;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m16-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v15 database", () => {
    const path = tempPath();
    v15(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    store.db.close();
  });
  it("AC-11: migration 16 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v15(path);
    expect(() => migrate(raw, [{ version: 16, sql: `${MIGRATIONS[15]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(15);
    expect(raw.prepare("SELECT name FROM pragma_table_info('tests') WHERE name = 'decision'").all()).toEqual([]);
    expect(raw.prepare("SELECT name FROM pragma_table_info('solutions') WHERE name = 'dropped_at'").all()).toEqual([]);
    raw.close();
  });
});
