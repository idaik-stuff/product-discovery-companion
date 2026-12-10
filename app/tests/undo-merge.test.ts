import { describe, expect, it } from "vitest";
import { GoBackEngine } from "../src/server/engine/go-back.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { UndoMergeEngine } from "../src/server/engine/undo-merge.ts";
import { FINISHED } from "../src/shared/steps.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-050 part 3: go back to a step of a closed session; a merged one has its merge undone. Test names carry the spec's AC ids. */

async function product() {
  const ctx = makeEngine();
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const goBack = new GoBackEngine(ctx.store);
  const undo = new UndoMergeEngine(ctx.store, ctx.engine, goBack);
  const productId = ctx.store.createProduct("Mall Parking").id;
  /** A Block B session with one answer, the pain it tells (an opportunity once merged). */
  const interview = (person: string, answer: string) => {
    const id = ctx.engine.createSession(productId, person, "A car park", "B").session.id;
    for (let i = 0; i < 2; i++) ctx.engine.next(id);
    ctx.engine.addAnswer(id, answer, "I can't tell if there are free spots.");
    return id;
  };
  return { ...ctx, merge, priorities, undo, productId, interview };
}

describe("go back on a closed session (CHG-050)", () => {
  it("AC-02: a merged session with nothing after it: its nodes and evidence leave the tree, it opens at the step, the target from it is superseded", async () => {
    const ctx = await product();
    const ana = ctx.interview("Ana", "I drove round for ages");
    ctx.merge.close(ana);
    for (const i of (await ctx.merge.startReview(ana)).items) ctx.merge.decide(ana, i.cardId, "accepted");
    const tree = ctx.merge.finish(ana);
    const opp = tree.nodes.find((n) => n.kind === "opportunity" && n.evidence.some((e) => e.sessionId === ana))!;
    ctx.priorities.choose(ctx.productId, opp.id, "Felt by users");
    const step = ctx.store.listCards(ana)[0]!.step;

    const p = ctx.undo.preview(ana, step);
    expect(p).toMatchObject({ merged: true, dependants: [], history: [`Target: “${opp.text}”`] });
    expect(p.nodes).toContain(opp.text);
    expect(ctx.merge.tree(ctx.productId).nodes.length).toBe(tree.nodes.length); // AC-06: the preview changes nothing

    const v = ctx.undo.undo(ana, step);
    expect(v.session.mergeState).toBe("open");
    expect(v.currentStep).toBe(step);
    expect(v.cards.length).toBe(1);
    expect(ctx.merge.tree(ctx.productId).nodes.some((n) => n.id === opp.id)).toBe(false);
    const log = ctx.priorities.log(ctx.productId);
    expect(log.target).toBeNull();
    expect(log.log[0]).toMatchObject({ supersededBy: "go-back", nodeText: opp.text }); // history still names it
  });

  it("AC-03: a later merge placed on this one's node is named first, undone too, and waits for its merge with its cards", async () => {
    const ctx = await product();
    const ana = ctx.interview("Ana", "I drove round for ages");
    ctx.merge.close(ana);
    for (const i of (await ctx.merge.startReview(ana)).items) ctx.merge.decide(ana, i.cardId, "accepted");
    const anaNode = ctx.merge.finish(ana).nodes.find((n) => n.evidence.some((e) => e.sessionId === ana))!;
    const ben = ctx.interview("Ben", "I gave up and went home");
    const carl = ctx.interview("Carl", "I parked in the next street");
    ctx.merge.close(ben);
    for (const i of (await ctx.merge.startReview(ben)).items) ctx.merge.decide(ben, i.cardId, "moved", { proposal: "child", targetNodeId: null, parentNodeId: anaNode.id, parentCardId: null });
    ctx.merge.finish(ben);
    ctx.merge.close(carl);
    for (const i of (await ctx.merge.startReview(carl)).items) ctx.merge.decide(carl, i.cardId, "moved", { proposal: "new", targetNodeId: null, parentNodeId: null, parentCardId: null });
    ctx.merge.finish(carl);
    const step = ctx.store.listCards(ana)[0]!.step;

    const p = ctx.undo.preview(ana, step);
    expect(p.dependants).toEqual([{ id: ben, person: "Ben" }]);
    expect(p.nodes).toContain(anaNode.text);
    ctx.undo.undo(ana, step);
    expect(ctx.store.getSession(ben)!.mergeState).toBe("pending");
    expect(ctx.store.listCards(ben).length).toBe(1);
    expect(ctx.store.tree.hasMergeItems(ben)).toBe(false); // its review starts again
    expect(ctx.store.getSession(carl)!.mergeState).toBe("merged"); // not placed on Ana's nodes
    const tree = ctx.merge.tree(ctx.productId);
    expect(tree.nodes.every((n) => n.evidence.every((e) => e.sessionId === carl))).toBe(true);
    // Merging Ben again redoes it.
    for (const i of (await ctx.merge.startReview(ben)).items) ctx.merge.decide(ben, i.cardId, "accepted");
    expect(ctx.merge.finish(ben).nodes.some((n) => n.evidence.some((e) => e.sessionId === ben))).toBe(true);
  });

  it("a session waiting for its merge reopens at the step; an open session and a step outside the flow are refused", async () => {
    const ctx = await product();
    const ana = ctx.interview("Ana", "I drove round for ages");
    const step = ctx.store.listCards(ana)[0]!.step;
    expect(() => ctx.undo.preview(ana, step)).toThrow(expect.objectContaining({ status: 409 }));
    ctx.merge.close(ana);
    await ctx.merge.startReview(ana);
    expect(ctx.undo.preview(ana, step)).toMatchObject({ merged: false, dependants: [], nodes: [], history: [] });
    expect(() => ctx.undo.preview(ana, FINISHED)).toThrow(expect.objectContaining({ status: 409 }));
    const v = ctx.undo.undo(ana, step);
    expect(v).toMatchObject({ currentStep: step, session: { mergeState: "open" } });
    expect(ctx.store.tree.hasMergeItems(ana)).toBe(false);
  });
});
