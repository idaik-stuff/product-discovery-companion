import { describe, expect, it } from "vitest";
import type { ExploreInput, ExplorerIdea } from "../src/shared/types.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { type Critique, type CritiqueInput, checkCritique } from "../src/server/providers/ideation.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { legacyCard, makeEngine } from "./helpers.ts";

/** CHG-042b: the critic of the lever wall. Test names carry the spec's AC ids. */

/** The simulated Guide; its critic can be told to flag an idea by its words, mark dependencies, or fail. */
class Critic extends SimulatedProvider {
  override readonly id = "critic" as "simulated";
  critiques: CritiqueInput[] = [];
  explores: ExploreInput[] = [];
  flagOnce: string | null = null;
  depends: [string, string] | null = null;
  fail = false;
  override async exploreSolutions(input: ExploreInput, options: ProviderCallOptions): Promise<ExplorerIdea[]> {
    this.explores.push(input);
    return super.exploreSolutions(input, options);
  }
  override async critiqueIdeas(input: CritiqueInput, options: ProviderCallOptions): Promise<Critique> {
    this.critiques.push(input);
    if (this.fail) throw new ProviderError("unavailable", "down");
    const c = await super.critiqueIdeas(input, options);
    const flagged = this.flagOnce;
    if (flagged) {
      const n = input.ideas.findIndex((i) => i.text.startsWith(flagged));
      if (n >= 0) {
        c.ideas[n]!.flags.push({ kind: "doesnt-answer", of: null });
        this.flagOnce = null;
      }
    }
    if (this.depends) {
      const a = input.ideas.findIndex((i) => i.text === this.depends![0]);
      const b = input.ideas.findIndex((i) => i.text === this.depends![1]);
      if (a >= 0 && b >= 0) c.ideas[a]!.dependsOn = [b + 1];
    }
    return c;
  }
}

async function setup(prepare = true) {
  const critic = new Critic();
  const ctx = makeEngine([critic]);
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
  legacyCard(ctx.store, owner, 8, "Any solution in mind?", "Signs to free spaces on each level"); // a stakeholder idea
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ctx.settings.update({ provider: critic.id });
  if (prepare) await ideation.prepare(productId);
  return { ...ctx, critic, ideation, productId };
}

describe("the critic (CHG-042b)", () => {
  it("AC-01: an idea that is a feature of another is flagged, and can still be ticked; the critic sees the wall, not the users' names", async () => {
    const ctx = await setup();
    ctx.ideation.addIdea(ctx.productId, { text: "Signs to free spaces on each level, with arrows", type: null, author: "PM", lever: "decision" });
    let b = await ctx.ideation.prepare(ctx.productId);
    const own = b.ideas.find((i) => i.text.endsWith("with arrows"))!;
    const seed = b.ideas.find((i) => i.origin === "stakeholder")!;
    expect(own.critic!.flags).toEqual([{ kind: "feature-of", of: seed.id }]);
    ctx.ideation.choose(b.pick!.ideaIds[0]!, false);
    b = ctx.ideation.choose(own.id, true);
    expect(b.ideas.find((i) => i.id === own.id)!.chosen).toBe(true);
    expect(Object.keys(ctx.critic.critiques.at(-1)!).sort()).toEqual(["ideas", "opportunity", "quotes"]);
  });

  it("AC-02: an Explorer idea the critic flags is drafted again once, then not shown", async () => {
    const ctx = await setup(false);
    ctx.critic.flagOnce = "Borrow how another industry";
    const b = await ctx.ideation.prepare(ctx.productId);
    expect(ctx.critic.explores).toHaveLength(2);
    const explorer = b.ideas.filter((i) => i.origin === "explorer");
    // Round 1 kept two; round 2's repeats of those were "the same as" and dropped; its new draft of the flagged one passed.
    expect(explorer).toHaveLength(3);
    expect(explorer.some((i) => i.text.startsWith("Borrow how another industry"))).toBe(true);
    expect(explorer.every((i) => i.critic && i.critic.flags.length === 0)).toBe(true);
  });

  it("AC-03: an idea said in an interview gets its lever and quote proposed; the trio can change them", async () => {
    const ctx = await setup();
    let b = ctx.ideation.board(ctx.productId);
    const seed = b.ideas.find((i) => i.origin === "stakeholder")!;
    expect(seed).toMatchObject({ lever: "decision", answer: b.evidence[0], chosen: false });
    b = ctx.ideation.placeIdea(seed.id, { lever: "before" });
    expect(b.ideas.find((i) => i.id === seed.id)!.lever).toBe("before");
  });

  it("AC-04: the options have Differs, and the independence line names two that depend on each other", async () => {
    const ctx = await setup();
    let b = ctx.ideation.board(ctx.productId);
    expect(b.options.every((o) => o.differs)).toBe(true);
    expect(b.independence).toEqual({ ok: true });
    const [x, y] = b.options;
    ctx.critic.depends = [x!.text, y!.text];
    b = await ctx.ideation.recritique(ctx.productId);
    expect(b.independence).toEqual({ ok: false, pair: [x!.text, y!.text] });
  });

  it("AC-05: a failed critic leaves the wall without flags, with its error; Retry checks again", async () => {
    const ctx = await setup(false);
    ctx.critic.fail = true;
    let b = await ctx.ideation.prepare(ctx.productId);
    expect(b.criticError).toBe("down");
    expect(b.ideas.every((i) => i.critic === null)).toBe(true);
    expect(b.independence).toBeNull();
    ctx.critic.fail = false;
    b = await ctx.ideation.recritique(ctx.productId);
    expect(b.criticError).toBeNull();
    expect(b.ideas.every((i) => i.critic !== null)).toBe(true);
  });

  it("the check: one row per idea, known flags naming another idea, a differs line, real dependencies and quotes", () => {
    const input: CritiqueInput = { opportunity: "Can't find a space", quotes: ["drove round"], ideas: [{ text: "A", lever: "decision" }, { text: "B", lever: null }] };
    const row = (extra = {}) => ({ flags: [], differs: "It acts elsewhere.", dependsOn: [], lever: null, answers: null, ...extra });
    expect(checkCritique({ ideas: [row({ flags: [{ kind: "feature-of", of: 2 }] }), row({ lever: "before", answers: 1 })] }, input).ideas[1]).toMatchObject({ lever: "before", answers: 1 });
    expect(() => checkCritique({ ideas: [row()] }, input)).toThrow(/one row per idea/);
    expect(() => checkCritique({ ideas: [row({ flags: [{ kind: "rude", of: null }] }), row()] }, input)).toThrow(/unknown kind/);
    expect(() => checkCritique({ ideas: [row({ flags: [{ kind: "same-as", of: 1 }] }), row()] }, input)).toThrow(/does not exist/);
    expect(() => checkCritique({ ideas: [row({ differs: "" }), row()] }, input)).toThrow(/differs/);
    expect(() => checkCritique({ ideas: [row({ dependsOn: [5] }), row()] }, input)).toThrow(/depends/);
    expect(() => checkCritique({ ideas: [row({ differs: "It saves 9 minutes." }), row()] }, input)).toThrow(/never said/);
    // Owner's test 2026-11-17: the ideas and quotes are numbered in the prompt, so naming one by its number was said.
    expect(checkCritique({ ideas: [row({ differs: "Unlike idea 2, it acts in the moment." }), row({ differs: "It answers quote 1, before the trip." })] }, input).ideas[0]!.differs).toContain("idea 2");
  });
});
