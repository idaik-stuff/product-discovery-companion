import { describe, expect, it } from "vitest";
import type { GuideStep, OptionPart, ProviderInput } from "../src/shared/types.ts";
import { STEPS } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT, THESIS_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { MAX_THESIS_WORDS, checkGuideStep, checkThesis, clarifyQuestionsOverlap, wordCount } from "../src/server/providers/types.ts";

/** CHG-036: step 0 axes, a concrete "why us" with competitors, a short thesis. Test names carry the spec's AC ids. */

const TRIGGER = "Design a fridge by Google";

function input(step: number, previous: ProviderInput["previous"] = []): ProviderInput {
  const def = STEPS[step]!;
  return { trigger: TRIGGER, block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous, language: "en" };
}

const q = (text: string, part?: OptionPart) => ({ kind: "question" as const, text, why: null, ...(part ? { part } : {}) });
const p = (text: string, why = "That is how this kind of request starts.", part?: OptionPart) => ({ kind: "proposal" as const, text, why, ...(part ? { part } : {}) });
const DONE = q("What do you need on the table to call this done: a business case, a prototype or a clear recommendation?");
const clarify = (first: string, second: string): GuideStep => ({
  say: "Two things could send us in different directions.",
  options: [q(first), p("I'm assuming the first reading."), q(second), p("I'm assuming the second reading."), DONE],
});

describe("step 0: two different ambiguities (CHG-036)", () => {
  it("AC-01: two questions sharing most of their words are invalid (the engine retries once, then Retry)", () => {
    const same = clarify("Do you mean the appliance itself, a smart layer on top of any fridge, or both?", "Is it the appliance itself, or a smart layer that works on any fridge?");
    expect(() => checkGuideStep(same, input(0))).toThrow(expect.objectContaining({ code: "invalid-output", message: expect.stringMatching(/almost the same thing/) }));
  });

  it("two questions on different axes pass, and the trigger's own words do not count as shared", () => {
    const apart = clarify("Do you mean the appliance itself, a smart layer on top of any fridge, or both?", "Is this a new product Google sells, or something added to Google Home people already have?");
    expect(checkGuideStep(apart, input(0)).options).toHaveLength(5);
    expect(clarifyQuestionsOverlap("Would Google make the fridge?", "Would Google partner on the fridge?", TRIGGER)).toBe(false);
    expect(clarifyQuestionsOverlap("A smart layer on any fridge?", "A smart layer or the appliance?", TRIGGER)).toBe(true);
  });

  it("the prompt names the allowed and the forbidden axes, and asks one question when they collapse", () => {
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Bring out the two ambiguities that most change the answer");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("new, or part of something that exists");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Never ask what a later step asks: who it is for");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("ask only one question");
    expect(GUIDE_STEP_SYSTEM_PROMPT).not.toContain("Usual axes: what kind of product or surface, who it is for");
  });

  it("the simulated step 0 never asks who it is for", async () => {
    const step = await new SimulatedProvider().guideStep(input(0), { model: "default", simulatedMode: "normal" });
    expect(step.options.map((o) => o.text).join(" ")).not.toMatch(/who it is for|for the people/i);
  });
});

describe("step 3: a concrete why us and well-known competitors (CHG-036)", () => {
  it("the prompt asks for concrete public assets and named competitors, never guessed", () => {
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("name its concrete public assets");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Samsung Family Hub");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("name none: never guess");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Public names of companies and products");
  });

  it("AC-07: public names pass, a number that was never said is still rejected", () => {
    const parts = (gap: string): GuideStep => ({
      say: "Here is the line of argument from the goal to the request.",
      options: [
        p("Households throw away food they forgot about.", "Waste is common at home.", "people"),
        p("Cameras and AI now recognise food reliably.", "That changed recently.", "now"),
        p(gap, "That is the market today.", "gap"),
        p("Gemini and Lens can already recognise food in a photo, and Google Home is already in many homes.", "Competitors do not have both.", "us"),
      ],
    });
    expect(checkGuideStep(parts("Samsung Family Hub shows what's inside, but only in one expensive appliance."), input(3)).options).toHaveLength(4);
    expect(() => checkGuideStep(parts("Samsung Family Hub sold 2 million units, but only in one expensive appliance."), input(3))).toThrow(/never said/);
  });
});

describe("the thesis in one breath (CHG-036)", () => {
  const confirmed = [
    { step: 3, stepName: "Rationale", asked: "Households throw away food they forgot about at the back of the fridge every single week.", answer: "Agreed", kind: "question" as const, part: "people" as const },
    { step: 3, stepName: "Rationale", asked: "Homes are now full of connected devices and cameras that can recognise what they see.", answer: "Agreed", kind: "question" as const, part: "now" as const },
    { step: 3, stepName: "Rationale", asked: "Today's smart fridges only show what is inside and never help decide what to cook.", answer: "Agreed", kind: "question" as const, part: "gap" as const },
  ];

  it("AC-05: a thesis of 31 words or more is invalid (the engine retries once)", () => {
    const long = `We believe ${"a Google fridge will bring Google into daily home life ".repeat(3).trim()}.`;
    expect(wordCount(long)).toBeGreaterThan(MAX_THESIS_WORDS);
    expect(() => checkThesis(long, input(3))).toThrow(expect.objectContaining({ code: "invalid-output", message: expect.stringMatching(/30 words/) }));
    const short = "We believe a Google fridge will bring Google into daily home life, because food gets wasted and Google's AI can already see and suggest.";
    expect(checkThesis(short, input(3))).toBe(short);
  });

  it("the prompt asks for about 25 words and the one or two reasons that carry the argument", () => {
    expect(THESIS_SYSTEM_PROMPT).toContain("About 25 words, never more than 30");
    expect(THESIS_SYSTEM_PROMPT).toContain("never list every part");
  });

  it("the simulated thesis stays within 30 words with long confirmed parts", async () => {
    const thesis = await new SimulatedProvider().writeThesis(input(3, confirmed), { model: "default", simulatedMode: "normal" });
    expect(wordCount(thesis)).toBeLessThanOrEqual(MAX_THESIS_WORDS);
    expect(thesis).toMatch(/^We believe/);
  });
});
