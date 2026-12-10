import { afterEach, describe, expect, it, vi } from "vitest";
import type { GuideStep, ProviderInput } from "../src/shared/types.ts";
import { STEPS, clarifyRounds } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT, buildUserPrompt } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { checkGuideStep } from "../src/server/providers/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-044: Clarify the request in two rounds. Test names carry the spec's AC ids. */

async function atStep0() {
  const ctx = makeEngine();
  const product = ctx.store.createProduct("Fridge");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a fridge by Google", "A").session.id;
  await ctx.engine.ensureSuggestions(id);
  return { ...ctx, id };
}

const step0 = (v: { steps: { suggestions: { index: number; kind: string; text: string; state: string; meta?: { round?: number } | null }[] | null }[] }) => v.steps[0]!.suggestions!;
const round2Of = (v: Parameters<typeof step0>[0]) => step0(v).filter((s) => s.meta?.round === 2);

afterEach(() => vi.restoreAllMocks());

describe("Clarify in two rounds (CHG-044)", () => {
  it("AC-01: round 1 is one or two pairs and the closing question, and no round 2 yet", async () => {
    const { engine, id } = await atStep0();
    const rounds = clarifyRounds(step0(engine.view(id)), "hypothesis")!;
    expect(rounds.round1).toHaveLength(2);
    expect(rounds.round2).toHaveLength(0);
    expect(rounds.closing.text).toContain("call this done");
  });

  it("AC-02, AC-03: the first card marks the other candidate not used and writes round 2 once, with the card in the input; round 1 does not change", async () => {
    const guide = vi.spyOn(SimulatedProvider.prototype, "guideStep");
    const { engine, id } = await atStep0();
    const before = step0(engine.view(id)).map((s) => s.text);
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "The appliance");
    expect(() => engine.toggleTick(id, 2)).toThrow(expect.objectContaining({ status: 409 })); // the other candidate is not used
    const v = await engine.ensureSuggestions(id);
    const round2 = round2Of(v);
    expect(round2.map((s) => s.kind)).toEqual(["question", "hypothesis", "question", "hypothesis"]);
    expect(step0(v).slice(0, 5).map((s) => s.text)).toEqual(before);
    const input = guide.mock.calls.at(-1)![0] as ProviderInput;
    expect(input.clarifyRound).toBe(2);
    expect(input.previous.map((p) => p.answer)).toContain("The appliance");
    await engine.ensureSuggestions(id);
    expect(guide.mock.calls.filter((c) => (c[0] as ProviderInput).clarifyRound === 2)).toHaveLength(1);
  });

  it("AC-04: both round 2 candidates can be used, and there is no round 3", async () => {
    const { engine, id } = await atStep0();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "The appliance");
    const [q1, , q2] = round2Of(await engine.ensureSuggestions(id));
    engine.toggleTick(id, q1!.index);
    engine.addAnswer(id, "A partner builds it");
    engine.toggleTick(id, q2!.index);
    engine.addAnswer(id, "It stands alone");
    const v = await engine.ensureSuggestions(id);
    expect(v.cards.filter((c) => c.step === 0)).toHaveLength(3);
    expect(step0(v)).toHaveLength(9);
  });

  it("AC-05: answering the closing question first does not start round 2", async () => {
    const { engine, id } = await atStep0();
    engine.toggleTick(id, 4);
    engine.addAnswer(id, "A business case");
    const v = await engine.ensureSuggestions(id);
    expect(round2Of(v)).toHaveLength(0);
    expect(step0(v)[0]!.state).toBe("idle");
    expect(engine.toggleTick(id, 2).steps[0]!.suggestions![2]!.state).toBe("asking"); // round 1 is still open
  });

  it("AC-06: with round 2 unused, removing the round 1 card drops round 2; the next round 1 card writes it again", async () => {
    const guide = vi.spyOn(SimulatedProvider.prototype, "guideStep");
    const { engine, id } = await atStep0();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "The appliance");
    await engine.ensureSuggestions(id);
    let v = engine.unpick(id, 0);
    expect(round2Of(v)).toHaveLength(0);
    expect(step0(v).every((s) => s.state === "idle")).toBe(true);
    engine.toggleTick(id, 2);
    engine.addAnswer(id, "Added to Google Home");
    v = await engine.ensureSuggestions(id);
    expect(round2Of(v)).toHaveLength(4);
    expect((guide.mock.calls.at(-1)![0] as ProviderInput).previous.map((p) => p.answer)).toEqual(["Added to Google Home"]);
  });

  it("AC-06: with round 2 unused, an edited round 1 answer writes round 2 again from it", async () => {
    const guide = vi.spyOn(SimulatedProvider.prototype, "guideStep");
    const { engine, id } = await atStep0();
    engine.toggleTick(id, 0);
    const card = engine.addAnswer(id, "The appliance").cards[0]!;
    await engine.ensureSuggestions(id);
    expect(round2Of(engine.editCard(id, card.id, card.asked, "A smart layer"))).toHaveLength(0);
    const v = await engine.ensureSuggestions(id);
    expect(round2Of(v)).toHaveLength(4);
    expect((guide.mock.calls.at(-1)![0] as ProviderInput).previous.map((p) => p.answer)).toEqual(["A smart layer"]);
  });

  it("AC-07: with a round 2 card, the round 1 card cannot be removed, only edited, and round 2 stays", async () => {
    const { engine, id } = await atStep0();
    engine.toggleTick(id, 0);
    const card = engine.addAnswer(id, "The appliance").cards[0]!;
    const [q1] = round2Of(await engine.ensureSuggestions(id));
    engine.toggleTick(id, q1!.index);
    engine.addAnswer(id, "A partner builds it");
    expect(() => engine.removeCard(id, card.id)).toThrow(expect.objectContaining({ status: 409, message: expect.stringMatching(/round 2/) }));
    expect(() => engine.unpick(id, 0)).toThrow(expect.objectContaining({ status: 409 }));
    const v = engine.editCard(id, card.id, card.asked, "The appliance, premium first");
    expect(round2Of(v)).toHaveLength(4);
    expect(v.cards.filter((c) => c.step === 0)).toHaveLength(2);
  });

  it("a round 2 card can be removed, and round 2 stays", async () => {
    const { engine, id } = await atStep0();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "The appliance");
    const [q1] = round2Of(await engine.ensureSuggestions(id));
    engine.toggleTick(id, q1!.index);
    const card = engine.addAnswer(id, "A partner builds it").cards.at(-1)!;
    const v = engine.removeCard(id, card.id);
    expect(round2Of(v)).toHaveLength(4);
    expect(round2Of(v).every((s) => s.state === "idle")).toBe(true);
  });

  it("AC-09: a failed round 2 shows the error with Retry; round 1 and its card stay", async () => {
    const { engine, settings, id } = await atStep0();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "The appliance");
    settings.update({ simulatedMode: "fail" });
    let v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.error).toMatchObject({ code: "unavailable" });
    expect(step0(v)).toHaveLength(5);
    expect(v.cards).toHaveLength(1);
    settings.update({ simulatedMode: "normal" });
    v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.error).toBeNull();
    expect(round2Of(v)).toHaveLength(4);
  });
});

