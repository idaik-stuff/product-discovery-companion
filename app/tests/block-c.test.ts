import { buildMvpPrompt } from "../src/server/providers/prompt.ts";
import { describe, expect, it } from "vitest";
import type { DraftMvpInput, MvpDraft } from "../src/shared/types.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine, closingLine } from "../src/server/engine/ideation-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { checkMvpDraft } from "../src/server/providers/ideation.ts";
import { ProviderError, type ProviderCallOptions } from "../src/server/providers/types.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";
import { withoutBoard } from "./helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

/** CHG-030: Block C, the trio's solutions on the tree. Test names carry the spec's AC ids. */

const TRIGGER = "A smart fridge for families";
const SIM = { model: "default", simulatedMode: "normal" as const };

/** Drafts the skill's steps and solutions like the simulated provider; MVP answers come from a queue. */
class BlockCProvider extends RecordingProvider {
  readonly sim = new SimulatedProvider();
  readonly mvps: (MvpDraft | ProviderError)[] = [];
  override async guideStep(input: Parameters<RecordingProvider["guideStep"]>[0]) {
    return this.sim.guideStep(input, SIM);
  }
  override async draftMvp(input: DraftMvpInput, options: ProviderCallOptions): Promise<MvpDraft> {
    const next = this.mvps.shift();
    if (next instanceof ProviderError) {
      this.mvpCalls.push(input);
      throw next;
    }
    if (next) {
      this.mvpCalls.push(input);
      return next;
    }
    return super.draftMvp(input, options);
  }
}

/**
 * A product after Blocks A and B: one owner (goal, player, target segment) and two users of that
 * segment whose interviews (persona, stages, pains, Prioritize) are merged.
 */
async function product() {
  const rec = new BlockCProvider("blockc");
  const ctx = makeEngine([rec]);
  ctx.settings.update({ provider: rec.id });
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const productId = ctx.store.createProduct("Fridge").id;
  const react = (id: string, index: number, answer = "Yes") => {
    ctx.engine.toggleTick(id, index);
    return ctx.engine.addAnswer(id, answer);
  };
  /** Accepts every card; a card whose text and kind match a node already in the tree goes on that node (same). */
  const mergeAll = async (id: string) => {
    merge.close(id);
    const review = await merge.startReview(id);
    for (const i of review.items) {
      const node = review.tree.nodes.find((n) => n.kind === i.nodeKind && n.text === (i.card.kind === "proposal" ? i.card.asked : i.card.answer));
      if (node) merge.decide(id, i.cardId, "moved", { proposal: "same", targetNodeId: node.id, parentNodeId: null, parentCardId: null });
      else merge.decide(id, i.cardId, "accepted");
    }
    return merge.finish(id);
  };
  const toMerge: string[] = [];
  const owner = ctx.engine.createSession(productId, "Owner", TRIGGER, "A").session.id;
  while (ctx.engine.view(owner).currentStep < 2) ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "Agreed", "It must not share what is in the fridge with anyone else"); // a guardrail
  while (ctx.engine.view(owner).currentStep < 5) ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "Help families waste less food", "What should people do?");
  ctx.engine.next(owner);
  await ctx.engine.ensureSuggestions(owner);
  react(owner, 0);
  ctx.engine.next(owner);
  await ctx.engine.ensureSuggestions(owner);
  react(owner, 0, "Them first");
  for (const person of ["Ana", "Ben"]) {
    const id = person === "Ana" ? owner : ctx.engine.nextInterview(owner, person, TRIGGER).session.id;
    if (person === "Ana") {
      ctx.engine.next(id);
      ctx.engine.setUserPerson(id, "Ana"); // CHG-034
    }
    await ctx.engine.ensureSuggestions(id);
    react(id, 1, `${person}: that's me`);
    ctx.engine.next(id);
    await ctx.engine.ensureSuggestions(id);
    react(id, 1);
    react(id, 2);
    ctx.engine.next(id);
    await ctx.engine.ensureSuggestions(id);
    react(id, 1, `${person}: every week`);
    react(id, 2, `${person}: sometimes`);
    ctx.engine.next(id);
    const v = await ctx.engine.ensureSuggestions(id);
    const options = v.steps[18]!.suggestions!;
    react(id, options[0]!.index, `${person}: about weekly`);
    react(id, options.at(-2)!.index, `${person}: yes, that one first`); // the top pain, A, covering B
    toMerge.push(id);
  }
  for (const id of toMerge) await mergeAll(id);
  return { ...ctx, rec, merge, priorities, ideation, assumptions, productId };
}
type Ctx = Awaited<ReturnType<typeof product>>;

