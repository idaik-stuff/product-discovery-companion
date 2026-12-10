import { describe, expect, it } from "vitest";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { C4Engine } from "../src/server/engine/c4-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { TestingEngine } from "../src/server/engine/testing-engine.ts";
import { type CriticalPick, type CriticalPickInput, checkCriticalPick } from "../src/server/providers/c4.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-043: C4 Assumptions and experiments. Test names carry the spec's AC ids. */

class Critical extends SimulatedProvider {
  override readonly id = "critical" as "simulated";
  inputs: CriticalPickInput[] = [];
  override async pickCritical(input: CriticalPickInput, options: ProviderCallOptions): Promise<CriticalPick> {
    this.inputs.push(input);
    return super.pickCritical(input, options);
  }
}

async function setup() {
  const provider = new Critical();
  const ctx = makeEngine([provider]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const c4 = new C4Engine(ctx.store, ctx.registry, ctx.settings, ideation, assumptions, mapping, testing);
  const productId = ctx.store.createProduct("Mall").id;
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  merge.close(ana);
  for (const i of (await merge.startReview(ana)).items) merge.decide(ana, i.cardId, "accepted");
  const tree = merge.finish(ana);
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  for (const text of ["Signs to free spaces", "A map in the app"]) ideation.addIdea(productId, { text, type: "physical" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  ctx.settings.update({ provider: provider.id });
  const [a, b] = c4.board(productId).solutions;
  return { ...ctx, provider, c4, productId, a: a!, b: b! };
}

describe("C4 Assumptions and experiments (CHG-043)", () => {
  it("AC-01: the table has five categories × the options, with what the trio wrote in each cell", async () => {
    const ctx = await setup();
    let b = ctx.c4.board(ctx.productId);
    expect(b.table.map((r) => r.category)).toEqual(["desirability", "usability", "feasibility", "viability", "ethics"]);
    expect(b.table.every((r) => Object.keys(r.cells).length === 2 && Object.values(r.cells).every((c) => c.length === 0))).toBe(true);
    b = ctx.c4.addAssumption(ctx.productId, ctx.a.id, "usability", "Will drivers read a sign while driving?");
    expect(b.table.find((r) => r.category === "usability")!.cells[ctx.a.id]).toEqual([expect.objectContaining({ text: "Will drivers read a sign while driving?" })]);
    expect(b.map).toHaveLength(1);
    expect(b.map[0]).toMatchObject({ importance: null, evidence: null, testFirst: false });
  });

  it("AC-02, AC-03: the model's pick ticks one per option in test first, said openly; it sees only the target and the candidates", async () => {
    const ctx = await setup();
    for (const [s, text] of [[ctx.a, "Will drivers read a sign while driving?"], [ctx.a, "Can we count free spaces?"], [ctx.b, "Will they open the app before parking?"]] as const) {
      ctx.c4.addAssumption(ctx.productId, s.id, "desirability", text);
    }
    let b = ctx.c4.board(ctx.productId);
    for (const m of b.map) ctx.c4.place(ctx.productId, m.id, "high", "little");
    b = await ctx.c4.prepare(ctx.productId);
    expect(ctx.provider.inputs).toHaveLength(1);
    expect(Object.keys(ctx.provider.inputs[0]!).sort()).toEqual(["opportunity", "solutions"]);
    expect(ctx.provider.inputs[0]!.solutions.map((s) => s.assumptions.length)).toEqual([2, 1]);
    expect(b.map.filter((m) => m.testFirst).map((m) => m.text).sort()).toEqual(["Will drivers read a sign while driving?", "Will they open the app before parking?"]);
    expect(b.pick!.why[ctx.a.id]).toBeTruthy();
    // Prepared once: opening again asks nothing.
    await ctx.c4.prepare(ctx.productId);
    expect(ctx.provider.inputs).toHaveLength(1);
    // Each ticked assumption has a suggested experiment.
    expect(b.experiments).toHaveLength(2);
    expect(b.experiments.every((e) => e.test?.suggested && e.test.plan)).toBe(true);
  });

  it("AC-02: an option placed later still gets the model's pick; an option already picked keeps its pick", async () => {
    const ctx = await setup();
    ctx.c4.addAssumption(ctx.productId, ctx.a.id, "desirability", "Will drivers read a sign?");
    ctx.c4.place(ctx.productId, ctx.c4.board(ctx.productId).map[0]!.id, "high", "little");
    let b = await ctx.c4.prepare(ctx.productId);
    const first = b.pick!.bySolution[ctx.a.id];
    expect(b.pickPending).toBe(false);
    b = ctx.c4.addAssumption(ctx.productId, ctx.b.id, "desirability", "Will they open the app?");
    b = ctx.c4.place(ctx.productId, b.map.find((m) => m.text === "Will they open the app?")!.id, "high", "little");
    expect(b.pickPending).toBe(true);
    b = await ctx.c4.prepare(ctx.productId);
    expect(ctx.provider.inputs).toHaveLength(2);
    expect(b.pick!.bySolution[ctx.a.id]).toEqual(first);
    expect(b.map.filter((m) => m.testFirst)).toHaveLength(2);
  });

  it("AC-03: a third tick for one option is refused; outside test first the tick is refused", async () => {
    const ctx = await setup();
    for (const text of ["One?", "Two?", "Three?"]) ctx.c4.addAssumption(ctx.productId, ctx.a.id, "feasibility", text);
    const ids = ctx.c4.board(ctx.productId).map.map((m) => m.id);
    for (const id of ids) ctx.c4.place(ctx.productId, id, "high", "little");
    ctx.c4.tick(ctx.productId, ids[0]!, true);
    ctx.c4.tick(ctx.productId, ids[1]!, true);
    expect(() => ctx.c4.tick(ctx.productId, ids[2]!, true)).toThrow(/At most 2 per option/);
    ctx.c4.place(ctx.productId, ids[2]!, "low", "some");
    expect(() => ctx.c4.tick(ctx.productId, ids[2]!, true)).toThrow();
  });

  it("AC-04: what happened and Met? are the trio's; the criterion is kept once a result is written", async () => {
    const ctx = await setup();
    ctx.c4.addAssumption(ctx.productId, ctx.a.id, "desirability", "Will drivers read a sign?");
    const id = ctx.c4.board(ctx.productId).map[0]!.id;
    ctx.c4.place(ctx.productId, id, "high", "little");
    let b = await ctx.c4.prepare(ctx.productId);
    const t = b.experiments[0]!.test!;
    b = ctx.c4.setExperiment(ctx.productId, t.id, "Ask 10 drivers at the gate", { text: "At least 7 of 10 say yes", n: 7, m: 10 });
    expect(b.experiments[0]!.test).toMatchObject({ plan: "Ask 10 drivers at the gate", suggested: false });
    b = ctx.c4.setOutcome(ctx.productId, t.id, "8 of 10 read it", "yes");
    expect(b.experiments[0]!.test).toMatchObject({ outcome: "8 of 10 read it", met: "yes" });
    expect(b.map[0]!.met).toBe("yes");
    b = ctx.c4.setExperiment(ctx.productId, t.id, "Ask 10 drivers at the gate", { text: "At least 5 of 10 say yes", n: 5, m: 10 });
    expect(b.experiments[0]!.test!.originalCriterion?.text).toBe("At least 7 of 10 say yes");
  });

  it("AC-05: going forward needs a reason and makes that solution the MVP", async () => {
    const ctx = await setup();
    await expect(ctx.c4.goForward(ctx.productId, ctx.b.id, " ")).rejects.toThrow(/why/);
    const b = await ctx.c4.goForward(ctx.productId, ctx.b.id, "It met its criterion");
    expect(b.mvpSolutionId).toBe(ctx.b.id);
  });

  it("checkCriticalPick: one row per option, one or two of its own candidates, a reason, no unsaid number", () => {
    const input: CriticalPickInput = { opportunity: "Finding a spot", solutions: [{ text: "Signs", assumptions: [{ text: "Read?", category: "usability" }, { text: "Count?", category: "feasibility" }] }, { text: "App", assumptions: [] }] };
    expect(checkCriticalPick({ solutions: [{ assumptions: [1, 2], why: "Both sink it" }, { assumptions: [], why: "" }] }, input).solutions[0]!.assumptions).toEqual([1, 2]);
    const bad = (v: unknown) => expect(() => checkCriticalPick(v, input)).toThrow(ProviderError);
    bad({ solutions: [{ assumptions: [1], why: "x" }] });
    bad({ solutions: [{ assumptions: [], why: "x" }, { assumptions: [], why: "" }] });
    bad({ solutions: [{ assumptions: [3], why: "x" }, { assumptions: [], why: "" }] });
    bad({ solutions: [{ assumptions: [1], why: "" }, { assumptions: [], why: "" }] });
    bad({ solutions: [{ assumptions: [1], why: "9 of 10 drivers" }, { assumptions: [], why: "" }] });
  });
});
