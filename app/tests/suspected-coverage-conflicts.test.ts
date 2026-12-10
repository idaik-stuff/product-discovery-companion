import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MergeInput, MergeProposalItem } from "../src/shared/types.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { checkMergeProposals } from "../src/server/providers/scribe.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import type { ProviderCallOptions } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, legacyCard, makeEngine } from "./helpers.ts";

/** CHG-008b: suspected pains meet users, coverage, contradictions. Test names carry the spec's AC ids. */

/** A Scribe whose answer is computed from the input; with none queued, every card is new. */
class ScribeDouble extends RecordingProvider {
  readonly script: ((input: MergeInput) => unknown[])[] = [];

  constructor() {
    super("scribe8b");
  }

  override async proposeMerge(input: MergeInput, options: ProviderCallOptions): Promise<MergeProposalItem[]> {
    const next = this.script.shift();
    if (next) return checkMergeProposals(next(input), input);
    return super.proposeMerge(input, options);
  }
}

function setup() {
  const scribe = new ScribeDouble();
  const ctx = makeEngine([scribe]);
  ctx.settings.update({ provider: scribe.id });
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  return { ...ctx, scribe, merge, productId: ctx.store.createProduct("Mall").id };
}
type Ctx = ReturnType<typeof setup>;

const item = (position: number, proposal: string, extra: object = {}) => ({ position, proposal, targetNodeId: null, parentNodeId: null, parentCard: null, reason: "r", ...extra });

async function mergeAll(ctx: Ctx, id: string) {
  ctx.merge.close(id);
  for (const i of (await ctx.merge.startReview(id)).items) ctx.merge.decide(id, i.cardId, "accepted");
  return ctx.merge.finish(id);
}

/** A stakeholder session with a suspected pain (step 7), a user type (step 6) and a goal (step 2). */
async function stakeholder(ctx: Ctx) {
  const id = ctx.engine.createSession(ctx.productId, "Owner", "A car park", "A").session.id;
  ctx.engine.next(id);
  ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Revenue from the car park first", "What does the mall want?"); // goal
  while (ctx.engine.view(id).currentStep < 10) ctx.engine.next(id);
  ctx.engine.addAnswer(id, "First-time visitors", "Who uses it?"); // user type
  legacyCard(ctx.store, id, 7, "Where do people struggle?", "They circle to find a free space"); // suspected pain, from before CHG-026
  return mergeAll(ctx, id);
}

/** A user session with one opportunity (step 12). */
function userSession(ctx: Ctx, person: string, statement: string, userTypeNodeId: string | null = null) {
  const id = ctx.engine.createSession(ctx.productId, person, "A car park", "B").session.id;
  if (userTypeNodeId) ctx.merge.setUserType(id, userTypeNodeId);
  for (let i = 0; i < 2; i++) ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Yes, every Saturday", statement);
  return id;
}

describe("Scribe rules (CHG-008b)", () => {
  const input: MergeInput = {
    tree: [
      { id: "s1", kind: "suspected", text: "They circle to find a free space", parentId: null },
      { id: "g1", kind: "goal", text: "Revenue first", parentId: null },
    ],
    cards: [
      { position: 1, step: 12, stepName: "Opportunities", nodeKind: "opportunity", kind: "proposal", asked: "I drive round looking for a space.", answer: "Yes", tag: "pain", quote: null },
      { position: 2, step: 2, stepName: "Business goal", nodeKind: "goal", kind: "question", asked: "q", answer: "Visitors first", tag: null, quote: null },
    ],
  };

  it("a user's opportunity can be the same as a suspected pain; a conflict needs the same kind", () => {
    const out = checkMergeProposals([item(1, "same", { targetNodeId: "s1" }), item(2, "conflict", { targetNodeId: "g1" })], input);
    expect(out.map((i) => [i.proposal, i.targetNodeId])).toEqual([["same", "s1"], ["conflict", "g1"]]);
  });

  it("AC-09: a conflict with another kind or another product's node is offered as new", () => {
    const out = checkMergeProposals([item(1, "conflict", { targetNodeId: "g1" }), item(2, "conflict", { targetNodeId: "elsewhere" })], input);
    expect(out.map((i) => i.proposal)).toEqual(["new", "new"]);
    // The suspected-pain exception is for `same` only, and for opportunities only.
    expect(checkMergeProposals([item(1, "conflict", { targetNodeId: "s1" }), item(2, "same", { targetNodeId: "s1" })], input).map((i) => i.proposal)).toEqual(["new", "new"]);
  });
});