/** Chooses the top pain as the target and three ideas of different types. */
function withOptions(ctx: Ctx) {
  const wall = ctx.ideation.wall(ctx.productId);
  const pain = wall.stages.flatMap((s) => s.pains).find((p) => p.topFor > 0)!;
  ctx.priorities.choose(ctx.productId, pain.nodeId, "Both users put it first");
  for (const [text, type] of [["A camera inside the fridge", "physical"], ["A shared shopping list", "digital"], ["A weekly fridge check routine", "process"]] as const) ctx.ideation.addIdea(ctx.productId, { text, type });
  let board = ctx.ideation.board(ctx.productId);
  for (const i of board.ideas.filter((x) => x.origin === "team")) board = ctx.ideation.choose(i.id, true);
  return { pain, board };
}

describe("C1, the wall (CHG-030)", () => {
  it("AC-01: the outcome, the segment, the stages, and each pain with its users, top-pain count, frequency, severity and quotes", async () => {
    const ctx = await product();
    const wall = ctx.ideation.wall(ctx.productId);
    expect(wall.outcomes).toEqual(["Help families waste less food"]);
    expect(wall.segments.map((s) => s.text)).toEqual(["Frequent, high-stakes users."]);
    expect(wall.stages.length).toBeGreaterThanOrEqual(1);
    const pains = wall.stages.flatMap((s) => s.pains);
    const top = pains.find((p) => p.topFor > 0)!;
    expect(top.users).toBe(2);
    expect(top.topFor).toBe(2);
    expect(top.ratings.map((r) => r.person).sort()).toEqual(["Ana", "Ben"]); // CHG-034: the first interview runs in the owner's session, with Ana named
    expect(top.ratings[0]).toMatchObject({ frequency: "Weekly", severity: "Medium" });
    expect(top.quotes.some((q) => q.includes("every week"))).toBe(true);
    // The pain the top pain covers sits on its post-it, not again in a stage.
    expect(top.children).toHaveLength(1);
    expect(pains.some((p) => p.nodeId === top.children[0]!.nodeId)).toBe(false);
  });

  it("AC-03: with no merged interview there are no pain points", () => {
    const ctx = makeEngine();
    const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
    const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, new PrioritizationEngine(ctx.store, merge));
    const productId = ctx.store.createProduct("Empty").id;
    expect(ideation.wall(productId).stages.flatMap((s) => s.pains)).toEqual([]);
    expect(ideation.blockC(productId)).toEqual({ hasPains: false, target: false, compared: false, mvp: false });
  });

  it("the wall's numbers show in Prioritization's Customer hints", async () => {
    const ctx = await product();
    const top = ctx.ideation.wall(ctx.productId).stages.flatMap((s) => s.pains).find((p) => p.topFor > 0)!;
    const tree = ctx.merge.tree(ctx.productId);
    const parent = tree.nodes.find((n) => n.id === top.nodeId)!.parentId;
    const row = ctx.priorities.level(ctx.productId, parent).rows.find((r) => r.nodeId === top.nodeId)!;
    expect(row.hints.customer[0]).toBe("Top pain for 2 users");
    expect(row.hints.customer.some((h) => h.startsWith("Ben: Weekly"))).toBe(true);
  });
});

describe("C3, options compared (CHG-030)", () => {
  it("AC-04, AC-05: each option's draft has user impact and effort, suggested; the comparison shows the three; the PM's rating replaces it", async () => {
    const ctx = await product();
    withOptions(ctx);
    expect(ctx.ideation.blockC(ctx.productId)).toMatchObject({ hasPains: true, target: true, compared: false, mvp: false });
    const rows = ctx.ideation.board(ctx.productId).comparison;
    expect(rows).toHaveLength(3);
    for (const r of rows) await ctx.ideation.solution(r.solutionId);
    const compared = ctx.ideation.board(ctx.productId).comparison;
    expect(compared.every((r) => r.impact?.suggested && r.effort?.suggested)).toBe(true);
    expect(compared[0]!.impact).toMatchObject({ level: "High", why: "blockc impact" });
    expect(ctx.ideation.blockC(ctx.productId).compared).toBe(true);
    const rated = ctx.ideation.rate(compared[0]!.solutionId, "effort", "High", "Needs hardware");
    expect(rated.effort).toEqual({ level: "High", why: "Needs hardware", suggested: false });
    // Draft again keeps what the PM set.
    const again = await ctx.ideation.draftAgain(compared[0]!.solutionId);
    expect(again.effort).toEqual({ level: "High", why: "Needs hardware", suggested: false });
    expect(again.impact?.suggested).toBe(true);
  });
});

