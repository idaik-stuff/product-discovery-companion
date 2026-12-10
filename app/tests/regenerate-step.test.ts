import { describe, expect, it } from "vitest";
import { CLARIFY_STEP, JOURNEY_STEP, NOTE_STEP, PERSONA_STEP, USER_TYPES_STEP } from "../src/shared/steps.ts";
import { hasLaterAnswers, laterAnswers } from "../src/shared/regenerate.ts";
import { makeEngine } from "./helpers.ts";

/**
 * CHG-048 (as the owner explained it, 2026-11-14): the bin only removes a card, so the step's
 * options can be picked again; on Next step, when the step changed while later steps have
 * answers, the PM chooses first: regenerate them or keep them. Test names carry the spec's AC ids.
 */

const STORY = "Last Sunday I did the big shop and put the new things at the front. On Wednesday I opened the fridge and saw nothing quick, so I ordered a takeaway. Then on Friday I found two yoghurts gone off at the back and threw them out.";

/** A Block A session back on step 0, with a card there (from option 0) and one at step 1. */
async function cameBack() {
  const ctx = makeEngine();
  const product = ctx.store.createProduct("Fridge");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a fridge by Google", "A").session.id;
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.toggleTick(id, 0);
  ctx.engine.addAnswer(id, "The appliance");
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.addAnswer(id, "Make home life easier", "What is the mission?");
  ctx.engine.previous(id);
  const card = ctx.engine.view(id).cards.find((c) => c.step === CLARIFY_STEP)!;
  return { ...ctx, id, card };
}

describe("changing an earlier step (CHG-048)", () => {
  it("AC-01: the bin only removes the card; the step keeps its options and they can be picked again", async () => {
    const { engine, id, card } = await cameBack();
    const before = engine.view(id).steps[CLARIFY_STEP]!.suggestions!.map((s) => s.text);
    const v = engine.removeCard(id, card.id);
    expect(v.cards.map((c) => c.step)).toEqual([1]);
    expect(v.steps[CLARIFY_STEP]!.suggestions!.map((s) => s.text)).toEqual(before);
    expect(engine.toggleTick(id, 2).steps[CLARIFY_STEP]!.suggestions![2]!.state).toBe("asking");
  });

  it("AC-02: adding a card asks nothing; with no change, Next moves on with no question", async () => {
    const { engine, id, card } = await cameBack();
    expect(engine.view(id).laterChoiceDue).toBe(false);
    expect(engine.next(id).currentStep).toBe(1); // came back but changed nothing
    engine.previous(id);
    engine.removeCard(id, card.id);
    engine.toggleTick(id, 2);
    const v = engine.addAnswer(id, "A partner builds it");
    expect(v.cards.map((c) => c.step).sort()).toEqual([CLARIFY_STEP, 1]);
    expect(v.laterChoiceDue).toBe(true);
  });

  it("AC-03, AC-06: Next on a changed step with later answers needs a choice first; without it nothing moves", async () => {
    const { engine, id, card } = await cameBack();
    engine.removeCard(id, card.id);
    engine.toggleTick(id, 2);
    engine.addAnswer(id, "A partner builds it");
    expect(() => engine.next(id)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => engine.skip(id)).toThrow(expect.objectContaining({ status: 409 }));
    expect(engine.view(id).currentStep).toBe(CLARIFY_STEP);
    expect(laterAnswers(engine.view(id).cards, CLARIFY_STEP, engine.view(id).board)).toEqual({ steps: [1], answers: 1, board: false });
  });

  it("AC-04: Regenerate moves on and removes the later steps' cards and suggestions", async () => {
    const { engine, id, card } = await cameBack();
    engine.removeCard(id, card.id);
    engine.toggleTick(id, 2);
    engine.addAnswer(id, "A partner builds it");
    const v = engine.next(id, "regenerate");
    expect(v.currentStep).toBe(1);
    expect(v.cards.map((c) => [c.step, c.answer])).toEqual([[CLARIFY_STEP, "A partner builds it"]]);
    expect(v.steps[1]!.suggestions).toBeNull();
    expect(v.laterChoiceDue).toBe(false);
  });

  it("AC-05: Keep moves on; the later cards stay, flagged for review; not asked again", async () => {
    const { engine, id, card } = await cameBack();
    engine.removeCard(id, card.id);
    engine.toggleTick(id, 2);
    engine.addAnswer(id, "A partner builds it");
    const v = engine.next(id, "keep");
    expect(v.currentStep).toBe(1);
    expect(v.cards.find((c) => c.step === 1)!.flagged).toBe(true);
    engine.previous(id);
    expect(engine.next(id).currentStep).toBe(1);
  });

  it("AC-07: a new step 8 story, then Next with Regenerate, empties the interview board; step 9 drafts it again", async () => {
    const ctx = makeEngine();
    const id = ctx.engine.createSession(ctx.store.createProduct("Fridge").id, "Ana", "A smart fridge", "B").session.id;
    ctx.engine.addAnswer(id, STORY, "Tell me about the last time you found food you'd forgotten?");
    await ctx.engine.settle();
    ctx.engine.next(id);
    let v = await ctx.engine.ensureSuggestions(id);
    expect(v.currentStep).toBe(JOURNEY_STEP);
    expect(v.board!.stages.length).toBeGreaterThan(0);
    ctx.engine.previous(id);
    const story = ctx.engine.view(id).cards.find((c) => c.step === PERSONA_STEP)!;
    ctx.engine.removeCard(id, story.id);
    ctx.engine.addAnswer(id, STORY, "Tell me about the last time?");
    await ctx.engine.settle();
    expect(() => ctx.engine.next(id)).toThrow(expect.objectContaining({ status: 409 }));
    v = ctx.engine.next(id, "regenerate");
    expect(v.currentStep).toBe(JOURNEY_STEP);
    v = await ctx.engine.ensureSuggestions(id);
    expect(v.board!.journeyDrafted).toBe(true);
    expect(v.board!.stages.length).toBeGreaterThan(0);
  });
});

describe("what counts as a later answer (CHG-048)", () => {
  it("AC-08: copied cards, retired steps' cards and notes are never counted or removed; a started board is", () => {
    const cards = [
      { id: "a", step: CLARIFY_STEP },
      { id: "b", step: 1, copiedFrom: "x" },
      { id: "c", step: USER_TYPES_STEP },
      { id: "d", step: NOTE_STEP },
    ];
    const later = laterAnswers(cards, CLARIFY_STEP, null);
    expect(later).toEqual({ steps: [], answers: 0, board: false });
    expect(hasLaterAnswers(later)).toBe(false);
    expect(hasLaterAnswers(laterAnswers(cards, CLARIFY_STEP, { stages: [{}], facts: [], opps: [] }))).toBe(true);
  });
});
