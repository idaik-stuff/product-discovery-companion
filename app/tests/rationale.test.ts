import { describe, expect, it } from "vitest";
import type { GuideStep, ProviderInput } from "../src/shared/types.ts";
import { STEPS } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT, THESIS_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { checkGuideStep, checkThesis } from "../src/server/providers/types.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-020: Rationale, four parts and one thesis. Test names carry the spec's AC ids. */

function input(step = 3, previous: ProviderInput["previous"] = []): ProviderInput {
  const def = STEPS[step]!;
  return { trigger: "Design a fridge by Google", block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous, language: "en" };
}

const p = (text: string, part: string) => ({ kind: "proposal" as const, text, why: "That is how this kind of request starts.", part });
const q = (text: string, part?: string) => ({ kind: "question" as const, text, why: null, ...(part ? { part } : {}) });

const PEOPLE = p("Households throw away food they forgot about.", "people");
const NOW = p("Homes are full of connected devices now.", "now");
const GAP = p("Today's fridges only keep food cold.", "gap");
const US = p("Google already has the assistant in the home.", "us");
const draft = (...options: object[]): GuideStep => ({ say: "Here is the line of argument from the goal to the request.", options: options as GuideStep["options"] });

/** A session at step 3 with a step 2 goal and guardrail, suggestions from the simulated provider. */
async function atStep3(extra: ConstructorParameters<typeof RecordingProvider>[] = []) {
  const ctx = makeEngine(extra.map((a) => new RecordingProvider(...a)));
  const product = ctx.store.createProduct("Fridge");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a fridge by Google", "A").session.id;
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.next(id);
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  ctx.engine.toggleTick(id, 0); // a goal
  ctx.engine.addAnswer(id, "Agreed");
  ctx.engine.toggleTick(id, 2); // the guardrail
  ctx.engine.addAnswer(id, "Agreed");
  ctx.engine.next(id);
  const step3 = (await ctx.engine.ensureSuggestions(id)).steps[3]!.suggestions!;
  return { ...ctx, id, step3 };
}

