import { describe, expect, it } from "vitest";
import type { GuideStep, ProviderInput } from "../src/shared/types.ts";
import { NO_DATA_OPTION, STEPS, evidenceShape, noDataCardText } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { checkGuideStep } from "../src/server/providers/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-031: Evidence today as short questions, each with its claim, then one "no data" option. Test names carry the spec's AC ids. */

function input(step = 4): ProviderInput {
  const def = STEPS[step]!;
  return { trigger: "Design a fridge by Google", block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous: [], language: "en" };
}

const q = (text: string, claim: string | null = "food waste at home") => ({ kind: "question" as const, text, why: null, ...(claim ? { meta: { claim } } : {}) });
const draft = (...options: GuideStep["options"]): GuideStep => ({ say: "Some of this rests on data and some on belief.", options });

const WASTE = q("Do you have data on households throwing food away, or is it a hunch?", "food waste at home");
const CAMERA = q("Has anyone tested whether the camera can tell what's inside?", "the camera telling what's inside");
const TYPING = q("Have you seen people give up on typing in what they have?", "typing in what they have");

/** A session at step 4, with suggestions from the simulated provider (two questions, then the option). */
async function atStep4() {
  const ctx = makeEngine();
  const product = ctx.store.createProduct("Fridge");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a fridge by Google", "A").session.id;
  for (let i = 0; i < 4; i++) ctx.engine.next(id);
  const step4 = (await ctx.engine.ensureSuggestions(id)).steps[4]!.suggestions!;
  const shape = evidenceShape(step4, "hypothesis")!;
  return { ...ctx, id, step4, shape };
}

describe("Evidence today shape (CHG-031)", () => {
  it("AC-01: the model gives one to three short questions, each with its claim", () => {
    expect(checkGuideStep(draft(WASTE), input()).options[0]!.meta).toEqual({ claim: "food waste at home" });
    expect(checkGuideStep(draft(WASTE, CAMERA, TYPING), input()).options).toHaveLength(3);
  });

  it("AC-06: rejects a proposal, more than three questions, a question with no claim label, a long question or a repeated claim", () => {
    const long = q("Is the claim that many households throw away forgotten food and struggle to decide what to cook and buy backed by data, such as research?");
    const proposal = { kind: "proposal" as const, text: "I'm assuming there's no data yet.", why: "Usually so." };
    const wrong = [
      draft(WASTE, proposal),
      draft(WASTE, CAMERA, TYPING, q("And this?", "this")),
      draft(q("Is that measured?", null)),
      draft(long),
      draft(WASTE, q("Any numbers on food waste?", "food waste at home")),
    ];
    for (const d of wrong) expect(() => checkGuideStep(d, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("the tip and prompt ask for questions with their claim and no fallback", () => {
    expect(STEPS[4]!.tip).toBe("Ask what backs each claim; if there's nothing, keep them as beliefs to check in one go.");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain('"meta.claim"');
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Only questions: no proposals and no fallbacks.");
  });
});

describe("Evidence today in a session (CHG-031)", () => {
  it("AC-01: the stored step ends with the single option, built in code", async () => {
    const { shape } = await atStep4();
    expect(shape.questions.map((s) => s.meta?.claim)).toEqual(["the problem itself", "how often it happens"]);
    expect(shape.noData).toMatchObject({ kind: "hypothesis", text: NO_DATA_OPTION, meta: { noData: true } });
  });

  it("AC-02: the option becomes one card naming every claim, with the stakeholder's answer", async () => {
    const { engine, id, shape } = await atStep4();
    engine.toggleTick(id, shape.noData.index);
    const cards = engine.addAnswer(id, "Agreed").cards.filter((c) => c.step === 4);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: "proposal", asked: noDataCardText(["the problem itself", "how often it happens"]), answer: "Agreed" });
    // The questions still open are covered by it.
    expect(() => engine.toggleTick(id, shape.questions[0]!.index)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("AC-03: a claim answered with data is left out of the card", async () => {
    const { engine, id, shape } = await atStep4();
    engine.toggleTick(id, shape.questions[0]!.index);
    engine.addAnswer(id, "We ran a survey last spring");
    engine.toggleTick(id, shape.noData.index);
    const cards = engine.addAnswer(id, "Right, nothing yet").cards.filter((c) => c.step === 4);
    expect(cards[1]!.asked).toBe(noDataCardText(["how often it happens"]));
  });

  it("AC-04: once every question has a card, the option is covered and cannot be ticked", async () => {
    const { engine, id, shape } = await atStep4();
    for (const question of shape.questions) {
      engine.toggleTick(id, question.index);
      engine.addAnswer(id, "Yes, we have numbers");
    }
    expect(() => engine.toggleTick(id, shape.noData.index)).toThrow(expect.objectContaining({ status: 409 }));
  });
});
