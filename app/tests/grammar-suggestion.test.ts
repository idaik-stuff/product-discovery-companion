import { describe, expect, it } from "vitest";
import { SpellingService } from "../src/server/engine/spelling-service.ts";
import { WRITING_SCHEMA, WRITING_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError, type WritingCheck } from "../src/server/providers/types.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-027: grammar suggestions for everything the PM types. Test names carry the spec's AC ids. */

/** Checks writing from a table: text → its grammar suggestion (spelling left as typed unless listed). */
class Writer extends RecordingProvider {
  readonly writingCalls: string[][] = [];
  fail = false;
  constructor(
    private readonly grammarTable: Record<string, string>,
    private readonly spellingTable: Record<string, string> = {},
  ) {
    super("writer");
  }
  async checkWriting(texts: string[], _o: ProviderCallOptions): Promise<WritingCheck[]> {
    this.writingCalls.push(texts);
    if (this.fail) throw new ProviderError("unavailable", "down");
    return texts.map((t) => ({ spelling: this.spellingTable[t] ?? t, grammar: this.grammarTable[this.spellingTable[t] ?? t] ?? null }));
  }
}

function setup(grammar: Record<string, string>, spelling: Record<string, string> = {}) {
  const writer = new Writer(grammar, spelling);
  const ctx = makeEngine([writer]);
  ctx.settings.update({ provider: writer.id });
  const service = new SpellingService(ctx.store, ctx.registry, ctx.settings);
  const productId = ctx.store.createProduct("Mall").id;
  const id = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  return { ...ctx, writer, service, productId, id };
}

const QUESTION = "there are any evidence?";
const FIXED = "Is there any evidence?";

describe("grammar suggestions on session cards (CHG-027)", () => {
  it("AC-01: the PM's own question gets a suggestion; the text stays as typed", async () => {
    const ctx = setup({ [QUESTION]: FIXED });
    ctx.engine.addAnswer(ctx.id, "No, nothing yet", QUESTION);
    await ctx.engine.settle();
    const card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card.asked).toBe(QUESTION);
    expect(card.grammar).toEqual({ asked: { key: "card.asked", id: card.id, typed: QUESTION, suggestion: FIXED, state: "open", kind: "grammar" }, answer: null });
  });

  it("AC-02: the answer the PM typed gets its own suggestion", async () => {
    const ctx = setup({ "they goes every saturday": "they go every saturday" });
    ctx.engine.addAnswer(ctx.id, "they goes every saturday", "When do they come?");
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar).toMatchObject({ asked: null, answer: { suggestion: "they go every saturday", state: "open" } });
  });

  it("AC-03: Use it on a question replaces it, is not an edit, and Undo puts back what was typed", async () => {
    const ctx = setup({ [QUESTION]: FIXED });
    ctx.engine.addAnswer(ctx.id, "No", QUESTION);
    await ctx.engine.settle();
    const id = ctx.engine.view(ctx.id).cards[0]!.id;
    ctx.service.useGrammar("card.asked", id);
    let card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card).toMatchObject({ asked: FIXED, editedAt: null, grammar: { asked: { state: "used", typed: QUESTION } } });
    ctx.service.undoGrammar("card.asked", id);
    card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card.asked).toBe(QUESTION);
    expect(card.grammar!.asked).toBeNull();
  });

  it("AC-04: Use it on an answer flags no later card and prepares nothing again", async () => {
    const ctx = setup({ "they goes every saturday": "they go every saturday" });
    ctx.engine.addAnswer(ctx.id, "they goes every saturday", "When do they come?");
    ctx.engine.next(ctx.id);
    await ctx.engine.ensureSuggestions(ctx.id);
    ctx.engine.addAnswer(ctx.id, "To shop", "Why do they come?");
    await ctx.engine.settle();
    const prepared = ctx.engine.view(ctx.id).steps[1]!.suggestions;
    const first = ctx.engine.view(ctx.id).cards[0]!;
    ctx.service.useGrammar("card.answer", first.id);
    const v = ctx.engine.view(ctx.id);
    expect(v.cards[0]).toMatchObject({ answer: "they go every saturday", editedAt: null });
    expect(v.cards.some((c) => c.flagged)).toBe(false);
    expect(v.steps[1]!.suggestions).toEqual(prepared);
  });

  it("AC-05: Keep mine removes the suggestion; the text stays", async () => {
    const ctx = setup({ [QUESTION]: FIXED });
    ctx.engine.addAnswer(ctx.id, "No", QUESTION);
    await ctx.engine.settle();
    const id = ctx.engine.view(ctx.id).cards[0]!.id;
    ctx.service.keepGrammar("card.asked", id);
    expect(ctx.engine.view(ctx.id).cards[0]!).toMatchObject({ asked: QUESTION, grammar: { asked: null } });
    expect(() => ctx.service.useGrammar("card.asked", id)).toThrow(/no grammar suggestion/);
  });

  it("AC-07: a ticked Guide option is never sent; only the answer the PM typed is", async () => {
    const ctx = setup({});
    await ctx.engine.ensureSuggestions(ctx.id);
    const option = ctx.engine.view(ctx.id).steps[0]!.suggestions![0]!.text;
    ctx.engine.toggleTick(ctx.id, 0);
    ctx.engine.addAnswer(ctx.id, "Both");
    await ctx.engine.settle();
    // The trigger is a team text, checked on its own; from the card only the answer is sent.
    expect(ctx.writer.writingCalls.filter((c) => c[0] !== "A car park")).toEqual([["Both"]]);
    expect(JSON.stringify(ctx.writer.writingCalls)).not.toContain(option);
  });

  it("AC-08: a suggestion that changes the meaning is dropped by the code check", async () => {
    const ctx = setup({ "Do they like it?": "Do they hate it?", "Is there evidence?": "Is there no evidence?" });
    ctx.engine.addAnswer(ctx.id, "Is there evidence?", "Do they like it?");
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar).toEqual({ asked: null, answer: null });
  });

  it("AC-09: correct grammar gets no suggestion; spelling is still fixed, and the suggestion builds on the fixed text", async () => {
    const ctx = setup({ "there are any evidnce?": "Is there any evidnce?", "there are any evidence?": FIXED }, { "there are any evidnce?": QUESTION });
    ctx.engine.addAnswer(ctx.id, "Nothing", "there are any evidnce?");
    await ctx.engine.settle();
    const card = ctx.engine.view(ctx.id).cards[0]!;
    expect(card).toMatchObject({ asked: QUESTION, spelling: "fixed", grammar: { asked: { typed: QUESTION, suggestion: FIXED }, answer: null } });
  });

  it("AC-10: editing the text drops an open suggestion and checks the new text", async () => {
    const ctx = setup({ [QUESTION]: FIXED, "there is any data?": "Is there any data?" });
    ctx.engine.addAnswer(ctx.id, "No", QUESTION);
    await ctx.engine.settle();
    const card = ctx.engine.view(ctx.id).cards[0]!;
    ctx.engine.editCard(ctx.id, card.id, "there is any data?", "No");
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar!.asked).toBeNull();
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!.grammar!.asked).toMatchObject({ suggestion: "Is there any data?" });
  });

  it("AC-11: when the provider fails, nothing is shown and nothing changes", async () => {
    const ctx = setup({ [QUESTION]: FIXED });
    ctx.writer.fail = true;
    ctx.engine.addAnswer(ctx.id, "No", QUESTION);
    await ctx.engine.settle();
    expect(ctx.engine.view(ctx.id).cards[0]!).toMatchObject({ asked: QUESTION, spelling: null, grammar: { asked: null, answer: null } });
  });

  it("Use it is refused when the text changed since it was checked", async () => {
    const ctx = setup({ [QUESTION]: FIXED });
    ctx.engine.addAnswer(ctx.id, "No", QUESTION);
    await ctx.engine.settle();
    const id = ctx.engine.view(ctx.id).cards[0]!.id;
    ctx.store.db.prepare("UPDATE cards SET asked = 'something else' WHERE id = ?").run(id);
    expect(() => ctx.service.useGrammar("card.asked", id)).toThrow(/changed since it was checked/);
  });

  it("deleting a session removes its cards' suggestions", async () => {
    const ctx = setup({ [QUESTION]: FIXED });
    ctx.engine.addAnswer(ctx.id, "No", QUESTION);
    await ctx.engine.settle();
    expect(ctx.service.grammar()).toHaveLength(1);
    ctx.engine.deleteSession(ctx.id);
    expect(ctx.service.grammar()).toEqual([]);
  });
});

