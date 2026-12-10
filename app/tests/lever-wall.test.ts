import { describe, expect, it } from "vitest";
import type { ExploreInput, ExplorerIdea } from "../src/shared/types.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { type HmwInput, type IdeasPick, type PickIdeasInput, checkHmw, checkIdeasPick } from "../src/server/providers/ideation.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { legacyCard, makeEngine } from "./helpers.ts";

/** CHG-042a: C3 Options, the lever wall. Test names carry the spec's AC ids. */

class Wall extends SimulatedProvider {
  override readonly id = "wall" as "simulated";
  exploreInputs: ExploreInput[] = [];
  hmwInputs: HmwInput[] = [];
  pickInputs: PickIdeasInput[] = [];
  failPick = false;
  override async exploreSolutions(input: ExploreInput, options: ProviderCallOptions): Promise<ExplorerIdea[]> {
    this.exploreInputs.push(input);
    return super.exploreSolutions(input, options);
  }
  override async howMightWe(input: HmwInput, options: ProviderCallOptions): Promise<string> {
    this.hmwInputs.push(input);
    return super.howMightWe(input, options);
  }
  override async pickIdeas(input: PickIdeasInput, options: ProviderCallOptions): Promise<IdeasPick> {
    this.pickInputs.push(input);
    if (this.failPick) throw new ProviderError("unavailable", "down");
    return super.pickIdeas(input, options);
  }
}

