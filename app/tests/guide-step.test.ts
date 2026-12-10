import { describe, expect, it } from "vitest";
import type { GuideStep, ProviderInput } from "../src/shared/types.ts";
import { STEPS } from "../src/shared/steps.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { unsaidNumbers } from "../src/server/providers/number-guard.ts";
import { GUIDE_STEP_SYSTEM_PROMPT, GUIDE_SYSTEM_PROMPT, buildUserPrompt } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type ProviderCallOptions, ProviderError, checkGuideStep } from "../src/server/providers/types.ts";
import { RecordingProvider, legacyCard, makeEngine } from "./helpers.ts";

/** CHG-006a: Block A step shape. Test names carry the spec's AC ids. */

const TRIGGER = "We want a car park for our new mall";

function input(step: number, previous: ProviderInput["previous"] = [], trigger = TRIGGER): ProviderInput {
  const def = STEPS[step]!;
  return { trigger, block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous, language: "en" };
}

const proposal = (text: string, why = "Malls usually live on repeat visits.") => ({ kind: "proposal" as const, text, why });
const question = (text: string) => ({ kind: "question" as const, text, why: null });

const valid = (): GuideStep => ({
  say: "A car park can serve the mall in different ways. Let's see which one you mean.",
  options: [proposal("More visits and longer stays in the shops."), proposal("Income from the car park itself."), question("By when does it need to pay off?")],
});

/** A provider whose Block A drafts come from a queue per step: a GuideStep, or an error to throw. */
class ScriptedProvider extends RecordingProvider {
  readonly script = new Map<number, (GuideStep | ProviderError)[]>();
  readonly guideCalls = new Map<number, number>();

  constructor(id = "scripted") {
    super(id);
  }

  plan(step: number, ...drafts: (GuideStep | ProviderError)[]): void {
    this.script.set(step, drafts);
  }

  callsFor(step: number): number {
    return this.guideCalls.get(step) ?? 0;
  }

  override async guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep> {
    this.guideCalls.set(input.step.id, this.callsFor(input.step.id) + 1);
    this.calls.push({ input, options });
    const next = this.script.get(input.step.id)?.shift() ?? valid();
    if (next instanceof ProviderError) throw next;
    return next;
  }
}

function scriptedSession(entry: "A" | "B" = "A") {
  const scripted = new ScriptedProvider();
  const ctx = makeEngine([scripted]);
  ctx.settings.update({ provider: scripted.id });
  const product = ctx.store.createProduct("Mall");
  const id = ctx.engine.createSession(product.id, "Mall owner", TRIGGER, entry).session.id;
  return { ...ctx, scripted, id };
}

