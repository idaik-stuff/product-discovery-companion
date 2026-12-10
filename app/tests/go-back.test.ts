import { describe, expect, it } from "vitest";
import { CLARIFY_STEP, FINISHED, PRIORITIZE_STEP, goBackTargets, nextActiveStep } from "../src/shared/steps.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-050 part 1: go back to any earlier step of an open session. Test names carry the spec's AC ids. */

/** A Block A session three steps in, with an answer on each step passed. */
async function threeStepsIn() {
  const ctx = makeEngine();
  const product = ctx.store.createProduct("Fridge");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a fridge by Google", "A").session.id;
  for (let i = 0; i < 3; i++) {
    await ctx.engine.ensureSuggestions(id);
    ctx.engine.addAnswer(id, `Answer ${i}`, `Question ${i}?`);
    ctx.engine.next(id);
  }
  return { ...ctx, id };
}

describe("go back to any step (CHG-050)", () => {
  it("AC-01: Go back jumps straight to an earlier step; every card stays; the step left keeps its status", async () => {
    const { engine, id } = await threeStepsIn();
    const at = engine.view(id).currentStep;
    await engine.ensureSuggestions(id);
    engine.addAnswer(id, "Answer here", "Question here?");
    const v = engine.goTo(id, CLARIFY_STEP);
    expect(v.currentStep).toBe(CLARIFY_STEP);
    expect(v.steps[CLARIFY_STEP]!.status).toBe("current");
    expect(v.steps[at]!.status).toBe("done");
    expect(v.cards.length).toBe(4);
    expect(v.steps[CLARIFY_STEP]!.suggestions).not.toBeNull(); // fixed once reached, not regenerated
  });

  it("AC-01: a change on the step gone back to asks on Next, as CHG-048", async () => {
    const { engine, id } = await threeStepsIn();
    engine.goTo(id, CLARIFY_STEP);
    const card = engine.view(id).cards.find((c) => c.step === CLARIFY_STEP)!;
    engine.removeCard(id, card.id);
    engine.addAnswer(id, "Another answer", "Another question?");
    expect(engine.view(id).laterChoiceDue).toBe(true);
    expect(() => engine.next(id)).toThrow(expect.objectContaining({ status: 409 }));
    expect(engine.next(id, "keep").currentStep).toBe(nextActiveStep(CLARIFY_STEP));
  });

  it("only an earlier step of the flow, in an open session", async () => {
    const { engine, id, store } = await threeStepsIn();
    const at = engine.view(id).currentStep;
    expect(() => engine.goTo(id, at)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => engine.goTo(id, at + 1)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => engine.goTo(id, -1)).toThrow(expect.objectContaining({ status: 400 }));
    store.setMergeState(id, "pending");
    expect(() => engine.goTo(id, CLARIFY_STEP)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("the targets: earlier steps of the flow, not a new round's shared steps, not step 11 with a board", () => {
    expect(goBackTargets(CLARIFY_STEP, { newRound: false, board: false })).toEqual([]);
    expect(goBackTargets(3, { newRound: false, board: false })).toEqual([0, 1, 2]);
    expect(goBackTargets(FINISHED, { newRound: false, board: true })).not.toContain(PRIORITIZE_STEP);
    expect(goBackTargets(FINISHED, { newRound: false, board: false })).toContain(PRIORITIZE_STEP);
    expect(goBackTargets(FINISHED, { newRound: true, board: false }).some((s) => s <= 5)).toBe(false);
  });
});