describe("C4, the MVP (CHG-030)", () => {
  it("AC-06, AC-07: choosing the MVP drafts its features, exclusions and risks (suggested) from its own input only; the closing line is built in code", async () => {
    const ctx = await product();
    const { pain, board } = withOptions(ctx);
    const mvpIdea = board.ideas.find((i) => i.text === "A shared shopping list")!;
    await ctx.ideation.solution(mvpIdea.solutionId!);
    await expect(ctx.ideation.chooseMvp(ctx.productId, mvpIdea.solutionId!, " ")).rejects.toThrow(/why/);
    const after = await ctx.ideation.chooseMvp(ctx.productId, mvpIdea.solutionId!, "Cheapest way to test visibility");
    const mvp = after.mvp!;
    expect(mvp).toMatchObject({ solutionText: "A shared shopping list", reason: "Cheapest way to test visibility", segment: "Frequent, high-stakes users." });
    expect(mvp.items.map((i) => [i.kind, i.suggested])).toEqual([
      ["feature", true],
      ["exclusion", true],
      ["risk", true],
      ["risk", true],
    ]);
    expect(mvp.closingLine).toBe(closingLine("Frequent, high-stakes users.", pain.text, "A shared shopping list"));
    expect(mvp.closingLine).toMatch(/^To summarize: I'd focus on frequent, high-stakes users, specifically around the pain of .+, and build a shared shopping list as the first bet\.$/);
    const input = ctx.rec.mvpCalls.at(-1)!;
    expect(input.solution.text).toBe("A shared shopping list");
    expect(input.opportunity).toBe(pain.text);
    expect(input.goals).toEqual(["Help families waste less food"]);
    expect(input.guardrails).toEqual(["It must not share what is in the fridge with anyone else"]);
    const serialized = JSON.stringify(input);
    for (const other of ["A camera inside the fridge", "A weekly fridge check routine"]) expect(serialized).not.toContain(other);
    expect(ctx.ideation.blockC(ctx.productId).mvp).toBe(true);
  });

  it("AC-08: another MVP supersedes the first, which stays in the log; no option is deleted", async () => {
    const ctx = await product();
    const { board } = withOptions(ctx);
    const [a, b] = board.ideas.filter((i) => i.chosen);
    await ctx.ideation.chooseMvp(ctx.productId, a!.solutionId!, "First try");
    const after = await ctx.ideation.chooseMvp(ctx.productId, b!.solutionId!, "Easier to test");
    expect(after.mvp!.solutionText).toBe(b!.text);
    expect(after.mvpHistory).toEqual([expect.objectContaining({ solutionText: a!.text, reason: "First try" })]);
    expect(after.ideas.filter((i) => i.chosen)).toHaveLength(3);
    await expect(ctx.ideation.chooseMvp(ctx.productId, "not-a-solution", "x")).rejects.toThrow(/options chosen/);
  });

  it("AC-09: a risk becomes the team's assumption of the MVP, unplaced; the MVP is listed first in Assumptions", async () => {
    const ctx = await product();
    const { board } = withOptions(ctx);
    const last = board.ideas.filter((i) => i.chosen).at(-1)!;
    const mvp = (await ctx.ideation.chooseMvp(ctx.productId, last.solutionId!, "Quickest")).mvp!;
    const risk = mvp.items.find((i) => i.kind === "risk")!;
    const after = ctx.ideation.riskToAssumption(risk.id, "feasibility");
    expect(after.mvp!.items.find((i) => i.id === risk.id)!.assumptionId).toEqual(expect.any(String));
    expect(() => ctx.ideation.riskToAssumption(risk.id)).toThrow(/already/);
    expect(() => ctx.ideation.riskToAssumption(mvp.items.find((i) => i.kind === "feature")!.id)).toThrow(/Only a risk/);
    const boardA = ctx.assumptions.board(ctx.productId, null);
    expect(boardA.solutions[0]!.id).toBe(last.solutionId);
    const added = boardA.assumptions.find((x) => x.text === risk.text)!;
    expect(added).toMatchObject({ category: "feasibility", origin: "team" });
  });

  it("AC-10: an invalid MVP draft twice shows Retry; the PM can still write the items by hand", async () => {
    const ctx = await product();
    const { board } = withOptions(ctx);
    ctx.rec.mvps.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "bad again"));
    const after = await ctx.ideation.chooseMvp(ctx.productId, board.ideas.find((i) => i.chosen)!.solutionId!, "Try it");
    expect(after.mvp!.draftError).toBe("bad again");
    expect(after.mvp!.items).toEqual([]);
    const withItem = ctx.ideation.addMvpItem(after.mvp!.id, { kind: "risk", text: "Nobody opens it", mitigation: "Test with five families" });
    expect(withItem.mvp!.items).toEqual([expect.objectContaining({ kind: "risk", text: "Nobody opens it", mitigation: "Test with five families", suggested: false })]);
    // Draft again keeps the PM's own items after the new suggestions.
    const redrafted = await ctx.ideation.draftMvpAgain(after.mvp!.id);
    expect(redrafted.mvp!.draftError).toBeNull();
    expect(redrafted.mvp!.items.at(-1)).toMatchObject({ text: "Nobody opens it", suggested: false });
  });

  it("an edited item is no longer suggested; the closing line follows the segment until the PM edits it", async () => {
    const ctx = await product();
    const { board } = withOptions(ctx);
    const mvp = (await ctx.ideation.chooseMvp(ctx.productId, board.ideas.find((i) => i.chosen)!.solutionId!, "Try it")).mvp!;
    const feature = mvp.items.find((i) => i.kind === "feature")!;
    expect(ctx.ideation.editMvpItem(feature.id, "One shared list").mvp!.items.find((i) => i.id === feature.id)).toMatchObject({ text: "One shared list", suggested: false });
    const changed = ctx.ideation.setMvpSegment(mvp.id, "Busy families").mvp!;
    expect(changed.closingLine).toContain("I'd focus on busy families,");
    const edited = ctx.ideation.editClosingLine(mvp.id, "My own line.").mvp!;
    expect(edited).toMatchObject({ closingLine: "My own line.", closingEdited: true });
    expect(ctx.ideation.setMvpSegment(mvp.id, "Frequent, high-stakes users.").mvp!.closingLine).toBe("My own line.");
    expect(ctx.ideation.editClosingLine(mvp.id, "").mvp!.closingEdited).toBe(false);
  });
});

