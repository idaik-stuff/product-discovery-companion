import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { legacyCard, makeEngine } from "./helpers.ts";
import { withoutBoard } from "./helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

/** CHG-009: opportunity prioritization. Test names carry the spec's AC ids. The simulated Scribe merges exact matches. */

function setup() {
  const ctx = makeEngine();
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  return { ...ctx, merge, priorities, productId: ctx.store.createProduct("Mall").id };
}
type Ctx = ReturnType<typeof setup>;

async function mergeAll(ctx: Ctx, id: string) {
  ctx.merge.close(id);
  for (const i of (await ctx.merge.startReview(id)).items) ctx.merge.decide(id, i.cardId, "accepted");
  return ctx.merge.finish(id);
}

/** Owner: mission, a goal kept as an assumption, a user type, a suspected pain. */
async function owner(ctx: Ctx) {
  const id = ctx.engine.createSession(ctx.productId, "Owner", "A car park", "A").session.id;
  ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Make the mall the easy choice", "What is the mall for?"); // mission
  ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Agreed", "More weekend visits"); // goal
  while (ctx.engine.view(id).currentStep < 10) ctx.engine.next(id);
  ctx.engine.addAnswer(id, "First-time visitors", "Who?"); // user type
  legacyCard(ctx.store, id, 7, "Where do they struggle?", "They forget where they parked"); // suspected, never heard (from before CHG-026)
  return mergeAll(ctx, id);
}

/** A user with a moment, an alternative, opportunities and the closing "matters most" answer. */
async function user(ctx: Ctx, person: string, opportunities: string[], mattersMost?: string) {
  const id = ctx.engine.createSession(ctx.productId, person, "A car park", "B").session.id;
  ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Arriving on Saturday", "Walk me through arriving?"); // Journey: a moment
  // Current alternatives is retired (CHG-029): an alternative only comes from an interview from before.
  ctx.store.addCard(id, 13, "What do you do instead?", "I park at the supermarket", "own", false, "question");
  ctx.engine.next(id);
  for (const o of opportunities) ctx.engine.addAnswer(id, `Yes, ${person} said it`, o); // Pain points: opportunities (statements)
  ctx.engine.next(id);
  if (mattersMost) ctx.engine.addAnswer(id, mattersMost, "Which of these matters most to you?"); // Prioritize
  return mergeAll(ctx, id);
}

async function product(ctx: Ctx) {
  await owner(ctx);
  await user(ctx, "Ana", ["I can't tell if there are free spots."], "Knowing there is a space");
  const tree = await user(ctx, "Ben", ["I can't tell if there are free spots.", "The ramp is too steep."]);
  return tree.nodes.find((n) => n.kind === "moment")!;
}

describe("prioritization levels and hints (CHG-009)", () => {
  it("AC-01: the top lists moments; a moment compares only its own opportunities", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const top = ctx.priorities.level(ctx.productId, null);
    expect(top.moments).toEqual([{ nodeId: moment.id, text: "Arriving on Saturday", opportunities: 2 }]);
    const level = ctx.priorities.level(ctx.productId, moment.id);
    expect(level.path.map((p) => p.text)).toEqual(["Arriving on Saturday"]);
    expect(level.rows.map((r) => [r.text, r.counter])).toEqual([
      ["I can't tell if there are free spots.", { users: 2, of: 2 }],
      ["The ramp is too steep.", { users: 1, of: 2 }],
    ]);
    expect(() => ctx.priorities.level(ctx.productId, "not-a-node")).toThrow(EngineError);
  });

  it("AC-02, AC-08: hints come from the tree only; empty cells are '?'", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const [spots, ramp] = ctx.priorities.level(ctx.productId, moment.id).rows;
    expect(spots!.hints.size).toEqual(["2 of 2 users"]);
    expect(spots!.hints.market).toEqual(["Today they: I park at the supermarket"]);
    expect(spots!.hints.company).toEqual(["Mission: Make the mall the easy choice", "Goal: More weekend visits"]);
    expect(spots!.hints.customer).toEqual(["“Yes, Ana said it” — Ana", "“Yes, Ben said it” — Ben", "Most important to them: Knowing there is a space"]);
    expect(ramp!.hints.customer).toEqual(["“Yes, Ben said it” — Ben"]);

    // A product with no Block A nodes and no alternatives: Company and Market are empty ("?").
    const bare = setup();
    const id = bare.engine.createSession(bare.productId, "Cy", "A car park", "B").session.id;
    for (let i = 0; i < 2; i++) bare.engine.next(id);
    bare.engine.addAnswer(id, "Yes", "Paying is slow.");
    await mergeAll(bare, id);
    const row = bare.priorities.level(bare.productId, null).rows[0]!;
    expect(row.hints.company).toEqual([]);
    expect(row.hints.market).toEqual([]);
  });

  it("AC-04, AC-09: a suspected pain with no user cannot be chosen; thin rows and who to interview next", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const top = ctx.priorities.level(ctx.productId, null);
    const suspected = top.rows.find((r) => r.text === "They forget where they parked")!;
    expect(suspected).toMatchObject({ choosable: false, suspectedState: "not-heard" });
    expect(suspected.notChoosableReason).toMatch(/at least one user quote/);
    expect(() => ctx.priorities.choose(ctx.productId, suspected.nodeId, "Because")).toThrow(EngineError);

    const rows = ctx.priorities.level(ctx.productId, moment.id).rows;
    expect(rows.map((r) => r.thin)).toEqual([false, true]);
    expect(top.interviewNext).toEqual(["First-time visitors: not interviewed yet"]);
  });

  it("AC-07: ratings are kept per criterion; there is no score", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const row = ctx.priorities.level(ctx.productId, moment.id).rows[0]!;
    ctx.priorities.setRating(row.nodeId, "size", "high");
    ctx.priorities.setRating(row.nodeId, "customer", "low");
    ctx.priorities.setRating(row.nodeId, "customer", null);
    const again = ctx.priorities.level(ctx.productId, moment.id).rows[0]!;
    expect(again.ratings).toEqual({ size: "high" });
    expect(Object.keys(again)).not.toContain("score");
  });

  it("AC-11: rating or choosing a node that is not an opportunity of this product is refused", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    expect(() => ctx.priorities.setRating(moment.id, "size", "high")).toThrow(EngineError);
    const other = setup();
    const otherMoment = await product(other);
    const otherRow = other.priorities.level(other.productId, otherMoment.id).rows[0]!;
    expect(() => ctx.priorities.choose(ctx.productId, otherRow.nodeId, "Because")).toThrow(EngineError);
  });
});

