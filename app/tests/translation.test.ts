import { describe, expect, it, vi } from "vitest";
import { SpellingService } from "../src/server/engine/spelling-service.ts";
import { translationSuggestion, writingSuggestion } from "../src/server/engine/session-engine.ts";
import { WRITING_SCHEMA, WRITING_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import type { ProviderCallOptions, WritingCheck } from "../src/server/providers/types.ts";
import type { ProviderInput } from "../src/shared/types.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-038: an English translation in the writing review, applied only on the PM's click. Test names carry the spec's AC ids. */

const SPANISH = "un prototipo y un business case";
const ENGLISH = "a prototype and a business case";

/** Checks writing from tables: a text's translation and grammar suggestion. */
class Writer extends RecordingProvider {
  constructor(
    private readonly translations: Record<string, string>,
    private readonly grammar: Record<string, string> = {},
  ) {
    super("writer");
  }
  async checkWriting(texts: string[], _o: ProviderCallOptions): Promise<WritingCheck[]> {
    return texts.map((t) => ({ spelling: t, grammar: this.grammar[t] ?? null, translation: this.translations[t] ?? null }));
  }
}

function setup(translations: Record<string, string>, grammar: Record<string, string> = {}) {
  const writer = new Writer(translations, grammar);
  const ctx = makeEngine([writer]);
  ctx.settings.update({ provider: writer.id });
  const service = new SpellingService(ctx.store, ctx.registry, ctx.settings);
  const productId = ctx.store.createProduct("Fridge").id;
  const id = ctx.engine.createSession(productId, "Owner", "Design a fridge", "A").session.id;
  return { ...ctx, writer, service, productId, id };
}

describe("translation on session cards (CHG-038)", () => {
  it("AC-01: a Spanish answer gets an English translation to use; the text stays as typed", async () => {
    const ctx = setup({ [SPANISH]: ENGLISH });
    ctx.engine.addAnswer(ctx.id, SPANISH, "What do you need to call this done?");
    await ctx.engine.settle();
    const card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card.answer).toBe(SPANISH);
    expect(card.grammar!.answer).toMatchObject({ kind: "translation", suggestion: ENGLISH, state: "open", typed: SPANISH });
  });

  it("AC-02, AC-03: Use it writes the English text (tagged translated, original kept); Undo puts back what was typed", async () => {
    const ctx = setup({ [SPANISH]: ENGLISH });
    ctx.engine.addAnswer(ctx.id, SPANISH, "What do you need to call this done?");
    await ctx.engine.settle();
    const cardId = ctx.engine.view(ctx.id).cards[0]!.id;
    ctx.service.useGrammar("card.answer", cardId);
    let card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card.answer).toBe(ENGLISH);
    expect(card.grammar!.answer).toMatchObject({ kind: "translation", state: "used", typed: SPANISH });
    ctx.service.undoGrammar("card.answer", cardId);
    card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card.answer).toBe(SPANISH);
    expect(card.grammar!.answer).toBeNull();
  });

  it("AC-04: Keep mine closes the line and keeps the text", async () => {
    const ctx = setup({ [SPANISH]: ENGLISH });
    ctx.engine.addAnswer(ctx.id, SPANISH, "What do you need to call this done?");
    await ctx.engine.settle();
    const cardId = ctx.engine.view(ctx.id).cards[0]!.id;
    ctx.service.keepGrammar("card.answer", cardId);
    const card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card.answer).toBe(SPANISH);
    expect(card.grammar!.answer).toBeNull();
  });

  it("AC-05: an English text gets no translation; a grammar suggestion still comes", async () => {
    const ctx = setup({}, { "Homes mostly families": "Homes, mostly families" });
    ctx.engine.addAnswer(ctx.id, "Homes mostly families", "Is this for homes or offices?");
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar!.answer).toMatchObject({ kind: "grammar", suggestion: "Homes, mostly families" });
  });

  it("a translation replaces the grammar suggestion for the same text", async () => {
    const ctx = setup({ "un prototipo y un business case": ENGLISH }, { "un prototipo y un business case": "un prototipo y un caso de negocio" });
    ctx.engine.addAnswer(ctx.id, SPANISH, "What do you need?");
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar!.answer).toMatchObject({ kind: "translation", suggestion: ENGLISH });
  });

  it("AC-06: a translation that changes a number is dropped", async () => {
    const ctx = setup({ "vienen 3 veces por semana": "they come 4 times a week" });
    ctx.engine.addAnswer(ctx.id, "vienen 3 veces por semana", "How often?");
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar!.answer).toBeNull();
  });

  it("AC-07: the model receives the original until Use it, then the English text", async () => {
    const ctx = setup({ [SPANISH]: ENGLISH });
    const guide = vi.spyOn(ctx.registry.get("writer"), "guideStep");
    ctx.engine.addAnswer(ctx.id, SPANISH, "What do you need to call this done?");
    await ctx.engine.settle();
    expect(ctx.engine.buildInput(ctx.id, 1).previous.map((p) => p.answer)).toEqual([SPANISH]);
    ctx.service.useGrammar("card.answer", ctx.engine.view(ctx.id).cards[0]!.id);
    const input: ProviderInput = ctx.engine.buildInput(ctx.id, 1);
    expect(input.previous.map((p) => p.answer)).toEqual([ENGLISH]);
    guide.mockRestore();
  });

  it("AC-08: a team text typed in Spanish (here the trigger) gets the same translation line", async () => {
    const ctx = setup({ "Diseñar una nevera para Google": "Design a fridge for Google" });
    const id = ctx.engine.createSession(ctx.productId, "Ana", "Diseñar una nevera para Google", "A").session.id;
    await ctx.service.settle();
    expect(ctx.service.grammar()).toEqual([{ key: "session.trigger", id, typed: "Diseñar una nevera para Google", suggestion: "Design a fridge for Google", state: "open", kind: "translation" }]);
    ctx.service.useGrammar("session.trigger", id);
    expect(ctx.store.getSession(id)!.trigger).toBe("Design a fridge for Google");
  });

  it("AC-09: a user's Block B answer in Spanish is offered a translation too", async () => {
    const ctx = setup({ "la última vez tiré medio pollo": "last time I threw away half a chicken" });
    const blockB = ctx.engine.createSession(ctx.productId, "Ana", "Design a fridge", "B").session.id;
    ctx.engine.addAnswer(blockB, "la última vez tiré medio pollo", "Tell me about the last time you threw food away?");
    await ctx.engine.settle();
    expect(ctx.engine.view(blockB).cards[0]!.grammar!.answer).toMatchObject({ kind: "translation", suggestion: "last time I threw away half a chicken" });
  });
});

