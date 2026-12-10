import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MergeInput, MergeProposalItem } from "../src/shared/types.ts";
import { MergeEngine, SCRIBE_FAILED, nodeKindOf } from "../src/server/engine/merge-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { MERGE_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { checkMergeProposals } from "../src/server/providers/scribe.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-008a: close a session and merge it into the product tree. Test names carry the spec's AC ids. */

type Script = MergeProposalItem[] | ProviderError | ((input: MergeInput) => unknown[]);

/** A Scribe whose answers come from a queue; with an empty queue every card is new. */
class ScribeDouble extends RecordingProvider {
  readonly script: Script[] = [];

  constructor() {
    super("scribe");
  }

  override async proposeMerge(input: MergeInput, options: ProviderCallOptions): Promise<MergeProposalItem[]> {
    const next = this.script.shift();
    if (next instanceof ProviderError) {
      this.mergeCalls.push(input);
      throw next;
    }
    if (typeof next === "function") {
      this.mergeCalls.push(input);
      return checkMergeProposals(next(input), input);
    }
    if (next) {
      this.mergeCalls.push(input);
      return next;
    }
    return super.proposeMerge(input, options);
  }
}

function setup() {
  const scribe = new ScribeDouble();
  const ctx = makeEngine([scribe]);
  ctx.settings.update({ provider: scribe.id });
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings, { timeoutMs: 200 });
  const product = ctx.store.createProduct("Mall");
  return { ...ctx, scribe, merge, productId: product.id };
}

type Ctx = ReturnType<typeof setup>;

/** A Block B user session with a journey moment (step 10) and an opportunity (step 12). */
function userSession(ctx: Ctx, person: string, opportunity = "I can't tell if there are free spots") {
  const id = ctx.engine.createSession(ctx.productId, person, "A car park", "B").session.id;
  ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Arriving at the car park on Saturday", "Walk me through arriving."); // Journey, a moment
  ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Yes, every time", opportunity.endsWith("?") ? opportunity : `${opportunity}.`); // step 12, an opportunity (own statement)
  return id;
}

const item = (position: number, proposal: MergeProposalItem["proposal"], extra: Partial<MergeProposalItem> = {}): MergeProposalItem => ({
  position,
  proposal,
  targetNodeId: null,
  parentNodeId: null,
  parentCard: null,
  reason: `${proposal} because`,
  ...extra,
});