describe("Rationale shape (CHG-020)", () => {
  it("AC-01: accepts the four parts in order, each a proposal or a question with its fallback, and keeps the part", () => {
    expect(checkGuideStep(draft(PEOPLE, NOW, GAP, US), input()).options.map((o) => o.part)).toEqual(["people", "now", "gap", "us"]);
    const asked = checkGuideStep(draft(PEOPLE, q("What has changed recently?", "now"), p("I'm assuming connected homes are now normal.", "now"), GAP, US), input());
    expect(asked.options.map((o) => `${o.kind}:${o.part}`)).toEqual(["proposal:people", "question:now", "proposal:now", "proposal:gap", "proposal:us"]);
  });

  it("AC-12: a question part without its fallback, or with a fallback of another part, is rejected", () => {
    const wrong = [
      draft(PEOPLE, NOW, GAP, q("What can you do here that others can't?", "us")), // question with no fallback
      draft(PEOPLE, q("What has changed?", "now"), GAP, US), // fallback missing, next part follows
      draft(PEOPLE, q("What has changed?", "now"), p("I'm assuming it's the gap.", "gap"), GAP, US), // fallback of another part
      draft(PEOPLE, NOW, NOW, GAP, US), // two proposals for one part
    ];
    for (const d of wrong) expect(() => checkGuideStep(d, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
    expect(() => checkGuideStep(draft(PEOPLE, NOW, GAP, US, q("a?"), q("b?"), q("c?"), q("d?"), q("e?")), input())).toThrow(); // nine options
  });

  it("AC-02: rejects three parts, five options, parts out of order, a repeated part or a closing question", () => {
    const wrong = [
      draft(PEOPLE, NOW, GAP),
      draft(PEOPLE, NOW, GAP, US, q("Which of these reasons would you use with the board?")),
      draft(NOW, PEOPLE, GAP, US),
      draft(PEOPLE, PEOPLE, GAP, US),
      draft(PEOPLE, NOW, GAP, { ...US, part: undefined }),
    ];
    for (const d of wrong) expect(() => checkGuideStep(d, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("other steps drop a part the model sends", () => {
    const out = checkGuideStep(draft(p("More visits.", "people"), p("Longer stays.", "now"), q("By when?")), input(5));
    expect(out.options.every((o) => o.part === undefined)).toBe(true);
  });

  it("the purpose, tip and prompts say the parts are complementary and the thesis uses only the cards", async () => {
    expect(STEPS[3]!.tip).toBe("Ideally go through all four parts; then write the thesis.");
    expect(STEPS[3]!.purpose).toContain("complementary, not alternatives");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Rationale (step 3):");
    expect(THESIS_SYSTEM_PROMPT).toContain("is left out entirely");
    const sim = await new SimulatedProvider().guideStep(input(), { model: "default", simulatedMode: "normal" });
    expect(sim.options.map((o) => o.part)).toEqual(["people", "now", "gap", "us", "us"]);
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("A question part is never left without its fallback.");
  });

  it("AC-09: checkThesis rejects an empty line, a line break, an over-long line or a number never said", () => {
    expect(() => checkThesis("", input())).toThrow();
    expect(() => checkThesis("We believe\nthis", input())).toThrow();
    expect(() => checkThesis("a".repeat(401), input())).toThrow();
    expect(() => checkThesis("We believe it will sell 3 million fridges.", input())).toThrow(/never said/);
  });
});

describe("the thesis (CHG-020)", () => {
  it("AC-04, AC-05: every part can be ticked; the thesis comes from the step 3 cards and is offered as an option", async () => {
    const { engine, id, step3 } = await atStep3();
    expect(step3.map((s) => s.part)).toEqual(["people", "now", "gap", "us", "us"]);
    await expect(engine.writeThesis(id)).rejects.toMatchObject({ status: 400 }); // no part yet
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    engine.toggleTick(id, 2);
    const v = engine.addAnswer(id, "Yes, they only keep it cold");
    expect(v.cards.filter((c) => c.step === 3).map((c) => c.part)).toEqual(["people", "gap"]);
    const after = await engine.writeThesis(id);
    const thesis = after.steps[3]!.suggestions!.at(-1)!;
    expect(thesis).toMatchObject({ part: "thesis", kind: "hypothesis", state: "idle", stale: false });
    expect(thesis.text).toMatch(/^We believe/);
    expect(after.thesisError).toBeNull();
  });

  it("AC-06: a rejected part stays out of the thesis", async () => {
    const { engine, id } = await atStep3();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    engine.toggleTick(id, 1);
    engine.addAnswer(id, "No, timing isn't the point");
    const thesis = (await engine.writeThesis(id)).steps[3]!.suggestions!.at(-1)!.text;
    expect(thesis).toContain("people struggle");
    expect(thesis).not.toContain("Now is the time");
  });

  it("AC-07: the thesis is added like any option and its card is the thesis", async () => {
    const { engine, id } = await atStep3();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    const thesisIndex = (await engine.writeThesis(id)).steps[3]!.suggestions!.at(-1)!.index;
    engine.toggleTick(id, thesisIndex);
    const card = engine.addAnswer(id, "Agreed").cards.at(-1)!;
    expect(card).toMatchObject({ step: 3, part: "thesis", answer: "Agreed" });
  });

  it("AC-08: a changed part marks the thesis stale; only a rewrite clears it, and adding the thesis does not", async () => {
    const { engine, id } = await atStep3();
    engine.toggleTick(id, 0);
    const part = engine.addAnswer(id, "Agreed").cards.at(-1)!;
    const first = await engine.writeThesis(id);
    const thesisIndex = first.steps[3]!.suggestions!.at(-1)!.index;
    engine.toggleTick(id, thesisIndex);
    engine.addAnswer(id, "Agreed"); // the thesis card does not make itself stale
    expect(engine.view(id).steps[3]!.suggestions!.at(-1)!.stale).toBe(false);
    engine.editCard(id, part.id, part.asked, "Agreed, mostly families");
    expect(engine.view(id).steps[3]!.suggestions!.at(-1)!.stale).toBe(true);
    const rewritten = (await engine.writeThesis(id)).steps[3]!.suggestions!;
    expect(rewritten.at(-1)).toMatchObject({ index: thesisIndex, state: "idle", stale: false });
    expect(engine.view(id).cards.filter((c) => c.part === "thesis")).toHaveLength(1); // the added thesis card stays
    engine.toggleTick(id, 1);
    engine.addAnswer(id, "Agreed");
    expect(engine.view(id).steps[3]!.suggestions!.at(-1)!.stale).toBe(true);
    engine.unpick(id, 1);
    expect(engine.view(id).steps[3]!.suggestions!.at(-1)!.stale).toBe(true);
  });

  it("AC-09: a failure keeps the parts and shows the error until the next attempt", async () => {
    const { engine, settings, id } = await atStep3();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    settings.update({ simulatedMode: "fail" });
    const v = await engine.writeThesis(id);
    expect(v.thesisError).toContain("Simulated provider failure");
    expect(v.steps[3]!.suggestions!.some((s) => s.part === "thesis")).toBe(false);
    settings.update({ simulatedMode: "normal" });
    const ok = await engine.writeThesis(id);
    expect(ok.thesisError).toBeNull();
    expect(ok.steps[3]!.suggestions!.some((s) => s.part === "thesis")).toBe(true);
  });

  it("AC-10: the thesis input holds only the trigger, the step 2 goal and the step 3 parts", async () => {
    const { engine, id } = await atStep3();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    engine.addAnswer(id, "Because we can", "Why us, really?"); // an own question, still a step 3 card
    const input = engine.thesisInput(id)!;
    expect(input.trigger).toBe("Design a fridge by Google");
    expect(input.previous.map((c) => c.step)).toEqual([2, 3, 3]);
    expect(input.previous.some((c) => c.asked.startsWith("Guardrail:"))).toBe(false);
    expect(input.previous.some((c) => c.step === 0 || c.step === 1)).toBe(false);
  });

  it("AC-11: a step 3 from before this change (no parts) still offers the thesis once it has a card", async () => {
    const { engine, store, id } = await atStep3();
    store.deleteSuggestions(id, 3);
    store.saveGuideStep(id, 3, "Old paragraph.", [
      { kind: "proposal", text: "It matters to households.", why: "Old reason." },
      { kind: "proposal", text: "The timing is right.", why: "Old reason." },
      { kind: "question", text: "Which of these would you use with the board?", why: null },
    ]);
    expect(engine.view(id).steps[3]!.suggestions!.every((s) => s.part === null)).toBe(true);
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    const v = await engine.writeThesis(id);
    expect(v.steps[3]!.suggestions!.at(-1)).toMatchObject({ index: 3, part: "thesis" });
  });

  it("AC-13: the fallback of a question part keeps the question and the part, and covers the question", async () => {
    const { engine, id, step3 } = await atStep3();
    engine.toggleTick(id, 4); // "why us" fallback
    const card = engine.addAnswer(id, "Agreed").cards.at(-1)!;
    expect(card).toMatchObject({ step: 3, part: "us", question: step3[3]!.text });
    expect(() => engine.toggleTick(id, 3)).toThrow(expect.objectContaining({ status: 409 }));
    engine.unpick(id, 4);
    expect(engine.toggleTick(id, 3).steps[3]!.suggestions![3]!.state).toBe("asking");
  });

  it("is refused outside step 3", async () => {
    const { engine, id } = await atStep3();
    engine.next(id);
    await expect(engine.writeThesis(id)).rejects.toMatchObject({ status: 409 });
  });
});