describe("the translation check and prompt (CHG-038)", () => {
  it("keeps a real translation and drops empty, same, new-line or number-changing ones", () => {
    expect(translationSuggestion(SPANISH, ENGLISH)).toBe(ENGLISH);
    expect(translationSuggestion(SPANISH, null)).toBeNull();
    expect(translationSuggestion(SPANISH, "  ")).toBeNull();
    expect(translationSuggestion("Homes, mostly", "homes, mostly")).toBeNull();
    expect(translationSuggestion("un prototipo", "a prototype\nand more")).toBeNull();
    expect(translationSuggestion("3 veces", "three times")).toBeNull();
    expect(translationSuggestion("3 veces", "3 times")).toBe("3 times");
  });

  it("writingSuggestion prefers the translation, else the grammar fix", () => {
    expect(writingSuggestion("they goes", { grammar: "they go", translation: null })).toEqual({ suggestion: "they go", kind: "grammar" });
    expect(writingSuggestion(SPANISH, { grammar: null, translation: ENGLISH })).toEqual({ suggestion: ENGLISH, kind: "translation" });
    expect(writingSuggestion("fine", undefined)).toBeNull();
  });

  it("the writing prompt asks for an English translation only when the text is not in English", () => {
    expect(WRITING_SYSTEM_PROMPT).toContain('"translation": only when the text is NOT in English');
    expect(WRITING_SYSTEM_PROMPT).toContain("never translate");
    expect(WRITING_SCHEMA.required).toContain("translation");
  });
});
