import { describe, expect, it } from "vitest";
import { EngineError } from "../src/server/engine/session-engine.ts";
import type { ProviderCallOptions } from "../src/server/providers/types.ts";
import { ProviderError } from "../src/server/providers/types.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** A provider whose spelling fixes come from a fixed table; records what it was asked. */
class SpellingProvider extends RecordingProvider {
  readonly spellingCalls: string[][] = [];
  fail = false;
  delayMs = 0;

  constructor(private readonly table: Record<string, string>) {
    super("speller");
  }

  async fixSpelling(texts: string[], _options: ProviderCallOptions): Promise<string[]> {
    this.spellingCalls.push(texts);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.fail) throw new ProviderError("unavailable", "down");
    return texts.map((t) => this.table[t] ?? t);
  }
}

function setup(table: Record<string, string>) {
  const speller = new SpellingProvider(table);
  const ctx = makeEngine([speller]);
  ctx.settings.update({ provider: "speller" });
  const product = ctx.store.createProduct("P");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a parking solution", "A").session.id;
  return { ...ctx, speller, id };
}

describe("spelling fixes (CHG-004)", () => {
  it("AC-01, AC-07: the card appears as typed, then gets the fix with the tag; the typed text is kept", async () => {
    const { engine, id, speller } = setup({
      "We wnat to make mony with the land": "We want to make money with the land",
      "Physcal or digitl?": "Physical or digital?",
    });
    const first = engine.addAnswer(id, "We wnat to make mony with the land", "Physcal or digitl?");
    expect(first.cards[0]).toMatchObject({ answer: "We wnat to make mony with the land", spelling: "pending" });
    await engine.settle();
    const card = engine.view(id).cards[0]!;
    expect(card).toMatchObject({
      asked: "Physical or digital?",
      answer: "We want to make money with the land",
      spelling: "fixed",
      original: { asked: "Physcal or digitl?", answer: "We wnat to make mony with the land" },
    });
    expect(speller.spellingCalls).toEqual([["Physcal or digitl?", "We wnat to make mony with the land"]]);
  });

  it("does not send a suggested question for spelling, only the answer", async () => {
    const { engine, id, speller } = setup({});
    await engine.ensureSuggestions(id);
    engine.toggleTick(id, 0);
    engine.addAnswer(id, "Both");
    await engine.settle();
    expect(speller.spellingCalls).toEqual([["Both"]]);
  });

  it("AC-03: text without mistakes is stored exactly as typed, with no tag", async () => {
    const { engine, id } = setup({});
    engine.addAnswer(id, "Gonna ask Ikea's PM, 20 min tops", "Who?");
    await engine.settle();
    expect(engine.view(id).cards[0]).toMatchObject({ answer: "Gonna ask Ikea's PM, 20 min tops", spelling: null, original: null });
  });

  it("AC-04: a 'fix' that changes words is rejected by the safety check", async () => {
    const { engine, id } = setup({ "We want to make money": "We want to lose money", "Queremos el terreno de alado": "Queremos el terreno al lado" });
    engine.addAnswer(id, "We want to make money", "Why?");
    engine.next(id);
    engine.addAnswer(id, "Queremos el terreno de alado", "¿Dónde?");
    await engine.settle();
    expect(engine.view(id).cards.map((c) => [c.answer, c.spelling])).toEqual([
      ["We want to make money", null],
      ["Queremos el terreno de alado", null],
    ]);
  });

  it("AC-05: undo puts back exactly what was typed and removes the tag", async () => {
    const { engine, id } = setup({ "the car park is to far": "the car park is too far" });
    const cardId = engine.addAnswer(id, "the car park is to far", "Why not?").cards[0]!.id;
    await engine.settle();
    const v = engine.undoSpelling(id, cardId);
    expect(v.cards[0]).toMatchObject({ answer: "the car park is to far", spelling: null, original: null });
    expect(() => engine.undoSpelling(id, cardId)).toThrow(EngineError);
  });

  it("AC-06: when the check fails, the card stays as typed and the next step still opens", async () => {
    const { engine, id, speller } = setup({});
    speller.fail = true;
    engine.addAnswer(id, "We wnat it", "Why?");
    await engine.settle();
    expect(engine.view(id).cards[0]).toMatchObject({ answer: "We wnat it", spelling: null });
    engine.next(id);
    const v = await engine.ensureSuggestions(id);
    expect(v.steps[1]!.suggestions).not.toBeNull();
  });

  it("the next step is made from the corrected text once the check is done", async () => {
    const { engine, id, speller } = setup({ "We wnat parking": "We want parking" });
    engine.addAnswer(id, "We wnat parking", "What for?");
    await engine.settle();
    engine.next(id);
    await engine.ensureSuggestions(id);
    const lastForStep1 = speller.calls.filter((c) => c.input.step.id === 1).at(-1)!;
    expect(lastForStep1.input.previous[0]!.answer).toBe("We want parking");
  });

  it("CHG-021 AC-04: Next while the check is pending makes the next step with the new card in it", async () => {
    const { engine, id, speller } = setup({ "We wnat parking": "We want parking" });
    speller.delayMs = 30;
    engine.addAnswer(id, "We wnat parking", "What for?");
    engine.next(id); // before the spelling check ends
    await engine.ensureSuggestions(id);
    const forStep1 = speller.calls.filter((c) => c.input.step.id === 1);
    expect(forStep1).toHaveLength(1);
    expect(forStep1[0]!.input.previous.map((p) => p.asked)).toEqual(["What for?"]);
    await engine.settle();
  });

  it("drops a late fix if the PM edited the card meanwhile", async () => {
    const { engine, id, speller } = setup({ "teh first": "the first" });
    speller.delayMs = 30;
    const cardId = engine.addAnswer(id, "teh first", "Q?").cards[0]!.id;
    speller.delayMs = 0;
    engine.editCard(id, cardId, "Q?", "Something else entirely");
    await engine.settle();
    expect(engine.view(id).cards[0]).toMatchObject({ answer: "Something else entirely", spelling: null });
  });

  it("an edit checks only the changed text, and editing clears an earlier fix", async () => {
    const { engine, id, speller } = setup({ "to far": "too far", "steel to far": "still too far" });
    const cardId = engine.addAnswer(id, "to far", "Where?").cards[0]!.id;
    await engine.settle();
    expect(engine.view(id).cards[0]!.spelling).toBe("fixed");
    speller.spellingCalls.length = 0;
    engine.editCard(id, cardId, "Where?", "steel to far");
    await engine.settle();
    expect(speller.spellingCalls).toEqual([["steel to far"]]);
    expect(engine.view(id).cards[0]).toMatchObject({ answer: "still too far", spelling: "fixed", original: { answer: "steel to far" } });
  });

  it("providers without a spelling check leave text as typed with no pending state", async () => {
    const { engine, store } = makeEngine();
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", "T", "A").session.id;
    const v = engine.addAnswer(id, "We wnat it", "Why?");
    expect(v.cards[0]).toMatchObject({ answer: "We wnat it", spelling: null });
  });
});