async function setup() {
  const wall = new Wall();
  const ctx = makeEngine([wall]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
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
  legacyCard(ctx.store, owner, 8, "Any solution in mind?", "Signs to free spaces on each level"); // a stakeholder idea
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ctx.settings.update({ provider: wall.id });
  return { ...ctx, wall, ideation, productId };
}

describe("the lever wall (CHG-042a)", () => {
  it("AC-01, AC-02, AC-05: prepare writes the model's line, runs the Explorer once with levers and quotes, and ticks the model's three", async () => {
    const ctx = await setup();
    const b = await ctx.ideation.prepare(ctx.productId);
    expect(b.hmw).toMatchObject({ by: "model" });
    expect(b.hmw!.text).toMatch(/^How might we/);
    expect(b.explored).toBe(true);
    const explorer = b.ideas.filter((i) => i.origin === "explorer");
    expect(explorer.map((i) => i.lever)).toEqual(["information", "decision", "before"]);
    expect(explorer.every((i) => i.answer?.text === b.evidence[0]!.text && i.mechanism && i.differs && i.riskiest)).toBe(true);
    expect(b.pick!.ideaIds).toEqual(explorer.map((i) => i.id));
    expect(b.ideas.filter((i) => i.chosen).map((i) => i.id).sort()).toEqual([...b.pick!.ideaIds].sort());
    // The interview's idea is never ticked; CHG-042b: the critic places it.
    expect(b.ideas.find((i) => i.origin === "stakeholder")).toMatchObject({ lever: "decision", chosen: false });
    // The table: the ticked options' drafts.
    expect(b.options).toHaveLength(3);
    expect(b.options.every((o) => o.howItSolves && o.steps.length >= 4)).toBe(true);
    // Isolation: the Explorer sees no idea; the line and the pick see what the spec says only.
    expect(Object.keys(ctx.wall.exploreInputs[0]!).sort()).toEqual(["goals", "guardrails", "opportunity", "quotes"]);
    expect(Object.keys(ctx.wall.hmwInputs[0]!).sort()).toEqual(["opportunity", "productGoal", "quotes"]);
    expect(Object.keys(ctx.wall.pickInputs[0]!).sort()).toEqual(["ideas", "opportunity", "productGoal", "quotes"]);
    // Made once: a second prepare calls nothing again.
    await ctx.ideation.prepare(ctx.productId);
    expect([ctx.wall.exploreInputs.length, ctx.wall.hmwInputs.length, ctx.wall.pickInputs.length]).toEqual([1, 1, 1]);
  });

  it("AC-03, AC-04: the trio adds an idea in a column with what it answers; an interview idea is placed; ticks are the trio's after the pick", async () => {
    const ctx = await setup();
    let b = await ctx.ideation.prepare(ctx.productId);
    b = ctx.ideation.addIdea(ctx.productId, { text: "A sign at the entrance", type: null, author: "PM", lever: "decision", answers: 1 });
    const own = b.ideas.find((i) => i.text === "A sign at the entrance")!;
    expect(own).toMatchObject({ origin: "team", author: "PM", lever: "decision", answer: b.evidence[0], chosen: false });
    const seed = b.ideas.find((i) => i.origin === "stakeholder")!;
    b = ctx.ideation.placeIdea(seed.id, { lever: "before" });
    expect(b.ideas.find((i) => i.id === seed.id)!.lever).toBe("before");
    expect(() => ctx.ideation.addIdea(ctx.productId, { text: "x", type: null, answers: 9 })).toThrow(/quotes/);
    // The trio's ticks stay; "Pick again" makes the model's three the ticked ones.
    ctx.ideation.choose(b.pick!.ideaIds[0]!, false);
    ctx.ideation.choose(own.id, true);
    b = await ctx.ideation.pickAgain(ctx.productId);
    expect(b.ideas.filter((i) => i.chosen).map((i) => i.id).sort()).toEqual([...b.pick!.ideaIds].sort());
    expect(ctx.wall.pickInputs.at(-1)!.ideas.map((i) => i.text)).toContain("A sign at the entrance");
  });

  it("AC-09: a failed pick ticks nothing and shows its error; Retry picks and ticks", async () => {
    const ctx = await setup();
    ctx.wall.failPick = true;
    let b = await ctx.ideation.prepare(ctx.productId);
    expect(b.pick).toBeNull();
    expect(b.pickError).toBe("down");
    expect(b.ideas.some((i) => i.chosen)).toBe(false);
    ctx.wall.failPick = false;
    b = await ctx.ideation.pickAgain(ctx.productId);
    expect(b.ideas.filter((i) => i.chosen)).toHaveLength(3);
  });

  it("AC-01: the team rewrites the line, which then shows as theirs", async () => {
    const ctx = await setup();
    await ctx.ideation.prepare(ctx.productId);
    expect(ctx.ideation.setHmw(ctx.productId, "How might we help drivers find a space at once?").hmw).toEqual({ text: "How might we help drivers find a space at once?", by: "team" });
  });

  it("the checks: the line starts with How might we and is a question; the pick names three different ideas", () => {
    const hmw: HmwInput = { opportunity: "Can't find a space", quotes: ["drove round"], productGoal: "Park fast" };
    expect(checkHmw("How might we help drivers park fast?", hmw)).toBe("How might we help drivers park fast?");
    expect(() => checkHmw("Help drivers park fast?", hmw)).toThrow(/How might we/);
    expect(() => checkHmw("How might we help drivers park fast", hmw)).toThrow(/question/);
    expect(() => checkHmw("How might we save 20 minutes?", hmw)).toThrow(/never said/);
    const pick: PickIdeasInput = { opportunity: "x", quotes: [], productGoal: null, ideas: ["a", "b", "c", "d"].map((text) => ({ text, lever: "decision" as const })) };
    expect(checkIdeasPick({ ideas: [1, 2, 3], why: "w", wrongIf: "y" }, pick).ideas).toEqual([1, 2, 3]);
    expect(() => checkIdeasPick({ ideas: [1, 1, 2], why: "w", wrongIf: "y" }, pick)).toThrow(/3 different/);
    expect(() => checkIdeasPick({ ideas: [1, 2, 9], why: "w", wrongIf: "y" }, pick)).toThrow(/3 different/);
    expect(checkIdeasPick({ ideas: [1], why: "w", wrongIf: "y" }, { ...pick, ideas: pick.ideas.slice(0, 1) }).ideas).toEqual([1]);
  });
});
