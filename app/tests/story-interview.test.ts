import { describe, expect, it } from "vitest";
import type { GuideOption, GuideStep, ProviderInput } from "../src/shared/types.ts";
import { PERSONA_STEP, STEPS, stepDef } from "../src/shared/steps.ts";
import { JUDGE_STORY_SYSTEM_PROMPT, USER_STEP_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError, type StoryJudgment, checkGuideStep, checkStoryJudgment } from "../src/server/providers/types.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-039: step 8 "Story", the story interview. Test names carry the spec's AC ids. */

const SIM = { model: "default", simulatedMode: "normal" as const };

/** The simulated Guide, with a story judgment that can be set or made to fail. */
class Judge extends SimulatedProvider {
  override readonly id = "judge" as "simulated";
  next: StoryJudgment | "fail" | null = null;
  inputs: ProviderInput[] = [];
  override async judgeStory(input: ProviderInput, options: ProviderCallOptions): Promise<StoryJudgment> {
    this.inputs.push(input);
    if (this.next === "fail") throw new ProviderError("unavailable", "down");
    return this.next ? checkStoryJudgment(this.next, input) : super.judgeStory(input, options);
  }
}

function setup() {
  const judge = new Judge();
  const ctx = makeEngine([judge]);
  ctx.settings.update({ provider: judge.id });
  const productId = ctx.store.createProduct("Fridge").id;
  const id = ctx.engine.createSession(productId, "Ana", "A smart fridge", "B").session.id;
  return { ...ctx, judge, id };
}

const story = (text: string, parts: { happened: string; steps: string; frictions: string; alternatives: string }): GuideOption => ({ kind: "proposal", text, why: "A typical case.", meta: { parts } });
const GOOD = story("Last Thursday I got home tired. I checked the shelves, then the boxes at the back, and found chicken past its date. I threw it away. We once tried a list.", {
  happened: "Last Thursday I got home tired",
  steps: "I checked the shelves, then the boxes at the back",
  frictions: "I threw it away",
  alternatives: "We once tried a list",
});
const input = (): ProviderInput => ({ trigger: "A smart fridge", block: "B", step: { id: PERSONA_STEP, name: "Story", purpose: "" }, previous: [], language: "en" });
const draft = (question: string, ...stories: GuideOption[]): GuideStep => ({ say: "Let's start with a real moment.", options: [{ kind: "question", text: question, why: null }, ...stories] });
const OPEN = "Tell me about the last time you found food you'd forgotten at the back of the fridge?";

describe("the story interview's draft (CHG-039)", () => {
  it("AC-01: step 8 is called Story, opens with 'Tell me about the last time', then three stories with their four parts", async () => {
    expect(stepDef(PERSONA_STEP).name).toBe("Story");
    const step = await new SimulatedProvider().guideStep({ ...input(), step: { id: PERSONA_STEP, name: "Story", purpose: STEPS.find((s) => s.id === PERSONA_STEP)!.purpose } }, SIM);
    expect(step.options[0]!.text.startsWith("Tell me about the last time")).toBe(true);
    expect(step.options.slice(1).every((o) => o.kind === "proposal" && o.meta?.parts)).toBe(true);
    expect(checkGuideStep(draft(OPEN, GOOD, GOOD_2(), GOOD_3()), input()).options).toHaveLength(4);
  });

  it("the opening is an invitation: it may end with a period, as the prompt's own example does (eval 2026-11-14)", () => {
    expect(() => checkGuideStep(draft("Tell me about the last time you found food you'd forgotten at the back of the fridge.", GOOD, GOOD_2(), GOOD_3()), input())).not.toThrow();
    expect(() => checkGuideStep(draft("Tell me about the last time you found food you'd forgotten at the back of the fridge", GOOD, GOOD_2(), GOOD_3()), input())).toThrow(/question mark/);
  });

  it("AC-02: an open question that does not start 'Tell me about the last time' is invalid", () => {
    expect(() => checkGuideStep(draft("Would you use an app that tracks your fridge?", GOOD, GOOD_2(), GOOD_3()), input())).toThrow(/Tell me about the last time/);
  });

  it("AC-03: a story with a part not in its text, a missing part, or not in the first person is invalid", () => {
    const notInText = story(GOOD.text, { ...GOOD.meta!.parts!, alternatives: "I bought a new fridge" });
    expect(() => checkGuideStep(draft(OPEN, notInText, GOOD_2(), GOOD_3()), input())).toThrow(/part is not in its text/);
    const missing = story(GOOD.text, { ...GOOD.meta!.parts!, steps: "" });
    expect(() => checkGuideStep(draft(OPEN, missing, GOOD_2(), GOOD_3()), input())).toThrow(/does not show its part/);
    // A story told about someone else (third person) is invalid: the user hears it as their own.
    const thirdPerson = story("Last Thursday she got home tired. She checked the shelves, then the boxes at the back. She threw it away. They once tried a list.", {
      happened: "Last Thursday she got home tired",
      steps: "She checked the shelves, then the boxes at the back",
      frictions: "She threw it away",
      alternatives: "They once tried a list",
    });
    expect(() => checkGuideStep(draft(OPEN, thirdPerson, GOOD_2(), GOOD_3()), input())).toThrow(/first person/);
    expect(() => checkGuideStep(draft(OPEN, GOOD, GOOD_2()), input())).toThrow(); // fewer than three stories
  });

  it("the prompts ask for the opening, first-person stories with their parts, and a judgment with follow-ups", () => {
    expect(USER_STEP_SYSTEM_PROMPT).toContain('The open question ALWAYS starts "Tell me about the last time"');
    expect(USER_STEP_SYSTEM_PROMPT).toContain("in the first person");
    expect(JUDGE_STORY_SYSTEM_PROMPT).toContain("one short open question");
  });
});

