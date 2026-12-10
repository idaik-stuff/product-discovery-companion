import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PAINS_STEP } from "../src/shared/steps.ts";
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

/** CHG-015b: new pains from tests go into the tree like an interview. Test names carry the spec's AC ids. */

/** One user interview (Ana) merged, a target, a chosen solution and a learned test. */
async function setup() {
  const double = new RecordingProvider("tests-tree");
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const productId = ctx.store.createProduct("Mall").id;
  const mergeAll = async (id: string) => {
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I never know which level has free spaces", "I can't tell if there are free spots.");
  merge.close(ana);
  const tree = await mergeAll(ana);
  ctx.settings.update({ provider: double.id });
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ideation.addIdea(productId, { text: "A live map at the entrance", type: "digital" });
  ideation.choose(ideation.board(productId).ideas[0]!.id, true);
  const solutionId = ideation.board(productId).ideas[0]!.solutionId!;
  const a = assumptions.add(productId, { solutionId, text: "Drivers trust a live map", category: "desirability", origin: "team", exercise: "check" }).addedId;
  mapping.place(a, "high", "little", null);
  mapping.testFirst(a, true, null);
  const testId = testing.addTest(a, { type: "prototype", plan: "A hand-made board", participants: "20 drivers on Saturday", criterion: { text: "At least 10 of 20", n: 10, m: 20 } }, null).items[0]!.tests[0]!.id;
  testing.start(testId, null);
  return { ...ctx, double, merge, testing, productId, testId, mergeAll, learn: () => testing.learn(testId, { n: 12, m: 20, learning: "Most followed it", verdict: "supported", decision: "continue" }, null) };
}

const said = [
  { statement: "I can't find the lift from my level", quote: "I always get lost looking for the lift" },
  { statement: "Paying on the way out is slow", quote: "The pay machine queue took longer than parking" },
];

describe("test sessions (CHG-015b)", () => {
  it("AC-09: what one person said becomes a closed test session waiting for its merge; the tree is unchanged until the PM decides", async () => {
    const { testing, store, merge, productId, testId, learn } = await setup();
    expect(() => testing.addToTree(testId, "Driver 3", said)).toThrow(expect.objectContaining({ status: 409 }));
    learn();
    expect(() => testing.addToTree(testId, " ", said)).toThrow("Say who said it");
    expect(() => testing.addToTree(testId, "Driver 3", [{ statement: "x", quote: " " }])).toThrow("Each one needs their exact words");
    expect(() => testing.addToTree(testId, "Driver 3", [])).toThrow(/Add one to 10/);
    const before = JSON.stringify(merge.tree(productId).nodes);
    const { sessionId } = testing.addToTree(testId, "Driver 3", said);
    const s = store.listSessions(productId).find((x) => x.id === sessionId)!;
    expect(s).toMatchObject({ person: "Driver 3", trigger: "Prototype test: 20 drivers on Saturday", entryBlock: "B", mergeState: "pending", source: "test", testId });
    expect(store.listCards(sessionId).map((c) => [c.step, c.kind, c.asked, c.answer])).toEqual([
      [PAINS_STEP, "proposal", said[0]!.statement, said[0]!.quote], // CHG-029: Pain points, an opportunity in the tree
      [PAINS_STEP, "proposal", said[1]!.statement, said[1]!.quote],
    ]);
    expect(JSON.stringify(merge.tree(productId).nodes)).toBe(before);
  });

  it("AC-09: the merge review gets the test session's cards and this product's tree only, like an interview", async () => {
    const { testing, double, merge, testId, learn } = await setup();
    learn();
    const { sessionId } = testing.addToTree(testId, "Driver 3", said);
    await merge.startReview(sessionId);
    const sent = double.mergeCalls.at(-1)!;
    expect(sent.cards.map((c) => c.answer ?? c.asked)).toHaveLength(2);
    expect(JSON.stringify(sent.cards)).toContain(said[0]!.quote);
    expect(JSON.stringify(sent)).not.toContain("Most followed it");
  });

  it("AC-10: merged, its evidence is marked from a test and the user counters do not count it", async () => {
    const { testing, merge, mergeAll, productId, testId, learn } = await setup();
    learn();
    const before = merge.tree(productId);
    const { sessionId } = testing.addToTree(testId, "Driver 3", said);
    const tree = await mergeAll(sessionId);
    expect(tree.userSessions).toBe(before.userSessions);
    const lift = tree.nodes.find((n) => n.text === said[0]!.statement)!;
    expect(lift.evidence).toEqual([expect.objectContaining({ quote: said[0]!.quote, person: "Driver 3", role: "user", fromTest: true })]);
    expect(lift.counter).toEqual({ users: 0, of: before.userSessions });
    expect(tree.coverage).toEqual(before.coverage);
    // Interview evidence is not marked.
    expect(tree.nodes.flatMap((n) => n.evidence).filter((e) => e.person === "Ana").every((e) => !e.fromTest)).toBe(true);
  });
});

describe("migration 17 (CHG-015b)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v16(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 16)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 16;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m17-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v16 database; existing sessions are interviews", () => {
    const path = tempPath();
    const raw = v16(path);
    raw.exec("INSERT INTO products (id, name, created_at) VALUES ('p', 'P', '2026-11-10')");
    raw.exec("INSERT INTO sessions (id, product_id, person, trigger_text, entry_block, current_step, created_at) VALUES ('s', 'p', 'Ana', 'T', 'B', 9, '2026-11-10')");
    raw.close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.listSessions("p")[0]).toMatchObject({ source: "interview", testId: null });
    store.db.close();
  });
  it("AC-11: migration 17 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v16(path);
    expect(() => migrate(raw, [{ version: 17, sql: `${MIGRATIONS[16]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(16);
    expect(raw.prepare("SELECT name FROM pragma_table_info('sessions') WHERE name IN ('source', 'test_id')").all()).toEqual([]);
    raw.close();
  });
});
