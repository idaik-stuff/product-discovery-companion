import { describe, expect, it } from "vitest";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { C4Engine } from "../src/server/engine/c4-engine.ts";
import { GoBackEngine } from "../src/server/engine/go-back.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { IntentMdEngine } from "../src/server/engine/intent-md.ts";
import { MappingEngine } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { TestingEngine } from "../src/server/engine/testing-engine.ts";
import { makeEngine } from "./helpers.ts";

/**
 * CHG-050 part 2 (owner's simple version, 2026-11-17): go back to C2 (the target) or C4 (what goes
 * forward). Decisions after it are superseded, never deleted; C3's wall and options, assumptions
 * and experiments stay. Test names carry the spec's AC ids.
 */

/** A product at C5: a target, two options, one going forward with its MVP and intent.md. */
async function atC5() {
  const ctx = makeEngine();
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const testing = new TestingEngine(ctx.store, ctx.registry, ctx.settings, ideation);
  const c4 = new C4Engine(ctx.store, ctx.registry, ctx.settings, ideation, assumptions, mapping, testing);
  const intentMd = new IntentMdEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities, ideation, testing);
  const goBack = new GoBackEngine(ctx.store);
  const productId = ctx.store.createProduct("Mall Parking").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const owner = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "Make getting around town easy", "What is your mission?");
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  const targetId = tree.nodes.find((n) => n.kind === "opportunity")!.id;
  priorities.choose(productId, targetId, "Felt by users");
  for (const text of ["Signs to free spaces", "A map in the app"]) ideation.addIdea(productId, { text, type: "physical" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  const [a] = c4.board(productId).solutions;
  c4.addAssumption(productId, a!.id, "desirability", "Will drivers read a sign?");
  await c4.goForward(productId, a!.id, "It met its criterion");
  await intentMd.prepare(productId);
  return { ...ctx, merge, priorities, ideation, testing, c4, intentMd, goBack, productId, targetId, a: a!, ana };
}

describe("go back to a product phase (CHG-050)", () => {
  it("AC-04: back to C2: target, solution going forward, MVP and intent.md become history; sessions and tree unchanged; C2 chooses again", async () => {
    const ctx = await atC5();
    const nodes = ctx.merge.tree(ctx.productId).nodes.length;
    const mdId = ctx.intentMd.page(ctx.productId).document!.id;
    const preview = ctx.goBack.goBack(ctx.productId, "target");
    expect(preview.history).toEqual([expect.stringMatching(/^Target: /), "Going forward: “Signs to free spaces”", "The MVP of “Signs to free spaces”", "intent.md for “Signs to free spaces”"]);

    const log = ctx.priorities.log(ctx.productId);
    expect(log.target).toBeNull();
    expect(log.log[0]).toMatchObject({ supersededBy: "go-back", supersededAt: expect.any(String) });
    expect(ctx.testing.page(ctx.productId, null).current).toBeNull();
    expect(ctx.testing.page(ctx.productId, null).decisions[0]).toMatchObject({ supersededBy: "go-back" });
    expect(ctx.ideation.blockC(ctx.productId)).toMatchObject({ target: false, mvp: false });
    expect(ctx.intentMd.drafted(ctx.productId)).toBe(false);
    expect(ctx.store.intent.getMd(mdId)!.supersededAt).not.toBeNull(); // kept, never deleted
    expect(ctx.merge.tree(ctx.productId).nodes.length).toBe(nodes);
    expect(ctx.store.getSession(ctx.ana)!.mergeState).toBe("merged");

    // The same target again: C3's wall and options are as they were; the MVP is in Earlier MVPs.
    ctx.priorities.choose(ctx.productId, ctx.targetId, "Still the biggest pain");
    const board = ctx.ideation.board(ctx.productId);
    expect(board.options.length).toBe(2);
    expect(board.mvp).toBeNull();
    expect(board.mvpHistory.length).toBe(1);
    expect(ctx.priorities.log(ctx.productId).log.map((d) => d.supersededBy)).toEqual([null, "go-back"]);
  });

  it("AC-05: back to C4: what goes forward, its MVP and intent.md become history; the target, options and assumptions stay", async () => {
    const ctx = await atC5();
    ctx.goBack.goBack(ctx.productId, "forward");
    expect(ctx.priorities.log(ctx.productId).target).not.toBeNull();
    const board = ctx.c4.board(ctx.productId);
    expect(board.mvpSolutionId).toBeNull();
    expect(board.solutions.length).toBe(2);
    expect(board.map.some((m) => m.text === "Will drivers read a sign?")).toBe(true);
    expect(ctx.testing.page(ctx.productId, null).current).toBeNull();
    expect(ctx.intentMd.page(ctx.productId).document).toBeNull();
    // C4 chooses again; the earlier decision stays in the log.
    await ctx.c4.goForward(ctx.productId, ctx.a.id, "A second look");
    expect(ctx.testing.page(ctx.productId, null).decisions.map((d) => d.supersededBy)).toEqual([null, "go-back"]);
  });

  it("AC-06: the preview changes nothing; nothing to go back from is refused", async () => {
    const ctx = await atC5();
    const before = ctx.ideation.blockC(ctx.productId);
    expect(ctx.goBack.preview(ctx.productId, "forward").unchanged).toContain("The target");
    expect(ctx.ideation.blockC(ctx.productId)).toEqual(before);
    expect(ctx.intentMd.drafted(ctx.productId)).toBe(true);
    ctx.goBack.goBack(ctx.productId, "forward");
    expect(() => ctx.goBack.preview(ctx.productId, "forward")).toThrow(expect.objectContaining({ status: 409 }));
    ctx.goBack.goBack(ctx.productId, "target");
    expect(() => ctx.goBack.goBack(ctx.productId, "target")).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("AC-07: a superseded MVP and intent.md are read-only", async () => {
    const ctx = await atC5();
    const mvp = ctx.ideation.board(ctx.productId).mvp!;
    const mdId = ctx.intentMd.page(ctx.productId).document!.id;
    ctx.goBack.goBack(ctx.productId, "forward");
    expect(() => ctx.ideation.editClosingLine(mvp.id, "Changed")).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => ctx.ideation.addMvpItem(mvp.id, { kind: "feature", text: "More" })).toThrow(expect.objectContaining({ status: 409 }));
    if (mvp.items[0]) expect(() => ctx.ideation.deleteMvpItem(mvp.items[0]!.id)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => ctx.intentMd.save(ctx.productId, mdId, "x")).toThrow();
  });
});
