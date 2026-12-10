import { describe, expect, it } from "vitest";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

const TRIGGER = "Design a parking solution";

/** Session at step 4 with cards at steps 1, 3 and (own) 4; uses the recording provider. */
async function sessionWithCards() {
  const recorder = new RecordingProvider();
  const ctx = makeEngine([recorder]);
  ctx.settings.update({ provider: "recording" });
  const product = ctx.store.createProduct("Mall parking");
  const id = ctx.engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
  ctx.engine.next(id); // step 1
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.toggleTick(id, 0);
  ctx.engine.addAnswer(id, "We want to make money");
  ctx.engine.next(id); // step 2: suggestions seen, none used
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.next(id); // step 3
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.toggleTick(id, 1);
  ctx.engine.addAnswer(id, "Nothing measured yet");
  ctx.engine.next(id); // step 4
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.addAnswer(id, "They come by car", "What will people do differently?");
  await ctx.engine.settle();
  const cards = ctx.engine.view(id).cards;
  return { ...ctx, recorder, id, cards, step1: cards.find((c) => c.step === 1)! };
}

describe("card editing (CHG-003)", () => {
  it("AC-01: saving a changed answer updates the card and marks it edited", async () => {
    const { engine, id, step1 } = await sessionWithCards();
    const v = engine.editCard(id, step1.id, step1.asked, "We want to keep visitors coming");
    const card = v.cards.find((c) => c.id === step1.id)!;
    expect(card.answer).toBe("We want to keep visitors coming");
    expect(card.editedAt).not.toBeNull();
  });

  it("AC-02: saving with no change changes nothing and flags nothing", async () => {
    const { engine, id, step1, cards } = await sessionWithCards();
    const v = engine.editCard(id, step1.id, ` ${step1.asked} `, `${step1.answer}  `);
    expect(v.cards).toEqual(cards);
  });

  it("AC-03: a changed answer flags every card in later steps only; nothing is deleted", async () => {
    const { engine, id, step1, store } = await sessionWithCards();
    // A second card in step 1 must not be flagged.
    engine.previous(id);
    engine.previous(id);
    engine.previous(id); // back at step 1
    engine.addAnswer(id, "Also land value", "Anything else?");
    const v = engine.editCard(id, step1.id, step1.asked, "We want to keep visitors coming");
    expect(v.cards).toHaveLength(4);
    expect(v.cards.map((c) => [c.step, c.flagged])).toEqual([
      [1, false],
      [3, true],
      [4, true],
      [1, false],
    ]);
    expect(store.listCards(id)).toHaveLength(4);
  });

  it("editing only the Asked text does not flag later cards (owner decision)", async () => {
    const { engine, id, step1 } = await sessionWithCards();
    const v = engine.editCard(id, step1.id, "What does the company want?", step1.answer);
    expect(v.cards.find((c) => c.id === step1.id)!.asked).toBe("What does the company want?");
    expect(v.cards.some((c) => c.flagged)).toBe(false);
  });

  it("AC-04: Still fine clears a flag; editing a flagged card clears it and flags the cards after it", async () => {
    const { engine, id, step1 } = await sessionWithCards();
    let v = engine.editCard(id, step1.id, step1.asked, "Changed");
    const step3 = v.cards.find((c) => c.step === 3)!;
    const step4 = v.cards.find((c) => c.step === 4)!;
    v = engine.clearFlag(id, step4.id);
    expect(v.cards.find((c) => c.id === step4.id)!.flagged).toBe(false);
    v = engine.editCard(id, step3.id, step3.asked, "Now we count cars");
    expect(v.cards.find((c) => c.id === step3.id)!.flagged).toBe(false);
    expect(v.cards.find((c) => c.id === step4.id)!.flagged).toBe(true);
  });

  it("AC-05: later steps without a used suggestion are recalculated from the corrected answer; used ones are kept", async () => {
    const { engine, id, step1, recorder } = await sessionWithCards();
    const before = engine.view(id).steps;
    const v = engine.editCard(id, step1.id, step1.asked, "We want to keep visitors coming");
    expect(v.steps[2]!.suggestions).toBeNull(); // step 2: seen, none used → recalculated
    expect(v.steps[3]!.suggestions).toEqual(before[3]!.suggestions); // step 3: one used → kept
    expect(v.steps[1]!.suggestions).toEqual(before[1]!.suggestions); // the edited step itself is kept

    // Step 2 gets new suggestions built from the corrected answer when the PM goes back to it.
    engine.previous(id);
    engine.previous(id);
    const at2 = await engine.ensureSuggestions(id);
    expect(at2.currentStep).toBe(2);
    expect(at2.steps[2]!.suggestions).toHaveLength(3);
    const call = recorder.calls.filter((c) => c.input.step.id === 2).at(-1)!;
    expect(call.input.previous.find((p) => p.step === 1)!.answer).toBe("We want to keep visitors coming");
  });

  it("AC-06: unused current-step suggestions are recalculated, ticks cleared, with a notice", async () => {
    const { engine, store } = makeEngine();
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    const card = engine.addAnswer(id, "A car park", "What kind of parking?").cards[0]!;
    engine.next(id);
    await engine.ensureSuggestions(id);
    engine.toggleTick(id, 0);
    engine.toggleTick(id, 1);
    const v = engine.editCard(id, card.id, card.asked, "A digital service");
    expect(v.notice).toBe("suggestions-recalculated");
    expect(v.steps[1]!.suggestions).toBeNull();
    const again = await engine.ensureSuggestions(id);
    expect(again.steps[1]!.suggestions!.every((s) => s.state === "idle")).toBe(true);
    expect(again.steps[1]!.say).toContain("A digital service"); // CHG-006a: block A reasons from it in the paragraph
  });

  it("AC-12: an empty answer or question is rejected and the card is unchanged", async () => {
    const { engine, id, step1 } = await sessionWithCards();
    expect(() => engine.editCard(id, step1.id, step1.asked, "   ")).toThrow(EngineError);
    expect(() => engine.editCard(id, step1.id, " ", "x")).toThrow(EngineError);
    expect(() => engine.editCard(id, "nope", "q", "a")).toThrow(EngineError);
    expect(engine.view(id).cards.find((c) => c.id === step1.id)!.answer).toBe(step1.answer);
  });
});

