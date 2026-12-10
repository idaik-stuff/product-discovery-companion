import { describe, expect, it } from "vitest";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { buildOst } from "../src/server/engine/ost-view.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { buildServer } from "../src/server/server.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { RecordingProvider, addNoDataCard, makeEngine } from "./helpers.ts";

/** CHG-013a: the complete OST in the product tree. Test names carry the spec's AC ids. */

/** A product with the step 4 "no data" belief, two user opportunities and, unless asked not to, a target. */
async function setup(withTarget = true) {
  const double = new RecordingProvider("ost");
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const productId = ctx.store.createProduct("Mall").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const owner = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  addNoDataCard(ctx.store, owner);
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I never know which level has free spaces", "I can't tell if there are free spots.");
  ctx.engine.addAnswer(ana, "Paying at the machine takes ages", "Paying on the way out is slow.");
  const tree = await mergeAll(ana);
  const opportunities = tree.nodes.filter((n) => n.kind === "opportunity");
  ctx.settings.update({ provider: double.id });
  if (withTarget) priorities.choose(productId, opportunities[0]!.id, "Felt by users");
  return { ...ctx, merge, priorities, ideation, assumptions, mapping, productId, opportunities, strategyNodeId: tree.nodes.find((n) => n.kind === "rationale")!.id };
}

/** Three ideas on the target's board, the last two chosen, with one assumption each. */
async function withSolutions() {
  const s = await setup();
  s.ideation.addIdea(s.productId, { text: "An app that books a space", type: "digital" });
  s.ideation.addIdea(s.productId, { text: "Signs to free spaces", type: "physical" });
  s.ideation.addIdea(s.productId, { text: "A live map at the entrance", type: "digital" });
  const ideas = s.ideation.board(s.productId).ideas.filter((i) => i.origin === "team");
  s.ideation.choose(ideas[1]!.id, true);
  s.ideation.choose(ideas[2]!.id, true);
  const chosen = s.ideation.board(s.productId).ideas.filter((i) => i.chosen);
  const [signs, live] = chosen.map((i) => i.solutionId!) as [string, string];
  const add = (text: string, solutionId: string) => s.assumptions.add(s.productId, { solutionId, text, category: "desirability", origin: "team", exercise: "check" }).addedId;
  const look = add("Drivers look up at signs", signs);
  const trust = add("Drivers trust a live map", live);
  return { ...s, signs, live, look, trust };
}