describe("round 2 checks and prompt (CHG-044)", () => {
  const def = STEPS[0]!;
  const input = (asked: string): ProviderInput => ({
    trigger: "Design a fridge by Google",
    block: "A",
    step: { id: def.id, name: def.name, purpose: def.purpose },
    previous: [{ step: 0, stepName: def.name, asked, answer: "The appliance", kind: "question" }],
    language: "en",
    clarifyRound: 2,
  });
  const q = (text: string) => ({ kind: "question" as const, text, why: null });
  const p = (text: string) => ({ kind: "proposal" as const, text, why: "That is the usual way in." });
  const draft = (...options: GuideStep["options"]): GuideStep => ({ say: "With that settled, one more thing changes what we build.", options });
  const FIRST = "Do you mean the fridge appliance itself, a smart layer on top of any fridge, or both?";

  it("one or two pairs and nothing else pass", () => {
    expect(checkGuideStep(draft(q("Would Google build it, or a partner?"), p("I'm assuming a partner builds it.")), input(FIRST)).options).toHaveLength(2);
    expect(() => checkGuideStep(draft(q("Would Google build it, or a partner?"), p("I'm assuming a partner builds it."), q("What do you need to call this done?")), input(FIRST))).toThrow(/round 2/);
  });

  it("AC-08: a round 2 question that asks again what step 0 asked is invalid (retried once, then Retry)", () => {
    const again = draft(q("Is it the fridge appliance itself, or a smart layer on top of any fridge?"), p("I'm assuming the appliance."));
    expect(() => checkGuideStep(again, input(FIRST))).toThrow(expect.objectContaining({ code: "invalid-output", message: expect.stringMatching(/asks again/) }));
  });

  it("the prompt and the request tell the Guide about round 2", () => {
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Second round");
    expect(buildUserPrompt(input(FIRST))).toContain("Clarify round 2");
    expect(buildUserPrompt({ ...input(FIRST), clarifyRound: undefined })).not.toContain("Clarify round 2");
  });
});