describe("checkGuideStep (CHG-006a)", () => {
  it("accepts a paragraph with three to six options and trims them", () => {
    const out = checkGuideStep({ ...valid(), say: `  ${valid().say}  ` }, input(5));
    expect(out.say).toBe(valid().say);
    expect(out.options).toHaveLength(3);
    const six = { ...valid(), options: [...valid().options, question("Who asked for it?"), question("For when?"), question("Where?")] };
    expect(checkGuideStep(six, input(5)).options).toHaveLength(6);
  });

  it("keeps Block A paragraphs short but lets the step 12 playback run longer", () => {
    expect(checkGuideStep({ ...valid(), say: "a".repeat(260) }, input(5)).say).toHaveLength(260);
    expect(() => checkGuideStep({ ...valid(), say: "a".repeat(300) }, input(5))).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it.each([
    ["an empty paragraph", { ...valid(), say: "  " }],
    ["a Block A paragraph over 260 characters", { ...valid(), say: "a".repeat(261) }],
    ["fewer than three options", { ...valid(), options: valid().options.slice(0, 2) }],
    ["more than six options", { ...valid(), options: [...valid().options, ...valid().options.map((o) => ({ ...o, text: `${o.text} again` })), question("And?")] }],
    ["an empty option", { ...valid(), options: [...valid().options.slice(0, 2), question("  ")] }],
    ["two identical options", { ...valid(), options: [...valid().options.slice(0, 2), proposal("More visits and longer stays in the shops.")] }],
    ["a proposal without a reason", { ...valid(), options: [...valid().options.slice(1), { kind: "proposal", text: "Keeping tenants.", why: " " }] }],
    ["a question without a question mark", { ...valid(), options: [...valid().options.slice(0, 2), question("Tell me about timing")] }],
    ["an option with an unknown kind", { ...valid(), options: [...valid().options.slice(0, 2), { kind: "idea", text: "x", why: null }] }],
  ])("rejects %s as invalid output", (_name, draft) => {
    expect(() => checkGuideStep(draft, input(5))).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("CHG-031: Evidence today (step 4) takes questions with their claim, never a proposal", () => {
    expect(() => checkGuideStep(valid(), input(4))).toThrow(expect.objectContaining({ code: "invalid-output" }));
    const unlabelled = { say: "Which of these is measured?", options: [question("Is that measured?"), question("Who says so?"), question("Since when?")] };
    expect(() => checkGuideStep(unlabelled, input(4))).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("AC-13 (number guard): rejects a number that was never said, in the paragraph, an option or a reason", () => {
    const withNumber = (patch: Partial<GuideStep>) => () => checkGuideStep({ ...valid(), ...patch }, input(5));
    expect(withNumber({ say: "Malls lose 30% of visitors to parking." })).toThrow(expect.objectContaining({ code: "invalid-output" }));
    expect(withNumber({ options: [proposal("Add 500 spaces."), ...valid().options.slice(1)] })).toThrow(/never said \(500\)/);
    expect(withNumber({ options: [proposal("Grow visits.", "Thousands of people drive there."), ...valid().options.slice(1)] })).toThrow(/Thousands/);
  });

  it("AC-13 (number guard): allows numbers from the trigger or the cards, and small number words", () => {
    const said = input(5, [{ step: 0, stepName: "Clarify the request", asked: "How big?", answer: "About 1,200 spaces over 2 floors", kind: "question" }], "A car park for 3 malls");
    const draft = { ...valid(), say: "With 1200 spaces on 2 floors across 3 malls, two or three goals are possible." };
    expect(checkGuideStep(draft, said).say).toContain("1200");
  });
});

describe("number guard", () => {
  it("finds digits, percentages and big number words that were not said", () => {
    expect(unsaidNumbers("Grow 20% in 2 years, reaching millions", "two years")).toEqual(["20", "2", "millions"]);
    expect(unsaidNumbers("one or two options", "")).toEqual([]);
    expect(unsaidNumbers("a million visitors", "a million people")).toEqual([]);
    expect(unsaidNumbers("1,000 cars", "1000 cars")).toEqual([]);
    expect(unsaidNumbers("2.5 hours", "2.5 hours")).toEqual([]);
  });
});

describe("Claude Code provider guideStep (CHG-006a)", () => {
  function fakeRunner(structured: unknown) {
    const requests: RunRequest[] = [];
    const runner: ProcessRunner = async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ type: "result", is_error: false, result: "", structured_output: structured }), stderr: "" };
    };
    return { runner, requests };
  }

  it("sends the Block A prompt and schema, and returns the checked draft", async () => {
    const { runner, requests } = fakeRunner(valid());
    const out = await new ClaudeCodeProvider(runner, "claude", 1000, { PATH: "/bin" }).guideStep(input(5), { model: "haiku", simulatedMode: "normal" });
    expect(out).toEqual(valid());
    const args = requests[0]!.args;
    expect(args[args.indexOf("--system-prompt") + 1]).toBe(GUIDE_STEP_SYSTEM_PROMPT);
    const schema = JSON.parse(args[args.indexOf("--json-schema") + 1]!) as { properties: { options: { minItems: number; maxItems: number } } };
    expect(schema.properties.options).toMatchObject({ minItems: 1, maxItems: 12 }); // CHG-029: Prioritize may have twelve (ten rows, the top pain, a question); code holds each step to its own count
  });

  it("rejects an invalid draft from the model", async () => {
    const { runner } = fakeRunner({ say: "Malls lose 30% of visitors.", options: valid().options });
    await expect(new ClaudeCodeProvider(runner, "claude", 1000, { PATH: "/bin" }).guideStep(input(5), { model: "haiku", simulatedMode: "normal" })).rejects.toMatchObject({
      code: "invalid-output",
    });
  });

  it("the Block B prompt no longer carries Block A rules", () => {
    expect(GUIDE_SYSTEM_PROMPT).not.toContain("Block A (decision-maker)");
    expect(GUIDE_SYSTEM_PROMPT).not.toContain("Suspected pains");
  });
});

describe("Simulated provider guideStep (CHG-006a)", () => {
  it("passes validation on every block A step, with questions and their claims in step 4", async () => {
    const p = new SimulatedProvider();
    for (let step = 0; step <= 8; step++) {
      const out = await p.guideStep(input(step), { model: "default", simulatedMode: "normal" });
      if (step === 4) expect(out.options.map((o) => [o.kind, !!o.meta?.claim])).toEqual([["question", true], ["question", true]]);
      else expect(out.options.length).toBeGreaterThanOrEqual(3);
    }
  });

});

describe("provider input (CHG-032)", () => {
  it("AC-11, AC-12 (CHG-032): the prompt shows every card as question and answer, never who said it", () => {
    const prompt = buildUserPrompt(
      input(5, [
        { step: 2, stepName: "Business goal", asked: "Income from the car park.", answer: "No, it's about weekend visits", kind: "proposal" },
        { step: 2, stepName: "Business goal", asked: "What else matters?", answer: "Protecting the neighbors' streets", kind: "question" },
      ]),
    );
    expect(prompt).toContain("[Step 2: Business goal] Question: Income from the car park.\n  Answer: No, it's about weekend visits");
    expect(prompt).toContain("[Step 2: Business goal] Question: What else matters?\n  Answer: Protecting the neighbors' streets");
    for (const word of ["The PM proposed", "Asked:", "assumption", "No answer"]) expect(prompt).not.toContain(word);
  });
});

describe("session engine, block A step shape (CHG-006a)", () => {
  async function onStep2() {
    const ctx = scriptedSession();
    ctx.engine.next(ctx.id);
    ctx.engine.next(ctx.id);
    await ctx.engine.ensureSuggestions(ctx.id);
    return ctx;
  }

  it("AC-01: stores the paragraph and the options with their reasons", async () => {
    const { engine, id } = await onStep2();
    const step = engine.view(id).steps[2]!;
    expect(step.say).toBe(valid().say);
    expect(step.suggestions!.map((s) => [s.kind, s.text, s.why])).toEqual([
      ["hypothesis", "More visits and longer stays in the shops.", "Malls usually live on repeat visits."],
      ["hypothesis", "Income from the car park itself.", "Malls usually live on repeat visits."],
      ["question", "By when does it need to pay off?", null],
    ]);
  });

  it("AC-02, AC-03: an answered proposal is a proposal card with the stakeholder's words", async () => {
    const { engine, id } = await onStep2();
    engine.toggleTick(id, 0);
    let v = engine.addAnswer(id, "Agreed");
    expect(v.cards[0]).toMatchObject({ asked: "More visits and longer stays in the shops.", answer: "Agreed", kind: "proposal" });
    engine.toggleTick(id, 1);
    v = engine.addAnswer(id, "No, it's about weekend visits");
    expect(v.cards[1]).toMatchObject({ answer: "No, it's about weekend visits", kind: "proposal" });
  });

  it("an own text added with an answer is a question when it ends with '?', a statement otherwise", async () => {
    const { engine, id } = await onStep2();
    engine.addAnswer(id, "Yes", "Is it for visitors?");
    const v = engine.addAnswer(id, "Agreed", "It is for visitors");
    expect(v.cards.map((c) => c.kind)).toEqual(["question", "proposal"]);
  });

  it("AC-05 (CHG-032): every card needs an answer, a proposal too, and an edit cannot empty it", async () => {
    const { engine, id } = await onStep2();
    engine.toggleTick(id, 0);
    expect(() => engine.addAnswer(id, "  ")).toThrow(EngineError);
    const p = engine.addAnswer(id, "Agreed").cards[0]!;
    expect(() => engine.editCard(id, p.id, p.asked, "")).toThrow(EngineError);
  });

  it("AC-09: options never ticked do not reach the tree", async () => {
    const { engine, id } = await onStep2();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Agreed");
    const v = engine.next(id);
    expect(v.cards.map((c) => c.asked)).toEqual(["More visits and longer stays in the shops."]);
  });

  it("AC-11, AC-12 (CHG-032): the next step's input carries each card's question and answer", async () => {
    const { engine, id, scripted } = await onStep2();
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "No, weekends are what matter");
    engine.toggleTick(id, 1);
    engine.addAnswer(id, "Agreed");
    engine.next(id);
    await engine.ensureSuggestions(id);
    const call = scripted.calls.filter((c) => c.input.step.id === 3).at(-1)!;
    expect(call.input.previous.map((p) => [p.asked, p.answer])).toEqual([
      ["More visits and longer stays in the shops.", "No, weekends are what matter"],
      ["Income from the car park itself.", "Agreed"],
    ]);
  });

  it("AC-13: invalid output twice in a row shows the error with Retry", async () => {
    const { engine, id, scripted } = scriptedSession();
    const bad = () => new ProviderError("invalid-output", "The draft states a number that was never said (30).");
    scripted.plan(0, bad(), bad());
    const v = await engine.ensureSuggestions(id);
    expect(scripted.callsFor(0)).toBe(2);
    expect(v.steps[0]!.suggestions).toBeNull();
    expect(v.steps[0]!.error?.code).toBe("invalid-output");
  });

  it("AC-14: invalid output once, then valid output, is retried silently", async () => {
    const { engine, id, scripted } = scriptedSession();
    scripted.plan(0, new ProviderError("invalid-output", "bad"), valid());
    const v = await engine.ensureSuggestions(id);
    expect(scripted.callsFor(0)).toBe(2);
    expect(v.steps[0]!.error).toBeNull();
    expect(v.steps[0]!.suggestions).toHaveLength(3);
  });

  it("timeouts and unavailable errors are not retried", async () => {
    const { engine, id, scripted } = scriptedSession();
    scripted.plan(0, new ProviderError("unavailable", "down"));
    const v = await engine.ensureSuggestions(id);
    expect(scripted.callsFor(0)).toBe(1);
    expect(v.steps[0]!.error?.code).toBe("unavailable");
  });

  // CHG-029: Block B isolation and its new shape are covered in product-sense.test.ts.

  it("a recalculated step loses its old paragraph with its options", async () => {
    const { engine, id } = scriptedSession();
    const card = engine.addAnswer(id, "A car park", "What kind?").cards[0]!;
    engine.next(id);
    await engine.ensureSuggestions(id);
    expect(engine.view(id).steps[1]!.say).toBe(valid().say);
    const v = engine.editCard(id, card.id, card.asked, "A digital service");
    expect(v.steps[1]!.suggestions).toBeNull();
    expect(v.steps[1]!.say).toBeNull();
  });

  it("AC-04 (CHG-032): there is no assumptions endpoint; the tick limit still holds", async () => {
    const { buildServer } = await import("../src/server/server.ts");
    const app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
    try {
      const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "P" } })).json() as { id: string };
      const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "O", trigger: "T", entryBlock: "A" } })).json() as {
        session: { id: string };
      };
      const id = s.session.id;
      await app.inject({ method: "POST", url: `/api/sessions/${id}/suggestions` });
      expect((await app.inject({ method: "POST", url: `/api/sessions/${id}/ticks`, payload: { index: 5 } })).statusCode).toBe(404); // valid index, no such option
      expect((await app.inject({ method: "POST", url: `/api/sessions/${id}/ticks`, payload: { index: 10 } })).statusCode).toBe(400); // CHG-020: up to 9 options with fallbacks and the thesis
      expect((await app.inject({ method: "POST", url: `/api/sessions/${id}/assumptions`, payload: { ownStatement: "Weekends matter most" } })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
