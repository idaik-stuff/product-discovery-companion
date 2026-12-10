import { describe, expect, it } from "vitest";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { C4Engine } from "../src/server/engine/c4-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { TestingEngine } from "../src/server/engine/testing-engine.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import type { SuggestAssumptionsInput, SuggestAssumptionsResult } from "../src/shared/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-053: C4's table with the model's suggestions. Test names carry the spec's AC ids. */

class Guide extends SimulatedProvider {
  override readonly id = "guide" as "simulated";
  calls = 0;
  fail = false;
  override async suggestAssumptions(input: SuggestAssumptionsInput, options: ProviderCallOptions): Promise<SuggestAssumptionsResult> {
    this.calls++;
    if (this.fail) throw new ProviderError("unavailable", "down");
    return super.suggestAssumptions(input, options);
  }
}

async function setup() {
  const provider = new Guide();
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
  // Story maps, so the Guide has steps to walk (one suggestion per step, by kind).
  for (const t of ["They drive in", "They read the sign", "They park"]) ideation.addStep(a!.id, t);
  return { ...ctx, provider, c4, productId, a: a!, b: b! };
}

describe("C4's table with the model's suggestions (CHG-053)", () => {
  it("AC-01, AC-04: the Guide runs once per solution with a story map; each cell shows one suggestion, which is not an assumption", async () => {
    const ctx = await setup();
    let b = await ctx.c4.suggestAll(ctx.productId);
    expect(ctx.provider.calls).toBe(1); // b has no story map: left out, no call
    expect(b.help[ctx.a.id]).toMatchObject({ asked: true, error: null, premortem: false });
    expect(b.help[ctx.b.id]).toMatchObject({ asked: false, error: null });
    expect(b.suggestions[ctx.a.id]!.desirability).toEqual({ text: "People will do this step: They drive in", origin: "guide" });
    expect(b.suggestions[ctx.a.id]!.usability!.text).toBe("People will do this step: They read the sign");
    expect(b.map).toHaveLength(0);
    // Asked once: opening again makes no call.
    b = await ctx.c4.suggestAll(ctx.productId);
    expect(ctx.provider.calls).toBe(1);
  });

  it("AC-03: + add makes it the solution's assumption of that kind; the cell then shows the next one", async () => {
    const ctx = await setup();
    await ctx.c4.suggestAll(ctx.productId);
    const before = ctx.c4.board(ctx.productId).suggestions[ctx.a.id]!;
    const b = ctx.c4.addSuggestion(ctx.productId, ctx.a.id, "desirability");
    expect(b.table.find((r) => r.category === "desirability")!.cells[ctx.a.id]!.map((x) => x.text)).toEqual([before.desirability!.text]);
    expect(b.map).toHaveLength(1);
    expect(b.suggestions[ctx.a.id]!.desirability?.text).not.toBe(before.desirability!.text);
    expect(() => ctx.c4.addSuggestion(ctx.productId, ctx.a.id, "ethics")).toThrow(); // none for ethics yet
  });

  it("AC-02: the Explorer's riskiest is offered until added", async () => {
    const ctx = await setup();
    const idea = ctx.store.ideation.listIdeasOfProduct(ctx.productId).find((i) => i.solutionId === ctx.a.id)!;
    ctx.store.db.prepare("UPDATE ideas SET riskiest = ? WHERE id = ?").run("Will drivers read a sign while driving?", idea.id); // as the Explorer writes it
    expect(ctx.c4.board(ctx.productId).solutions.find((s) => s.id === ctx.a.id)!.riskiest).toBe("Will drivers read a sign while driving?");
    ctx.c4.addAssumption(ctx.productId, ctx.a.id, "usability", "Will drivers read a sign while driving?");
    expect(ctx.c4.board(ctx.productId).solutions.find((s) => s.id === ctx.a.id)!.riskiest).toBeNull();
  });

  it("AC-05: What could make it fail? adds the trio's reason, then the model's reasons appear as suggestions", async () => {
    const ctx = await setup();
    await ctx.c4.suggestAll(ctx.productId); // the Guide's suggestions are there too; the model's reasons come first
    const b = await ctx.c4.preMortem(ctx.productId, ctx.a.id, "Nobody looked up at the signs", "usability");
    expect(b.table.find((r) => r.category === "usability")!.cells[ctx.a.id]!.map((x) => x.text)).toEqual(["Nobody looked up at the signs"]);
    expect(b.help[ctx.a.id]!.premortem).toBe(true);
    expect(b.suggestions[ctx.a.id]!.viability).toEqual({ text: "It cost more to run than it brought in.", origin: "devil" });
    expect(b.map).toHaveLength(1); // the model's reasons are not assumptions yet
  });

  it("AC-06: when the Guide fails, the cells have no suggestion and Retry asks again", async () => {
    const ctx = await setup();
    ctx.provider.fail = true;
    let b = await ctx.c4.suggestAll(ctx.productId);
    expect(b.help[ctx.a.id]!.error).toBe("down");
    expect(Object.keys(b.suggestions[ctx.a.id]!)).toEqual([]);
    b = await ctx.c4.suggestAll(ctx.productId); // a failure is not asked again by itself
    expect(ctx.provider.calls).toBe(1);
    ctx.provider.fail = false;
    b = await ctx.c4.suggestAll(ctx.productId, ctx.a.id); // Retry for that solution
    expect(b.help[ctx.a.id]!.error).toBeNull();
    expect(b.suggestions[ctx.a.id]!.desirability).toBeTruthy();
    // Writing by hand still works.
    expect(ctx.c4.addAssumption(ctx.productId, ctx.a.id, "ethics", "Is it fair to drivers who cannot read fast?").map).toHaveLength(1);
  });
});
