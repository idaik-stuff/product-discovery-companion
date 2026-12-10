import { describe, expect, it } from "vitest";
import type { GuideOption, GuideStep, ProviderInput } from "../src/shared/types.ts";
import { ECOSYSTEM_STEP, STEPS, TARGET_STEP, ecosystemShape, gridShape, modelPick } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT, buildUserPrompt } from "../src/server/providers/prompt.ts";
import { checkGuideStep } from "../src/server/providers/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-033: Ecosystem and Segments with no ratings; the model's pick with its why. Test names carry the spec's AC ids. */

const TRIGGER = "Design a fridge by Google";
const CRITERIA = { goal: "Moves less waste directly.", size: "Many households.", whyUs: "Fits the home assistant.", strength: "Felt every week.", learnSoon: "Easy to find this week." };

function input(step: number): ProviderInput {
  const def = STEPS[step]!;
  return { trigger: TRIGGER, block: "A", step: { id: def.id, name: def.name, purpose: def.purpose }, previous: [], language: "en" };
}

const player = (text: string, meta: GuideOption["meta"] = { criteria: CRITERIA }): GuideOption => ({ kind: "proposal", text, why: "They matter.", meta });
const question = (text: string): GuideOption => ({ kind: "question", text, why: null });
const draft = (...options: GuideOption[]): GuideStep => ({ say: "Several players touch this.", options });

const PLAYERS = [
  player("Households", { criteria: CRITERIA, pick: "model", wrongIf: "They do not feel the waste." }),
  player("Grocers", { criteria: CRITERIA, pick: "runner-up" }),
  player("Appliance makers"),
  question("Which player should we serve first?"),
];

const side = (dimension: string, segment: string) => ({ dimension, segment });
const cell = (a: string, b: string, extra: Partial<NonNullable<GuideOption["meta"]>> = {}, dims = ["How they plan meals", "Who they cook for"]): GuideOption =>
  player(`${a}, ${b}`, { cell: { primary: side(dims[0]!, a), secondary: side(dims[1]!, b) }, criteria: CRITERIA, ...extra });