describe("the MVP prompt (CHG-046)", () => {
  it("reads an input without experiments (made before CHG-046) as none yet", () => {
    const old = { solution: { text: "A shared list", type: null }, steps: [], opportunity: "Food goes bad", quotes: [], goals: [], guardrails: [] } as unknown as DraftMvpInput;
    expect(buildMvpPrompt(old)).toContain("Its experiments:\n(none yet)");
  });
});

describe("checks (CHG-030)", () => {
  const input: DraftMvpInput = { solution: { text: "A shared list", type: "digital" }, steps: ["Open it"], opportunity: "Food goes bad", quotes: [], goals: [], guardrails: [], experiments: [] };
  it("an MVP draft has one to three features, one or two exclusions, two or three risks each with a mitigation, and no unsaid number", () => {
    const ok = { coreFeatures: ["a"], exclusions: ["b"], risks: [{ risk: "ra", mitigation: "ma" }, { risk: "rb", mitigation: "mb" }] };
    expect(checkMvpDraft(ok, input)).toEqual(ok);
    expect(checkMvpDraft({ ...ok, exclusions: ["Not in v1: recipes"] }, input).exclusions).toEqual(["Not in v1: recipes"]);
    for (const bad of [
      { ...ok, coreFeatures: [] },
      { ...ok, coreFeatures: ["a", "b", "c", "d"] },
      { ...ok, exclusions: ["a", "b", "c"] },
      { ...ok, risks: [{ risk: "ra", mitigation: "ma" }] },
      { ...ok, risks: [{ risk: "ra", mitigation: "" }, { risk: "rb", mitigation: "mb" }] },
      { ...ok, coreFeatures: ["Saves 30 minutes"] },
    ]) {
      expect(() => checkMvpDraft(bad, input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
  });

  it("the closing line has no segment placeholder when none is known", () => {
    expect(closingLine(null, "Food goes bad.", "A shared list")).toBe("To summarize: I'd focus on the users we heard from, specifically around the pain of food goes bad, and build a shared list as the first bet.");
  });
});