describe("OST branches (CHG-013a)", () => {
  it("AC-01: under the target, its ideas with the chosen ones first; each chosen one's assumptions with category and quadrant", async () => {
    const { store, productId, mapping, look, opportunities } = await withSolutions();
    mapping.place(look, "high", "little", null);
    mapping.testFirst(look, true, null);
    const ost = buildOst(store, productId);
    expect(ost.branches).toHaveLength(1);
    const [branch] = ost.branches;
    expect(branch).toMatchObject({ opportunityId: opportunities[0]!.id, current: true, reason: "Felt by users" });
    expect(branch!.solutions.map((s) => [s.text, s.chosen])).toEqual([
      ["Signs to free spaces", true],
      ["A live map at the entrance", true],
      ["An app that books a space", false],
    ]);
    expect(branch!.solutions[0]!.assumptions).toEqual([
      { id: look, text: "Drivers look up at signs", category: "desirability", importance: "high", evidence: "little", testFirst: true, testOnce: false, strategyText: null, tests: [] },
    ]);
    expect(branch!.solutions[1]!.assumptions[0]).toMatchObject({ text: "Drivers trust a live map", importance: null, evidence: null, testFirst: false });
    expect(branch!.solutions[2]!.assumptions).toEqual([]);
  });

  it("AC-03: an assumption linked to two solutions appears under both, marked test once", async () => {
    const { store, productId, assumptions, look, signs, live } = await withSolutions();
    assumptions.link(look, live, true, signs);
    const [signsSol, liveSol] = buildOst(store, productId).branches[0]!.solutions;
    expect(signsSol!.assumptions.find((a) => a.id === look)).toMatchObject({ testOnce: true });
    expect(liveSol!.assumptions.find((a) => a.id === look)).toMatchObject({ testOnce: true });
  });

  it("AC-04: a strategy assumption shows its Block A node's text", async () => {
    const { store, productId, assumptions, signs, strategyNodeId } = await withSolutions();
    assumptions.addStrategy(productId, signs, strategyNodeId);
    const strategy = buildOst(store, productId).branches[0]!.solutions[0]!.assumptions.find((a) => a.strategyText);
    expect(strategy).toMatchObject({ strategyText: "No data yet on: the neighbors' streets. They are beliefs to check." });
  });

  it("AC-05: a change on its page shows in the next build; tree_nodes holds no copy; merged duplicates are hidden", async () => {
    const { store, productId, assumptions, mapping, look, trust, live } = await withSolutions();
    const count = () => (store.db.prepare("SELECT COUNT(*) AS n FROM tree_nodes WHERE product_id = ?").get(productId) as { n: number }).n;
    const before = count();
    assumptions.update(look, "Drivers read signs while driving", "usability", null);
    mapping.place(look, "low", "some", null);
    expect(buildOst(store, productId).branches[0]!.solutions[0]!.assumptions[0]).toMatchObject({ text: "Drivers read signs while driving", category: "usability", importance: "low", evidence: "some" });
    const dup = assumptions.add(productId, { solutionId: live, text: "Drivers trust the map", category: "desirability", origin: "team", exercise: "check" }).addedId;
    store.tx(() => store.assumptions.merge(dup, trust));
    expect(buildOst(store, productId).branches[0]!.solutions[1]!.assumptions.map((a) => a.id)).toEqual([trust]);
    expect(count()).toBe(before);
  });

  it("AC-06: after a new target, the earlier one keeps its solutions and assumptions, listed after the current one", async () => {
    const { store, productId, priorities, opportunities, look } = await withSolutions();
    priorities.choose(productId, opportunities[1]!.id, "Slow exit is the bigger pain");
    const ost = buildOst(store, productId);
    expect(ost.branches.map((b) => [b.opportunityId, b.current, b.reason])).toEqual([
      [opportunities[1]!.id, true, "Slow exit is the bigger pain"],
      [opportunities[0]!.id, false, "Felt by users"],
    ]);
    expect(ost.branches[0]!.solutions).toEqual([]);
    expect(ost.branches[1]!.solutions[0]!.assumptions.map((a) => a.id)).toEqual([look]);
  });

  it("AC-07: solutions and assumptions do not change the tree, its counters or sessions", async () => {
    const s = await setup();
    const before = JSON.stringify(s.merge.tree(s.productId));
    s.ideation.addIdea(s.productId, { text: "Signs to free spaces", type: "physical" });
    const idea = s.ideation.board(s.productId).ideas.find((i) => i.origin === "team")!;
    s.ideation.choose(idea.id, true);
    const solutionId = s.ideation.board(s.productId).ideas.find((i) => i.id === idea.id)!.solutionId!;
    s.assumptions.add(s.productId, { solutionId, text: "Drivers look up", category: "desirability", origin: "team", exercise: "check" });
    expect(JSON.stringify(s.merge.tree(s.productId))).toBe(before);
  });

  it("AC-08: with no target, there are no branches", async () => {
    const { store, productId } = await setup(false);
    expect(buildOst(store, productId)).toEqual({ productId, branches: [] });
  });

  it("an unknown product is a 404", async () => {
    const { store } = await setup(false);
    expect(() => buildOst(store, "nope")).toThrow(EngineError);
  });
});

describe("OST API (CHG-013a)", () => {
  it("GET /api/products/:id/ost returns the branches; unknown product → 404", async () => {
    const app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
    try {
      const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Mall" } })).json() as { id: string };
      const res = await app.inject({ method: "GET", url: `/api/products/${p.id}/ost` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ productId: p.id, branches: [] });
      expect((await app.inject({ method: "GET", url: "/api/products/nope/ost" })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