describe("Scribe checks (CHG-008a)", () => {
  const input: MergeInput = {
    tree: [
      { id: "n-opp", kind: "opportunity", text: "Can't tell if there are free spots", parentId: null },
      { id: "n-moment", kind: "moment", text: "Arriving", parentId: null },
    ],
    cards: [
      { position: 1, step: 10, stepName: "Journey moments", nodeKind: "moment", kind: "question", asked: "q", answer: "a", tag: null, quote: null },
      { position: 2, step: 12, stepName: "Opportunities", nodeKind: "opportunity", kind: "proposal", asked: "Didn't know if there was space", answer: "Yes", tag: "pain", quote: "q" },
    ],
  };

  it("accepts same, child (node or card) and new", () => {
    expect(checkMergeProposals([item(1, "child", { parentNodeId: "n-moment" }), item(2, "same", { targetNodeId: "n-opp" })], input).map((i) => i.proposal)).toEqual(["child", "same"]);
    expect(checkMergeProposals([item(1, "new"), item(2, "child", { parentCard: 1 })], input)[1]).toMatchObject({ proposal: "child", parentCard: 1 });
  });

  it("AC-07: a node of another product, an unknown id, or the wrong kind is offered as new", () => {
    const out = checkMergeProposals([item(1, "same", { targetNodeId: "n-opp" }), item(2, "same", { targetNodeId: "other-product-node" })], input);
    expect(out.map((i) => i.proposal)).toEqual(["new", "new"]);
    expect(out[0]!.reason).toMatch(/not a moment/);
    expect(out[1]!.reason).toMatch(/not in this product's tree/);
    expect(checkMergeProposals([item(1, "child", { parentCard: 1 }), item(2, "child", { parentNodeId: "nope" })], input).map((i) => i.proposal)).toEqual(["new", "new"]);
    // An unknown parent node with a valid parent card: the card is used, the unknown id never.
    expect(checkMergeProposals([item(1, "new"), item(2, "child", { parentNodeId: "nope", parentCard: 1 })], input)[1]).toMatchObject({ proposal: "child", parentNodeId: null, parentCard: 1 });
  });

  it("a wrong number of items, or two for one card, is invalid output", () => {
    expect(() => checkMergeProposals([item(1, "new")], input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    expect(() => checkMergeProposals([item(1, "new"), item(1, "new")], input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("maps steps to node kinds, and an idea tag to idea", () => {
    // CHG-029: 9 Ecosystem, 10 Segments and target, 11 to 14 the earlier Block B, 15 Persona, 16 Journey, 17 Pain points.
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((step) => nodeKindOf({ step, tag: null }))).toEqual([
      "context", "mission", "goal", "rationale", "rationale", "outcome", "user_type", "suspected", "idea",
      "context", "user_type", "context", "moment", "alternative", "opportunity", "context", "moment", "opportunity",
    ]);
    expect(nodeKindOf({ step: 14, tag: "idea" })).toBe("idea");
    expect(nodeKindOf({ step: 14, tag: null, kind: "question" })).toBe("context"); // CHG-009: "which matters most?"
    expect(nodeKindOf({ step: 14, tag: null, kind: "proposal" })).toBe("opportunity");
    expect(nodeKindOf({ step: 17, tag: "pain", kind: "proposal" })).toBe("opportunity");
  });

  it("Claude Code uses the Scribe prompt and lists node ids and numbered cards", async () => {
    const requests: RunRequest[] = [];
    const runner: ProcessRunner = async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: { items: [item(1, "new"), item(2, "same", { targetNodeId: "n-opp" })] } }), stderr: "" };
    };
    const out = await new ClaudeCodeProvider(runner, "claude", 1000, { PATH: "/bin" }).proposeMerge(input, { model: "sonnet", simulatedMode: "normal" });
    expect(out.map((i) => i.proposal)).toEqual(["new", "same"]);
    const args = requests[0]!.args;
    expect(args[args.indexOf("--system-prompt") + 1]).toBe(MERGE_SYSTEM_PROMPT);
    expect(requests[0]!.stdin).toContain("id n-opp [opportunity]");
    expect(requests[0]!.stdin).toContain("2. [opportunity, step 12: Opportunities]");
  });

  it("the simulated Scribe matches exact text and puts opportunities under the session's moment", async () => {
    const out = await new SimulatedProvider().proposeMerge(
      { ...input, cards: [input.cards[0]!, { ...input.cards[1]!, asked: "Can't tell if there are free spots" }] },
      { model: "default", simulatedMode: "normal" },
    );
    expect(out.map((i) => i.proposal)).toEqual(["new", "same"]);
  });
});

describe("closing a session (CHG-008a)", () => {
  it("AC-01: Later leaves it pending, and the product lists it as pending", () => {
    const ctx = setup();
    const id = userSession(ctx, "Ana");
    expect(ctx.merge.close(id).mergeState).toBe("pending");
    expect(ctx.store.listSessions(ctx.productId).map((s) => s.mergeState)).toEqual(["pending"]);
    expect(() => ctx.merge.close(id)).toThrow(EngineError);
  });

  it("a closed session cannot change until it is reopened; a merged one cannot be reopened", async () => {
    const ctx = setup();
    const id = userSession(ctx, "Ana");
    ctx.merge.close(id);
    expect(() => ctx.engine.addAnswer(id, "x", "y?")).toThrow(/closed/);
    const card = ctx.engine.view(id).cards[0]!;
    expect(() => ctx.engine.editCard(id, card.id, card.asked, "changed")).toThrow(/closed/);
    expect(ctx.merge.reopen(id).mergeState).toBe("open");
    ctx.engine.addAnswer(id, "Later answer", "Anything else?");
    ctx.merge.close(id);
    await ctx.merge.startReview(id);
    for (const i of ctx.merge.review(id).items) ctx.merge.decide(id, i.cardId, "accepted");
    ctx.merge.finish(id);
    expect(() => ctx.merge.reopen(id)).toThrow(EngineError);
  });

  it("a session with no cards closes straight to merged", () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Ana", "A car park", "B").session.id;
    expect(ctx.merge.close(id).mergeState).toBe("merged");
  });
});

describe("merge review (CHG-008a)", () => {
  async function reviewOf(ctx: Ctx, id: string) {
    ctx.merge.close(id);
    return ctx.merge.startReview(id);
  }

  it("AC-02: one proposal per card with its reason; nothing changes in the tree before Finish", async () => {
    const ctx = setup();
    const id = userSession(ctx, "Ana");
    const review = await reviewOf(ctx, id);
    expect(review.items.map((i) => [i.position, i.nodeKind, i.proposal, i.decision])).toEqual([
      [1, "moment", "new", "pending"],
      [2, "opportunity", "new", "pending"],
    ]);
    expect(review.items.every((i) => i.reason)).toBe(true);
    for (const i of review.items) ctx.merge.decide(id, i.cardId, "accepted");
    expect(ctx.merge.tree(ctx.productId).nodes).toEqual([]);
    expect(() => ctx.merge.decide(id, "no-such-card", "accepted")).toThrow(EngineError);
  });

  it("Finish is refused while a card is undecided", async () => {
    const ctx = setup();
    const id = userSession(ctx, "Ana");
    const review = await reviewOf(ctx, id);
    ctx.merge.decide(id, review.items[0]!.cardId, "accepted");
    expect(() => ctx.merge.finish(id)).toThrow(/every card/);
  });

  it("AC-06: a review stopped halfway resumes with its decisions, without asking the Scribe again", async () => {
    const ctx = setup();
    const id = userSession(ctx, "Ana");
    const review = await reviewOf(ctx, id);
    ctx.merge.decide(id, review.items[0]!.cardId, "rejected");
    const again = await ctx.merge.startReview(id);
    expect(again.items.map((i) => i.decision)).toEqual(["rejected", "pending"]);
    expect(ctx.scribe.mergeCalls).toHaveLength(1);
  });

  it("AC-03, AC-04, AC-13: same adds evidence and counts users; an opportunity sits under its moment", async () => {
    const ctx = setup();
    const ana = userSession(ctx, "Ana", "Can't tell if there are free spots");
    ctx.scribe.script.push((input) => [{ ...item(1, "new") }, { ...item(2, "child"), parentCard: 1 }].slice(0, input.cards.length));
    let review = await reviewOf(ctx, ana);
    for (const i of review.items) ctx.merge.decide(ana, i.cardId, "accepted");
    let tree = ctx.merge.finish(ana);
    const opp = tree.nodes.find((n) => n.kind === "opportunity")!;
    const moment = tree.nodes.find((n) => n.kind === "moment")!;
    expect(opp.parentId).toBe(moment.id);
    expect(opp.counter).toEqual({ users: 1, of: 1 });
    expect(opp.evidence).toMatchObject([{ person: "Ana", role: "user", quote: "Yes, every time" }]);

    const ben = userSession(ctx, "Ben", "Didn't know if there was space");
    ctx.scribe.script.push((input) => [item(1, "same", { targetNodeId: moment.id }), item(2, "same", { targetNodeId: opp.id })].slice(0, input.cards.length));
    review = await reviewOf(ctx, ben);
    for (const i of review.items) ctx.merge.decide(ben, i.cardId, "accepted");
    tree = ctx.merge.finish(ben);
    const after = tree.nodes.find((n) => n.id === opp.id)!;
    expect(after.evidence.map((e) => e.person)).toEqual(["Ana", "Ben"]);
    expect(after.counter).toEqual({ users: 2, of: 2 });
    expect(tree.nodes.filter((n) => n.kind === "opportunity")).toHaveLength(1);
  });

  it("AC-05: a moved card goes where the PM chose; a rejected card adds nothing", async () => {
    const ctx = setup();
    const ana = userSession(ctx, "Ana");
    const first = await reviewOf(ctx, ana);
    for (const i of first.items) ctx.merge.decide(ana, i.cardId, "accepted");
    const tree = ctx.merge.finish(ana);
    const moment = tree.nodes.find((n) => n.kind === "moment")!;

    const ben = userSession(ctx, "Ben", "The ramp is too steep");
    const review = await reviewOf(ctx, ben);
    ctx.merge.decide(ben, review.items[0]!.cardId, "rejected");
    ctx.merge.decide(ben, review.items[1]!.cardId, "moved", { proposal: "child", targetNodeId: null, parentNodeId: moment.id, parentCardId: null });
    expect(() => ctx.merge.decide(ben, review.items[1]!.cardId, "moved", { proposal: "same", targetNodeId: "elsewhere", parentNodeId: null, parentCardId: null })).toThrow(EngineError);
    const after = ctx.merge.finish(ben);
    expect(after.nodes.filter((n) => n.kind === "moment")).toHaveLength(1);
    expect(after.nodes.find((n) => n.text === "The ramp is too steep.")!.parentId).toBe(moment.id);
  });

  it("AC-08: deleting a merged session removes its evidence; counters go down; empty nodes are flagged, not deleted", async () => {
    const ctx = setup();
    const ana = userSession(ctx, "Ana");
    for (const i of (await reviewOf(ctx, ana)).items) ctx.merge.decide(ana, i.cardId, "accepted");
    const opp = ctx.merge.finish(ana).nodes.find((n) => n.kind === "opportunity")!;
    const ben = userSession(ctx, "Ben");
    ctx.scribe.script.push((input) => input.cards.map((c) => (c.nodeKind === "opportunity" ? item(c.position, "same", { targetNodeId: opp.id }) : item(c.position, "new"))));
    for (const i of (await reviewOf(ctx, ben)).items) ctx.merge.decide(ben, i.cardId, "accepted");
    expect(ctx.merge.finish(ben).nodes.find((n) => n.id === opp.id)!.counter).toEqual({ users: 2, of: 2 });

    ctx.engine.deleteSession(ben);
    let tree = ctx.merge.tree(ctx.productId);
    expect(tree.nodes.find((n) => n.id === opp.id)!.counter).toEqual({ users: 1, of: 1 });
    expect(tree.nodes.filter((n) => n.status === "orphaned")).toHaveLength(1); // Ben's new moment

    ctx.engine.deleteSession(ana);
    tree = ctx.merge.tree(ctx.productId);
    expect(tree.nodes.length).toBeGreaterThan(0);
    expect(tree.nodes.every((n) => n.status === "orphaned")).toBe(true);
  });

  it("AC-09: when the Scribe fails twice, every card is offered as new and the merge still works", async () => {
    const ctx = setup();
    const id = userSession(ctx, "Ana");
    ctx.scribe.script.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "bad"));
    const review = await reviewOf(ctx, id);
    expect(ctx.scribe.mergeCalls).toHaveLength(2);
    expect(review.scribeFailed).toBe(true);
    expect(review.items.every((i) => i.proposal === "new" && i.reason === SCRIBE_FAILED)).toBe(true);
    for (const i of review.items) ctx.merge.decide(id, i.cardId, "accepted");
    expect(ctx.merge.finish(id).nodes).toHaveLength(2);
  });

  it("AC-10: a Block A card is the stakeholder's evidence; stakeholder sessions are not counted", async () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Owner", "A car park", "A").session.id;
    ctx.engine.addAnswer(id, "Agreed", "It must not push traffic onto the neighbors' streets");
    ctx.engine.addAnswer(id, "To bring visitors to the shops", "What is the mall for?");
    for (const i of (await reviewOf(ctx, id)).items) ctx.merge.decide(id, i.cardId, "accepted");
    const tree = ctx.merge.finish(id);
    const guardrail = tree.nodes.find((n) => n.text.startsWith("It must not"))!;
    expect(guardrail).toMatchObject({ kind: "context" });
    expect(guardrail.evidence[0]).toMatchObject({ role: "stakeholder" });
    expect(tree.userSessions).toBe(0);
  });

  it("AC-11: the Scribe receives this product's tree and this session's cards only", async () => {
    const ctx = setup();
    const other = ctx.store.createProduct("Hospital");
    const elsewhere = ctx.engine.createSession(other.id, "Nurse", "A ward app", "B").session.id;
    ctx.engine.addAnswer(elsewhere, "OTHER-PRODUCT-ANSWER", "When?");
    for (const i of (await reviewOf(ctx, elsewhere)).items) ctx.merge.decide(elsewhere, i.cardId, "accepted");
    ctx.merge.finish(elsewhere);

    const id = userSession(ctx, "Ana");
    await reviewOf(ctx, id);
    const input = ctx.scribe.mergeCalls.at(-1)!;
    expect(input.tree).toEqual([]);
    expect(input.cards).toHaveLength(2);
    expect(JSON.stringify(input)).not.toContain("OTHER-PRODUCT");
  });
});