describe("suspected pains (CHG-008b)", () => {
  it("AC-03: a suspected pain no user mentioned reads not heard yet", async () => {
    const ctx = setup();
    const tree = await stakeholder(ctx);
    expect(tree.nodes.find((n) => n.kind === "suspected")).toMatchObject({ wasSuspected: true, suspectedState: "not-heard", heardFrom: 0 });
  });

  it("AC-01, AC-02: a user's opportunity accepted as the same makes it heard, an opportunity, with both evidences", async () => {
    const ctx = setup();
    const suspected = (await stakeholder(ctx)).nodes.find((n) => n.kind === "suspected")!;
    const ana = userSession(ctx, "Ana", "I drive round and round looking for a space.");
    ctx.scribe.script.push((input) => input.cards.map((c) => item(c.position, "same", { targetNodeId: suspected.id })));
    const tree = await mergeAll(ctx, ana);
    const node = tree.nodes.find((n) => n.id === suspected.id)!;
    expect(node).toMatchObject({ kind: "opportunity", wasSuspected: true, suspectedState: "heard", heardFrom: 1, counter: { users: 1, of: 1 } });
    expect(node.evidence.map((e) => [e.person, e.role])).toEqual([["Owner", "stakeholder"], ["Ana", "user"]]);
  });

  it("AC-04: a suspected pain contradicted by a user reads contradicted", async () => {
    const ctx = setup();
    const suspected = (await stakeholder(ctx)).nodes.find((n) => n.kind === "suspected")!;
    // A user opportunity that says the opposite: accepted as a conflict against the suspected pain by the PM.
    const ana = userSession(ctx, "Ana", "Finding a space is easy, I never circle.");
    ctx.merge.close(ana);
    const review = await ctx.merge.startReview(ana);
    ctx.merge.decide(ana, review.items[0]!.cardId, "moved", { proposal: "conflict", targetNodeId: suspected.id, parentNodeId: null, parentCardId: null });
    const tree = ctx.merge.finish(ana);
    expect(tree.nodes.find((n) => n.id === suspected.id)).toMatchObject({ suspectedState: "contradicted", inConflict: true });
  });
});

describe("contradictions (CHG-008b)", () => {
  it("AC-07, AC-08: an accepted conflict keeps both nodes side by side until resolved, and can be reopened", async () => {
    const ctx = setup();
    const goal = (await stakeholder(ctx)).nodes.find((n) => n.kind === "goal")!;
    const marketing = ctx.engine.createSession(ctx.productId, "Marketing", "A car park", "A").session.id;
    ctx.engine.next(marketing);
    ctx.engine.next(marketing);
    ctx.engine.addAnswer(marketing, "Visitors first, revenue can wait", "What does the mall want?");
    ctx.scribe.script.push((input) => input.cards.map((c) => item(c.position, "conflict", { targetNodeId: goal.id })));
    let tree = await mergeAll(ctx, marketing);
    const conflict = tree.conflicts[0]!;
    expect(tree.conflicts).toHaveLength(1);
    expect(conflict).toMatchObject({ otherNodeId: goal.id, resolved: false });
    const other = tree.nodes.find((n) => n.id === conflict.nodeId)!;
    expect(other).toMatchObject({ kind: "goal", text: "Visitors first, revenue can wait", inConflict: true, parentId: goal.parentId });
    expect(tree.nodes.find((n) => n.id === goal.id)!.inConflict).toBe(true);
    // A stakeholder-only disagreement is not "contradicted" evidence against anything suspected.
    expect(tree.nodes.find((n) => n.kind === "suspected")!.suspectedState).toBe("not-heard");

    tree = ctx.merge.resolveConflict(conflict.id, true);
    expect(tree.nodes.filter((n) => n.inConflict)).toEqual([]);
    expect(tree.nodes.map((n) => n.id)).toContain(conflict.nodeId);
    tree = ctx.merge.resolveConflict(conflict.id, false);
    expect(tree.nodes.filter((n) => n.inConflict)).toHaveLength(2);
    expect(() => ctx.merge.resolveConflict("nope", true)).toThrow(EngineError);
  });

  it("a move to 'contradicts' a node of another product is refused", async () => {
    const ctx = setup();
    await stakeholder(ctx);
    const ana = userSession(ctx, "Ana", "Some statement.");
    ctx.merge.close(ana);
    const review = await ctx.merge.startReview(ana);
    expect(() => ctx.merge.decide(ana, review.items[0]!.cardId, "moved", { proposal: "conflict", targetNodeId: "other-product", parentNodeId: null, parentCardId: null })).toThrow(EngineError);
  });
});