describe("Ecosystem and Segments shape (CHG-033)", () => {
  it("AC-01, AC-02: a player draft has criteria lines on every player, one pick with what would make it wrong, one runner-up, no rating", () => {
    const out = checkGuideStep(draft(...PLAYERS), input(ECOSYSTEM_STEP));
    expect(ecosystemShape(out.options)!.players).toHaveLength(3);
    expect(modelPick(out.options)).toMatchObject({ pick: { text: "Households" }, runnerUp: { text: "Grocers" } });
    expect(out.options[0]!.meta).toEqual({ criteria: CRITERIA, pick: "model", wrongIf: "They do not feel the waste." });
    expect(JSON.stringify(out)).not.toMatch(/rating|reach/i);
  });

  it("AC-05: segments are 2×2 or 2×3 on two different dimensions", () => {
    const four = [cell("Plans", "Family", { pick: "model", wrongIf: "x" }), cell("Plans", "Self", { pick: "runner-up" }), cell("Improvises", "Family"), cell("Improvises", "Self"), question("Which segment first?")];
    expect(gridShape(checkGuideStep(draft(...four), input(TARGET_STEP)).options)!.cells.flat()).toHaveLength(4);
    const six = [...four.slice(0, 4), cell("Shops daily", "Family"), cell("Shops daily", "Self"), four[4]!];
    expect(gridShape(checkGuideStep(draft(...six), input(TARGET_STEP)).options)!.primary.segments).toHaveLength(3);
  });

  it("AC-08: rejects nine cells, the same dimension twice, a missing criterion line, no pick, a pick without its why, or a number not said", () => {
    const rows = ["A", "B", "C"];
    const nine = rows.flatMap((a) => rows.map((b, j) => cell(a, b, a === "A" && j === 0 ? { pick: "model", wrongIf: "x" } : a === "A" && j === 1 ? { pick: "runner-up" } : {})));
    const sameDims = [cell("Plans", "Often", { pick: "model", wrongIf: "x" }, ["How often", "How often"]), cell("Plans", "Rarely", { pick: "runner-up" }, ["How often", "How often"]), cell("Improvises", "Often", {}, ["How often", "How often"]), cell("Improvises", "Rarely", {}, ["How often", "How often"])];
    const noGoal = { ...CRITERIA, goal: "" };
    const wrong: [number, GuideOption[]][] = [
      [TARGET_STEP, [...nine, question("Which?")]],
      [TARGET_STEP, [...sameDims, question("Which?")]],
      [ECOSYSTEM_STEP, [player("Households", { criteria: noGoal, pick: "model", wrongIf: "x" }), PLAYERS[1]!, PLAYERS[2]!, PLAYERS[3]!]],
      [ECOSYSTEM_STEP, [player("Households"), PLAYERS[1]!, PLAYERS[2]!, PLAYERS[3]!]],
      [ECOSYSTEM_STEP, [player("Households", { criteria: CRITERIA, pick: "model" }), PLAYERS[1]!, PLAYERS[2]!, PLAYERS[3]!]],
      [ECOSYSTEM_STEP, [player("Households", { criteria: { ...CRITERIA, size: "About 40% of homes." }, pick: "model", wrongIf: "x" }), PLAYERS[1]!, PLAYERS[2]!, PLAYERS[3]!]],
    ];
    for (const [step, options] of wrong) expect(() => checkGuideStep(draft(...options), input(step))).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("the prompt asks for the five criteria and the pick; the tip says two dimensions without naming them", () => {
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain('"meta.criteria"');
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain('"runner-up"');
    expect(GUIDE_STEP_SYSTEM_PROMPT).not.toContain("meta.rating");
    expect(STEPS[TARGET_STEP]!.tip).toBe("We cut the player on two dimensions. Pick one segment; the others wait for a later round.");
  });
});

describe("Ecosystem and Segments in a session (CHG-033)", () => {
  async function atEcosystem() {
    const ctx = makeEngine();
    const id = ctx.engine.createSession(ctx.store.createProduct("Fridge").id, "Owner", TRIGGER, "A").session.id;
    while (ctx.engine.view(id).currentStep < ECOSYSTEM_STEP) ctx.engine.next(id);
    const options = (await ctx.engine.ensureSuggestions(id)).steps[ECOSYSTEM_STEP]!.suggestions!;
    return { ...ctx, id, options };
  }

  it("AC-07, AC-09: nothing is pre-ticked; the card keeps none of the criteria or the pick, and the next prompt holds none of it", async () => {
    const { engine, id, options } = await atEcosystem();
    expect(options.every((o) => o.state === "idle")).toBe(true);
    const pick = modelPick(options)!.pick;
    engine.toggleTick(id, pick.index);
    const card = engine.addAnswer(id, "Agreed").cards.at(-1)!;
    expect(card.meta ?? null).toBeNull();
    engine.next(id);
    const prompt = buildUserPrompt(engine.buildInput(id, TARGET_STEP));
    for (const word of [CRITERIA_WORD, "Could be wrong", "They do not feel this as a problem."]) expect(prompt).not.toContain(word);
  });

  it("AC-04: a player the PM writes is the chosen one; the proposed players are covered and the pick stays where it was", async () => {
    const { engine, id, options } = await atEcosystem();
    const v = engine.addAnswer(id, "Agreed", "Landlords who furnish flats");
    expect(v.cards.at(-1)).toMatchObject({ kind: "proposal", source: "own", asked: "Landlords who furnish flats" });
    expect(() => engine.toggleTick(id, options[0]!.index)).toThrow(expect.objectContaining({ status: 409 }));
    expect(modelPick(engine.view(id).steps[ECOSYSTEM_STEP]!.suggestions!)!.pick.index).toBe(modelPick(options)!.pick.index);
  });
});

/** A criteria word the simulated provider writes on every option. */
const CRITERIA_WORD = "Easy to find this week.";