describe("after the user's answer (CHG-039)", () => {
  it("AC-04: the story is judged on its four parts, from the step 8 cards only, with a follow-up for each missing part", async () => {
    const ctx = setup();
    ctx.judge.next = { parts: { happened: true, steps: false, frictions: true, alternatives: false }, followUps: { steps: "What did you do first when you opened it? And after that?", alternatives: "Had you tried another way to keep track?" } };
    ctx.engine.addAnswer(ctx.id, "On Sunday I cleaned the fridge and found two yoghurts gone off. I felt bad and threw them out.", OPEN);
    await ctx.engine.settle();
    const check = ctx.engine.view(ctx.id).storyCheck!;
    expect(check.parts.happened).toEqual({ covered: true, by: "model" });
    expect(check.parts.steps).toEqual({ covered: false, by: "model" });
    expect(check.followUps).toEqual({ steps: "What did you do first when you opened it? And after that?", alternatives: "Had you tried another way to keep track?" });
    const judged = ctx.judge.inputs.at(-1)!.previous;
    expect(judged.map((p) => p.answer)).toEqual(["On Sunday I cleaned the fridge and found two yoghurts gone off. I felt bad and threw them out."]);
    expect(Object.keys(judged[0]!).sort()).toEqual(["answer", "asked", "kind", "step", "stepName"]);
  });

  it("AC-05, AC-06: the PM's mark wins and stays when the story is judged again with a new card", async () => {
    const ctx = setup();
    ctx.judge.next = { parts: { happened: true, steps: false, frictions: true, alternatives: false }, followUps: { steps: "And then?", alternatives: "Anything before?" } };
    ctx.engine.addAnswer(ctx.id, "On Sunday I found yoghurts gone off and threw them out.", OPEN);
    await ctx.engine.settle();
    expect(ctx.engine.setStoryPart(ctx.id, "steps", true).storyCheck!.parts.steps).toEqual({ covered: true, by: "pm" });
    ctx.judge.next = { parts: { happened: true, steps: false, frictions: false, alternatives: true }, followUps: { steps: "And then?", frictions: "What was hard?" } };
    ctx.engine.addAnswer(ctx.id, "Before, we tried a list on the door.", "Had you tried another way before?");
    await ctx.engine.settle();
    const check = ctx.engine.view(ctx.id).storyCheck!;
    expect(check.parts.steps).toEqual({ covered: true, by: "pm" });
    expect(check.parts.alternatives).toEqual({ covered: true, by: "model" });
    expect(ctx.judge.inputs).toHaveLength(2);
  });

  it("AC-07: a failed judgment shows its error; Retry judges again; the PM can still mark parts", async () => {
    const ctx = setup();
    ctx.judge.next = "fail";
    ctx.engine.addAnswer(ctx.id, "On Sunday I found yoghurts gone off.", OPEN);
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).storyCheck).toMatchObject({ error: "down", pending: false });
    expect(ctx.engine.setStoryPart(ctx.id, "frictions", true).storyCheck!.parts.frictions.covered).toBe(true);
    ctx.judge.next = null;
    const v = await ctx.engine.judgeStory(ctx.id);
    expect(v.storyCheck!.error).toBeNull();
    expect(v.storyCheck!.parts.happened.by).toBe("model");
    expect(v.storyCheck!.parts.frictions).toEqual({ covered: true, by: "pm" });
  });

  it("removing the last step 8 card clears the check", async () => {
    const ctx = setup();
    const card = ctx.engine.addAnswer(ctx.id, "On Sunday I found yoghurts gone off.", OPEN).cards[0]!;
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).storyCheck).not.toBeNull();
    ctx.engine.removeCard(ctx.id, card.id);
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).storyCheck).toBeNull();
  });

  it("the judgment check: a boolean per part and a question for each missing one, numbers guarded", () => {
    expect(() => checkStoryJudgment({ parts: { happened: true, steps: true, frictions: true }, followUps: {} }, input())).toThrow(/alternatives/);
    expect(() => checkStoryJudgment({ parts: { happened: true, steps: false, frictions: true, alternatives: true }, followUps: {} }, input())).toThrow(/follow-up/);
    expect(() => checkStoryJudgment({ parts: { happened: true, steps: false, frictions: true, alternatives: true }, followUps: { steps: "Did it take 3 hours?" } }, input())).toThrow(/never said/);
    expect(checkStoryJudgment({ parts: { happened: true, steps: true, frictions: true, alternatives: true }, followUps: { steps: "ignored?" } }, input()).followUps).toEqual({});
  });
});

function GOOD_2(): GuideOption {
  return story("On Saturday my partner did the big shop while I bought milk. That evening we found two of everything, then pushed the old things back. Half of it went off. We had tried a shared app.", {
    happened: "On Saturday my partner did the big shop",
    steps: "then pushed the old things back",
    frictions: "Half of it went off",
    alternatives: "We had tried a shared app",
  });
}

function GOOD_3(): GuideOption {
  return story("After lunch on Sunday I boxed the leftovers and put them at the back. On Wednesday I cooked again, then found the boxes on Friday and had to throw them out. I used to write dates on the lids.", {
    happened: "After lunch on Sunday I boxed the leftovers",
    steps: "On Wednesday I cooked again",
    frictions: "had to throw them out",
    alternatives: "I used to write dates on the lids",
  });
}