describe("coverage (CHG-008b)", () => {
  it("AC-05, AC-06: sessions are counted per user type; a type with none and untyped sessions show apart", async () => {
    const ctx = setup();
    const tree = await stakeholder(ctx);
    const firstTime = tree.nodes.find((n) => n.kind === "user_type")!;
    userSession(ctx, "Ana", "I circle.", firstTime.id);
    const ben = userSession(ctx, "Ben", "I circle too.");
    let coverage = ctx.merge.tree(ctx.productId).coverage;
    expect(coverage).toEqual({ types: [{ nodeId: firstTime.id, text: "First-time visitors", sessions: 1 }], untyped: 1, groups: [] });

    ctx.merge.setUserType(ben, firstTime.id);
    coverage = ctx.merge.tree(ctx.productId).coverage;
    expect(coverage.types[0]!.sessions).toBe(2);
    expect(coverage.untyped).toBe(0);

    const goal = ctx.merge.tree(ctx.productId).nodes.find((n) => n.kind === "goal")!;
    expect(() => ctx.merge.setUserType(ben, goal.id)).toThrow(EngineError);
    const other = setup();
    const elsewhere = (await stakeholder(other)).nodes.find((n) => n.kind === "user_type")!;
    expect(() => ctx.merge.setUserType(ben, elsewhere.id)).toThrow(EngineError);
  });

  it("a user type with no session reads as zero (shown 'not interviewed yet')", async () => {
    const ctx = setup();
    await stakeholder(ctx);
    expect(ctx.merge.tree(ctx.productId).coverage.types[0]!.sessions).toBe(0);
  });

  it("the HTTP API sets a user type at creation and later, and refuses a wrong node", async () => {
    const { buildServer } = await import("../src/server/server.ts");
    const app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
    try {
      const call = async (method: "GET" | "POST" | "PATCH", url: string, payload?: object) => app.inject({ method, url, ...(payload ? { payload } : {}) });
      const p = (await call("POST", "/api/products", { name: "Mall" })).json() as { id: string };
      const s = (await call("POST", `/api/products/${p.id}/sessions`, { person: "O", trigger: "T", entryBlock: "A" })).json() as { session: { id: string } };
      const owner = s.session.id;
      for (let i = 0; i < 7; i++) await call("POST", `/api/sessions/${owner}/next`); // CHG-029: to Segments and target
      await call("POST", `/api/sessions/${owner}/answers`, { answer: "First-time visitors", ownQuestion: "Who?" });
      await call("POST", `/api/sessions/${owner}/close`);
      const review = (await call("POST", `/api/sessions/${owner}/merge`)).json() as { items: { cardId: string }[] };
      for (const i of review.items) await call("PATCH", `/api/sessions/${owner}/merge/items/${i.cardId}`, { decision: "accepted" });
      const tree = (await call("POST", `/api/sessions/${owner}/merge/finish`)).json() as { nodes: { id: string; kind: string }[] };
      const type = tree.nodes.find((n) => n.kind === "user_type")!;

      const created = await call("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "T", entryBlock: "B", userTypeNodeId: type.id });
      expect((created.json() as { session: { userTypeNodeId: string } }).session.userTypeNodeId).toBe(type.id);
      expect((await call("POST", `/api/products/${p.id}/sessions`, { person: "Ben", trigger: "T", entryBlock: "B", userTypeNodeId: "nope" })).statusCode).toBe(400);
      const id = (created.json() as { session: { id: string } }).session.id;
      expect(((await call("PATCH", `/api/sessions/${id}`, { userTypeNodeId: null })).json() as { session: { userTypeNodeId: null } }).session.userTypeNodeId).toBeNull();
    } finally {
      await app.close();
    }
  });
});

describe("migration 9 (CHG-008b)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function v8Database(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 8)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 8;");
    raw.exec(`
      INSERT INTO products VALUES ('p', 'P', '2026-11-10');
      INSERT INTO sessions (id, product_id, person, trigger_text, entry_block, current_step, created_at, merge_state) VALUES ('s', 'p', 'Ana', 'T', 'B', 13, '2026-11-10', 'pending');
      INSERT INTO tree_nodes (id, product_id, parent_id, kind, text, tag, status, created_at) VALUES ('n-sus', 'p', NULL, 'suspected', 'They circle', NULL, 'active', '2026-11-10');
      INSERT INTO merge_items (session_id, card_id, position, proposal, reason, decision) VALUES ('s', 'c1', 1, 'same', 'r', 'accepted');
    `);
    return raw;
  }

  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m9-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }

  it("AC-10: keeps merge items, marks suspected nodes, sessions have no user type", () => {
    const path = tempPath();
    v8Database(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.tree.listMergeItems("s").map((i) => [i.cardId, i.proposal, i.decision])).toEqual([["c1", "same", "accepted"]]);
    expect(store.tree.listNodes("p")[0]).toMatchObject({ kind: "suspected", wasSuspected: true });
    expect(store.getSession("s")!.userTypeNodeId).toBeNull();
    store.tree.saveMergeItems("s", [{ cardId: "c2", position: 2, proposal: "conflict", targetNodeId: "n-sus", parentNodeId: null, parentCardId: null, reason: "r" }]);
    expect(store.tree.listMergeItems("s")[1]!.proposal).toBe("conflict");
    store.db.close();
  });

  it("AC-11: migration 9 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v8Database(path);
    expect(() => migrate(raw, [{ version: 9, sql: `${MIGRATIONS[8]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(8);
    expect((raw.prepare("SELECT COUNT(*) AS n FROM merge_items").get() as { n: number }).n).toBe(1);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name = 'conflicts'").all()).toEqual([]);
    raw.close();
  });
});