describe("suggestions only when a step opens (CHG-021)", () => {
  function recordingSession() {
    const recorder = new RecordingProvider();
    const ctx = makeEngine([recorder]);
    ctx.settings.update({ provider: "recording" });
    const product = ctx.store.createProduct("P");
    const id = ctx.engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    return { ...ctx, recorder, id };
  }
  const stepsCalled = (recorder: RecordingProvider) => recorder.calls.map((c) => c.input.step.id);

  it("AC-01: the session view has no preview of later steps", async () => {
    const { engine, id } = recordingSession();
    const v = await engine.ensureSuggestions(id);
    expect(v).not.toHaveProperty("comingUp");
    expect(v.steps.slice(1).every((s) => s.suggestions === null)).toBe(true);
  });

  it("AC-02: a new session calls the model for its first step only", async () => {
    const { engine, id, recorder } = recordingSession();
    await engine.settle();
    expect(recorder.calls).toHaveLength(0);
    await engine.ensureSuggestions(id);
    await engine.settle();
    expect(stepsCalled(recorder)).toEqual([0]);
  });

  it("AC-03: adding an answer or an assumption, editing a card and Change my pick make no call for later steps", async () => {
    const { engine, id, recorder } = recordingSession();
    await engine.ensureSuggestions(id);
    engine.toggleTick(id, 0);
    const card = engine.addAnswer(id, "A car park").cards[0]!;
    engine.addAnswer(id, "Agreed", "The parking is for visitors");
    engine.editCard(id, card.id, card.asked, "A digital service");
    engine.unpick(id, 0);
    await engine.settle();
    expect(stepsCalled(recorder)).toEqual([0]);
  });

  it("a step's suggestions are made when it opens, from every card so far, and stay fixed when the PM goes back (AC-06)", async () => {
    const { engine, id, recorder } = recordingSession();
    await engine.ensureSuggestions(id);
    engine.addAnswer(id, "A car park", "What kind of parking?");
    let v = engine.next(id);
    expect(v.steps[1]!.suggestions).toBeNull();
    v = await engine.ensureSuggestions(id);
    expect(v.steps[1]!.suggestions).not.toBeNull();
    expect(recorder.calls.at(-1)!.input.previous.map((p) => p.answer)).toEqual(["A car park"]);
    const fixed = v.steps[1]!.suggestions;
    const calls = recorder.calls.length;
    engine.previous(id);
    engine.addAnswer(id, "A new fact", "Another question?");
    engine.next(id);
    v = await engine.ensureSuggestions(id);
    expect(v.steps[1]!.suggestions).toEqual(fixed);
    expect(recorder.calls).toHaveLength(calls);
  });

  it("AC-08: suggestions prepared ahead by an older version are dropped when their step is first reached", async () => {
    const { engine, store, id, recorder } = recordingSession();
    await engine.ensureSuggestions(id);
    store.saveSuggestions(id, 1, ["OLD q1", "OLD q2", "OLD q3"]); // a Coming up preview from before CHG-021
    engine.addAnswer(id, "A car park", "What kind of parking?");
    let v = engine.next(id);
    expect(v.steps[1]!.suggestions).toBeNull();
    v = await engine.ensureSuggestions(id);
    expect(v.steps[1]!.suggestions!.some((s) => s.text.startsWith("OLD"))).toBe(false);
    expect(recorder.calls.at(-1)!.input).toMatchObject({ step: { id: 1 } });
    expect(recorder.calls.at(-1)!.input.previous.map((p) => p.answer)).toEqual(["A car park"]);
  });

  it("AC-07: when the provider fails as a step opens, it shows the error and Retry works", async () => {
    const { engine, store, settings } = makeEngine();
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    await engine.ensureSuggestions(id);
    engine.next(id);
    settings.update({ simulatedMode: "fail" });
    let v = await engine.ensureSuggestions(id);
    expect(v.steps[1]!.suggestions).toBeNull();
    expect(v.steps[1]!.error).not.toBeNull();
    settings.update({ simulatedMode: "normal" });
    v = await engine.ensureSuggestions(id); // Retry
    expect(v.steps[1]!.suggestions!.filter((s) => s.kind === "question")).toHaveLength(1); // CHG-017: one opening question
  });

  it("discards a slow generation that was superseded by a newer answer", async () => {
    const slowFirst = new RecordingProvider("slow-first");
    let delay = true;
    const original = slowFirst.suggest.bind(slowFirst);
    slowFirst.suggest = async (input, options) => {
      const wait = delay;
      delay = false;
      if (wait) await new Promise((r) => setTimeout(r, 50));
      return original(input, options).then((q) => (wait ? { ...q, questions: q.questions.map((x) => `OLD ${x}`) } : q));
    };
    const { engine, store, settings } = makeEngine([slowFirst]);
    settings.update({ provider: "slow-first" });
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    await engine.ensureSuggestions(id);
    engine.addAnswer(id, "A car park", "What kind of parking?");
    engine.next(id);
    const opening = engine.ensureSuggestions(id); // slow generation of step 1
    const card = engine.view(id).cards[0]!;
    engine.previous(id);
    engine.editCard(id, card.id, card.asked, "A digital service"); // drops step 1's unused suggestions
    engine.next(id);
    await opening;
    const v = await engine.ensureSuggestions(id);
    await engine.settle();
    expect(v.steps[1]!.suggestions!.some((s) => s.text.startsWith("OLD"))).toBe(false);
  });
});
