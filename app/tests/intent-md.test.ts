import { describe, expect, it } from "vitest";
import type { DraftIntentMdInput, IntentMdProse } from "../src/shared/intent.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { C4Engine } from "../src/server/engine/c4-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { IntentMdEngine } from "../src/server/engine/intent-md.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { TestingEngine } from "../src/server/engine/testing-engine.ts";
import { checkIntentMdProse } from "../src/server/providers/intent.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import type { DraftMvpInput, MvpDraft } from "../src/shared/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-046: C5, the intent.md. Test names carry the spec's AC ids. */

class Writer extends SimulatedProvider {
  override readonly id = "writer" as "simulated";
  inputs: DraftIntentMdInput[] = [];
  mvpInputs: DraftMvpInput[] = [];
  fail = false;
  override async draftIntentMd(input: DraftIntentMdInput, options: ProviderCallOptions): Promise<IntentMdProse> {
    this.inputs.push(input);
    if (this.fail) throw new ProviderError("unavailable", "down");
    return super.draftIntentMd(input, options);
  }
  override async draftMvp(input: DraftMvpInput, options: ProviderCallOptions): Promise<MvpDraft> {
    this.mvpInputs.push(input);
    return super.draftMvp(input, options);
  }
}

async function setup() {
  const provider = new Writer();
  const ctx = makeEngine([provider]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const c4 = new C4Engine(ctx.store, ctx.registry, ctx.settings, ideation, assumptions, mapping, testing);
  const intentMd = new IntentMdEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities, ideation, testing);
  const productId = ctx.store.createProduct("Mall Parking").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const owner = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "Make getting around town easy", "What is your mission?");
  ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "More visits to the mall", "Which business goal?");
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  for (const text of ["Signs to free spaces", "A map in the app"]) ideation.addIdea(productId, { text, type: "physical" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  ctx.settings.update({ provider: provider.id });
  const [a, b] = c4.board(productId).solutions;
  // One critical assumption per option, each with its experiment.
  for (const [s, text] of [[a!, "Will drivers read a sign?"], [b!, "Will they open the app?"]] as const) {
    c4.addAssumption(productId, s.id, "desirability", text);
    c4.place(productId, c4.board(productId).map.find((m) => m.text === text)!.id, "high", "little");
  }
  await c4.prepare(productId);
  return { ...ctx, provider, c4, intentMd, ideation, testing, productId, a: a!, b: b! };
}

describe("C5 intent.md (CHG-046)", () => {
  it("AC-09: with no solution going forward, there is no draft and the page says so", async () => {
    const ctx = await setup();
    expect(ctx.intentMd.page(ctx.productId)).toMatchObject({ blocked: "Choose the solution that goes forward in C4 first.", document: null });
    await expect(ctx.intentMd.prepare(ctx.productId)).rejects.toThrow(/C4/);
  });

  it("AC-10: C4's Go forward is one decision: the MVP and the solution going forward", async () => {
    const ctx = await setup();
    await ctx.c4.goForward(ctx.productId, ctx.a.id, "It met its criterion");
    expect(ctx.ideation.board(ctx.productId).mvp?.solutionId).toBe(ctx.a.id);
    expect(ctx.testing.page(ctx.productId, null).current).toMatchObject({ solutionId: ctx.a.id, reason: "It met its criterion" });
  });

  it("AC-01, AC-02, AC-03, AC-04: the draft has every section, Block A's words, the experiments' results, and no mark of who wrote it", async () => {
    const ctx = await setup();
    const exp = ctx.c4.board(ctx.productId).experiments.find((e) => e.solutionIds.includes(ctx.a.id))!;
    ctx.c4.setOutcome(ctx.productId, exp.test!.id, "Most drivers looked up at the sign", "yes");
    await ctx.c4.goForward(ctx.productId, ctx.a.id, "It met its criterion");
    const page = await ctx.intentMd.prepare(ctx.productId);
    const md = page.document!.text;
    for (const h of ["# Intent: Signs to free spaces", "## 0. Context", "## 1. Value proposition and goal", "## 4. Success metrics", "## 6. Timebox and resources", "## Decision trail"]) expect(md).toContain(h);
    expect(md).toContain("**Mission:** Make getting around town easy");
    expect(md).toContain("**Business goal:** More visits to the mall");
    expect(md).toContain("**How we got here.**");
    expect(md).toContain("Met: Most drivers looked up at the sign");
    expect(md).toContain("Kept, not now: A map in the app");
    expect(md).not.toMatch(/suggested|written by|⚠/i);
    expect(page.document!.filename).toBe("intent-mall-parking.md");
    expect(page.warning).toBeNull();
    // Isolation: the paragraphs see Block A, the target, the solution and its own experiments only.
    const input = ctx.provider.inputs.at(-1)!;
    expect(Object.keys(input).sort()).toEqual(["context", "experiments", "opportunity", "quotes", "solution", "steps"]);
    expect(input.experiments.map((e) => e.assumption)).toEqual(["Will drivers read a sign?"]);
    // The owner's exception to CHG-013b: the MVP draft sees its own experiment's result, no other.
    expect(ctx.provider.mvpInputs.at(-1)!.experiments).toEqual([expect.objectContaining({ assumption: "Will drivers read a sign?", outcome: "Most drivers looked up at the sign", met: "yes" })]);
  });

  it("AC-04: experiments not run show the on-screen warning; the document is still drafted", async () => {
    const ctx = await setup();
    await ctx.c4.goForward(ctx.productId, ctx.b.id, "Cheaper to build");
    const page = await ctx.intentMd.prepare(ctx.productId);
    expect(page.warning).toEqual({ notRun: 1, notMet: 0, total: 1 });
    expect(page.document!.text).toContain("Will they open the app? Not run yet.");
  });

  it("AC-05, AC-06: the PM's text is kept as typed; Draft again replaces it and keeps the earlier text as a version", async () => {
    const ctx = await setup();
    await ctx.c4.goForward(ctx.productId, ctx.a.id, "It met its criterion");
    let page = await ctx.intentMd.prepare(ctx.productId);
    page = ctx.intentMd.save(ctx.productId, page.document!.id, "# My own intent\n");
    page = await ctx.intentMd.prepare(ctx.productId);
    expect(page.document!.text).toBe("# My own intent\n");
    const old = page.document!.id;
    page = await ctx.intentMd.draftAgain(ctx.productId);
    expect(page.document!.text).toMatch(/^---\nid: INTENT-001\n[\s\S]*\n---\n\n# Intent: Signs to free spaces/);
    expect(page.versions.map((v) => v.text)).toEqual(["# My own intent\n"]);
    expect(() => ctx.intentMd.save(ctx.productId, old, "x")).toThrow(/earlier version/);
  });

  it("the header: id numbered per product (kept by Draft again), the title, status draft and an empty owner", async () => {
    const ctx = await setup();
    await ctx.c4.goForward(ctx.productId, ctx.a.id, "It met its criterion");
    let page = await ctx.intentMd.prepare(ctx.productId);
    expect(page.document!.text.split("\n").slice(0, 6)).toEqual(["---", "id: INTENT-001", 'title: "Signs to free spaces"', "status: draft # draft | approved", 'owner: "" # name or role of the person responsible', "---"]);
    page = await ctx.intentMd.draftAgain(ctx.productId);
    expect(page.document!.text).toContain("id: INTENT-001");
    await ctx.c4.goForward(ctx.productId, ctx.b.id, "A second bet");
    page = await ctx.intentMd.prepare(ctx.productId);
    expect(page.document!.text).toContain("id: INTENT-002");
    expect(page.document!.text).toContain('title: "A map in the app"');
  });

  it("AC-11: when the model fails, the document still holds the facts, with the error", async () => {
    const ctx = await setup();
    await ctx.c4.goForward(ctx.productId, ctx.a.id, "It met its criterion");
    ctx.provider.fail = true;
    const page = await ctx.intentMd.prepare(ctx.productId);
    expect(page.draftError).toBe("down");
    expect(page.document!.text).toContain("**Mission:** Make getting around town easy");
    expect(page.document!.text).toContain("**Main hypothesis.** _to write_");
  });

  it("checkIntentMdProse: both paragraphs, no unsaid number or quote", () => {
    const input: DraftIntentMdInput = { context: [{ label: "Mission", text: "Make getting around easy" }], opportunity: "Finding a spot", quotes: ["I drove round for ages"], solution: "Signs", steps: [], experiments: [] };
    expect(checkIntentMdProse({ howWeGotHere: "We began with “I drove round for ages”.", hypothesis: "If drivers see signs, they park sooner." }, input).hypothesis).toBe("If drivers see signs, they park sooner.");
    // The user's words with a closing period inside the quotes are still their words (eval 2026-11-14).
    expect(() => checkIntentMdProse({ howWeGotHere: "They said “I drove round for ages.”", hypothesis: "x" }, input)).not.toThrow();
    const bad = (v: unknown) => expect(() => checkIntentMdProse(v, input)).toThrow(ProviderError);
    bad({ howWeGotHere: "", hypothesis: "x" });
    bad({ howWeGotHere: "Started with 40 users.", hypothesis: "x" });
    bad({ howWeGotHere: "They said “it is a mess”.", hypothesis: "x" });
  });
});