describe("grammar suggestions on team texts (CHG-027)", () => {
  it("AC-06: a team text outside a session gets a suggestion; Use it, Undo and Keep mine work on it", async () => {
    const ctx = setup({ "Desing a fridge for the families who has kids": "Desing a fridge for the families who have kids" });
    const id = ctx.engine.createSession(ctx.productId, "Ana", "Desing a fridge for the families who has kids", "A").session.id;
    await ctx.service.settle();
    expect(ctx.service.grammar()).toEqual([{ key: "session.trigger", id, typed: "Desing a fridge for the families who has kids", suggestion: "Desing a fridge for the families who have kids", state: "open", kind: "grammar" }]);
    ctx.service.useGrammar("session.trigger", id);
    expect(ctx.store.getSession(id)!.trigger).toBe("Desing a fridge for the families who have kids");
    ctx.service.undoGrammar("session.trigger", id);
    expect(ctx.store.getSession(id)!.trigger).toBe("Desing a fridge for the families who has kids");
    expect(ctx.service.grammar()).toEqual([]);
  });

  it("AC-10: saving a team text again drops its open suggestion", async () => {
    const ctx = setup({ "the families who has kids": "the families who have kids" });
    ctx.store.spelling.suggestGrammar("session.trigger", ctx.id, "x", "y");
    ctx.store.spelling.saved("session.trigger", ctx.id, "A car park");
    expect(ctx.service.grammar()).toEqual([]);
  });

  it("a provider with spelling only gives no grammar suggestion", async () => {
    const spellingOnly = new (class extends RecordingProvider {
      async fixSpelling(texts: string[]) {
        return texts;
      }
    })("speller");
    const ctx = makeEngine([spellingOnly]);
    ctx.settings.update({ provider: "speller" });
    const id = ctx.engine.createSession(ctx.store.createProduct("P").id, "Owner", "T", "A").session.id;
    ctx.engine.addAnswer(id, "No", QUESTION);
    await ctx.engine.settle();
    expect(ctx.engine.view(id).cards[0]!.grammar).toEqual({ asked: null, answer: null });
    expect(ctx.store.spelling.listGrammar()).toEqual([]);
  });
});

describe("the prompt (CHG-027)", () => {
  it("asks for spelling as before and a grammar suggestion apart, never meaning changes", () => {
    expect(WRITING_SYSTEM_PROMPT).toContain("ONLY spelling");
    expect(WRITING_SYSTEM_PROMPT).toMatch(/never change a name, number, negation or the question being asked/);
    expect(WRITING_SCHEMA.required).toEqual(["texts", "grammar", "translation"]) // CHG-038: and the translation;
  });
});