describe("HTTP (CHG-008a)", () => {
  it("closes, reviews, finishes and returns the tree", async () => {
    const { buildServer } = await import("../src/server/server.ts");
    const app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
    try {
      const call = async (method: "GET" | "POST" | "PATCH", url: string, payload?: object) => app.inject({ method, url, ...(payload ? { payload } : {}) });
      const p = (await call("POST", "/api/products", { name: "Mall" })).json() as { id: string };
      const s = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "T", entryBlock: "B" })).json() as { session: { id: string } };
      const id = s.session.id;
      await call("POST", `/api/sessions/${id}/answers`, { answer: "Saturday", ownQuestion: "When?" });
      expect((await call("POST", `/api/sessions/${id}/merge`)).statusCode).toBe(409); // not closed yet
      expect(((await call("POST", `/api/sessions/${id}/close`)).json() as { session: { mergeState: string } }).session.mergeState).toBe("pending");
      const review = (await call("POST", `/api/sessions/${id}/merge`)).json() as { items: { cardId: string }[] };
      expect((await call("PATCH", `/api/sessions/${id}/merge/items/${review.items[0]!.cardId}`, { decision: "maybe" })).statusCode).toBe(400);
      expect((await call("PATCH", `/api/sessions/${id}/merge/items/${review.items[0]!.cardId}`, { decision: "accepted" })).statusCode).toBe(200);
      expect((await call("POST", `/api/sessions/${id}/merge/finish`)).statusCode).toBe(200);
      const tree = (await call("GET", `/api/products/${p.id}/tree`)).json() as { nodes: { text: string }[] };
      expect(tree.nodes.map((n) => n.text)).toEqual(["Saturday"]);
    } finally {
      await app.close();
    }
  });
});

describe("migration 8 (CHG-008a)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function v7Database(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 7)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 7;");
    raw.exec("INSERT INTO products VALUES ('p', 'P', '2026-11-10');");
    raw.exec("INSERT INTO sessions (id, product_id, person, trigger_text, entry_block, current_step, created_at) VALUES ('s', 'p', 'Ana', 'T', 'B', 13, '2026-11-10');");
    return raw;
  }

  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m8-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }

  it("upgrades a v7 database: existing sessions are open, with an empty tree", () => {
    const path = tempPath();
    v7Database(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.getSession("s")).toMatchObject({ mergeState: "open", closedAt: null });
    expect(store.tree.listNodes("p")).toEqual([]);
    store.db.close();
  });

  it("AC-14: migration 8 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v7Database(path);
    expect(() => migrate(raw, [{ version: 8, sql: `${MIGRATIONS[7]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(7);
    const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tree_nodes'").all();
    expect(tables).toEqual([]);
    raw.close();
  });
});