describe("choosing and the decision log (CHG-009)", () => {
  it("AC-03: a choice needs a reason", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const row = ctx.priorities.level(ctx.productId, moment.id).rows[0]!;
    expect(() => ctx.priorities.choose(ctx.productId, row.nodeId, "   ")).toThrow(/one sentence/);
  });

  it("AC-06: a new choice supersedes the old one, which stays in the log", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const [spots, ramp] = ctx.priorities.level(ctx.productId, moment.id).rows;
    let log = ctx.priorities.choose(ctx.productId, spots!.nodeId, "Most users feel it");
    expect(log.target).toMatchObject({ nodeId: spots!.nodeId, reason: "Most users feel it", snapshot: { users: 2, of: 2, openConflicts: 0 } });
    expect(ctx.priorities.level(ctx.productId, moment.id).rows[0]!.isTarget).toBe(true);
    log = ctx.priorities.choose(ctx.productId, ramp!.nodeId, "Cheaper to test");
    expect(log.target!.nodeId).toBe(ramp!.nodeId);
    expect(log.log.map((d) => [d.nodeText, d.supersededBy === null])).toEqual([
      ["The ramp is too steep.", true],
      ["I can't tell if there are free spots.", false],
    ]);
    expect(log.log[1]!.supersededBy).toBe(log.log[0]!.id);
  });

  it("AC-05: a later merge that changes the target's counter asks to review; the decision does not change", async () => {
    const ctx = setup();
    const moment = await product(ctx);
    const spots = ctx.priorities.level(ctx.productId, moment.id).rows[0]!;
    ctx.priorities.choose(ctx.productId, spots.nodeId, "Most users feel it");
    expect(ctx.priorities.log(ctx.productId).notice).toBeNull();

    await user(ctx, "Cy", ["The lifts are slow."]); // a third user session changes "2 of 2" to "2 of 3"
    const log = ctx.priorities.log(ctx.productId);
    expect(log.notice).toMatchObject({ nodeId: spots.nodeId, parentId: moment.id });
    expect(log.notice!.changes).toEqual(["The counter went from 2 of 2 to 2 of 3 users."]);
    expect(log.target).toMatchObject({ nodeId: spots.nodeId, snapshot: { users: 2, of: 2 } });
  });

  it("the HTTP API serves levels, ratings and decisions", async () => {
    const { buildServer } = await import("../src/server/server.ts");
    const app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
    try {
      const call = async (method: "GET" | "POST" | "PUT", url: string, payload?: object) => app.inject({ method, url, ...(payload ? { payload } : {}) });
      const p = (await call("POST", "/api/products", { name: "Mall" })).json() as { id: string };
      const s = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "T", entryBlock: "B" })).json() as { session: { id: string } };
      const id = s.session.id;
      for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${id}/next`);
      await call("POST", `/api/sessions/${id}/answers`, { answer: "Yes", ownQuestion: "Paying is slow." });
      await call("POST", `/api/sessions/${id}/close`);
      const review = (await call("POST", `/api/sessions/${id}/merge`)).json() as { items: { cardId: string }[] };
      for (const i of review.items) await app.inject({ method: "PATCH", url: `/api/sessions/${id}/merge/items/${i.cardId}`, payload: { decision: "accepted" } });
      await call("POST", `/api/sessions/${id}/merge/finish`);
      const level = (await call("GET", `/api/products/${p.id}/prioritization?parent=none`)).json() as { rows: { nodeId: string }[] };
      const nodeId = level.rows[0]!.nodeId;
      expect((await call("PUT", `/api/nodes/${nodeId}/ratings/size`, { value: "high" })).statusCode).toBe(200);
      expect((await call("PUT", `/api/nodes/${nodeId}/ratings/beauty`, { value: "high" })).statusCode).toBe(400);
      expect((await call("POST", `/api/products/${p.id}/decisions`, { nodeId, reason: "" })).statusCode).toBe(400);
      const log = (await call("POST", `/api/products/${p.id}/decisions`, { nodeId, reason: "Only one" })).json() as { target: { nodeText: string } };
      expect(log.target.nodeText).toBe("Paying is slow.");
    } finally {
      await app.close();
    }
  });
});

describe("migration 10 (CHG-009)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function v9(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 9)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 9;");
    raw.exec("INSERT INTO products VALUES ('p', 'P', '2026-11-10');");
    return raw;
  }

  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m10-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }

  it("upgrades a v9 database with empty ratings and decisions", () => {
    const path = tempPath();
    v9(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.priorities.listDecisions("p")).toEqual([]);
    store.db.close();
  });

  it("AC-10: migration 10 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v9(path);
    expect(() => migrate(raw, [{ version: 10, sql: `${MIGRATIONS[9]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(9);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('ratings', 'decisions')").all()).toEqual([]);
    raw.close();
  });
});
