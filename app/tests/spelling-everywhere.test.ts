import { describe, expect, it } from "vitest";
import { SpellingService } from "../src/server/engine/spelling-service.ts";
import type { ProviderCallOptions } from "../src/server/providers/types.ts";
import { ProviderError } from "../src/server/providers/types.ts";
import { OPPORTUNITIES_STEP } from "../src/shared/steps.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

/** CHG-022: spelling correction on everything the team writes. Test names carry the spec's AC ids. */

/** A provider whose spelling fixes come from a fixed table. */
class Speller extends RecordingProvider {
  readonly spellCalls: string[][] = [];
  fail = false;
  constructor(private readonly table: Record<string, string>) {
    super("speller");
  }
  async fixSpelling(texts: string[], _options: ProviderCallOptions): Promise<string[]> {
    this.spellCalls.push(texts);
    if (this.fail) throw new ProviderError("unavailable", "down");
    return texts.map((t) => this.table[t] ?? t);
  }
}

function setup(table: Record<string, string>, provider = "speller") {
  const speller = new Speller(table);
  const ctx = makeEngine([speller]);
  ctx.settings.update({ provider });
  const spelling = new SpellingService(ctx.store, ctx.registry, ctx.settings);
  const product = ctx.store.createProduct("Fridge");
  return { ...ctx, speller, spelling, productId: product.id };
}

/** An opportunity node to hang ideas on. */
function opportunity(ctx: ReturnType<typeof setup>): string {
  return ctx.store.tree.addNode(ctx.productId, { parentId: null, kind: "opportunity", text: "Food gets forgotten", tag: "pain" });
}

describe("spelling on save (CHG-022)", () => {
  it("AC-03: the trigger is corrected after the session is created, and the typed text is kept for Undo", async () => {
    const ctx = setup({ "Desing a fridge by Gogle": "Design a fridge by Google" });
    const id = ctx.engine.createSession(ctx.productId, "Ana", "Desing a fridge by Gogle", "A").session.id;
    await ctx.spelling.settle();
    expect(ctx.store.getSession(id)!.trigger).toBe("Design a fridge by Google");
    expect(ctx.spelling.list()).toEqual([{ key: "session.trigger", id, original: "Desing a fridge by Gogle", fixed: "Design a fridge by Google" }]);
    ctx.spelling.undo("session.trigger", id);
    expect(ctx.store.getSession(id)!.trigger).toBe("Desing a fridge by Gogle");
    expect(ctx.spelling.list()).toEqual([]);
  });

  it("AC-04: a team idea is corrected; an Explorer idea is never sent; editing the idea checks it again", async () => {
    const ctx = setup({ "A fridge camra": "A fridge camera", "A fridge with a scaner": "A fridge with a scanner" });
    const opp = opportunity(ctx);
    const team = ctx.store.ideation.addIdea(ctx.productId, opp, { text: "A fridge camra", type: null, origin: "team" });
    ctx.store.ideation.addIdea(ctx.productId, opp, { text: "A fridge camra", type: null, origin: "explorer" });
    await ctx.spelling.settle();
    expect(ctx.speller.spellCalls).toEqual([["A fridge camra"]]);
    expect(ctx.store.ideation.getIdea(team)!.text).toBe("A fridge camera");
    ctx.store.ideation.updateIdea(team, { text: "A fridge with a scaner" });
    expect(ctx.spelling.list()).toEqual([]); // the earlier fix no longer applies
    await ctx.spelling.settle();
    expect(ctx.store.ideation.getIdea(team)!.text).toBe("A fridge with a scanner");
    ctx.store.ideation.updateIdea(team, { chosen: true }); // no text change, no new check
    await ctx.spelling.settle();
    expect(ctx.speller.spellCalls).toHaveLength(2);
  });

  it("AC-05: a correction that changes words is rejected and the text stays as typed", async () => {
    const ctx = setup({ "We wnat food": "We would like some groceries" });
    const id = ctx.engine.createSession(ctx.productId, "Ana", "We wnat food", "A").session.id;
    await ctx.spelling.settle();
    expect(ctx.store.getSession(id)!.trigger).toBe("We wnat food");
    expect(ctx.spelling.list()).toEqual([]);
  });

  it("AC-06: with the check unavailable, or a provider without it, the text is stored as typed", async () => {
    const down = setup({ "Desing it": "Design it" });
    down.speller.fail = true;
    const a = down.engine.createSession(down.productId, "Ana", "Desing it", "A").session.id;
    await down.spelling.settle();
    expect(down.store.getSession(a)!.trigger).toBe("Desing it");
    const simulated = setup({ "Desing it": "Design it" }, "simulated");
    const b = simulated.engine.createSession(simulated.productId, "Ana", "Desing it", "A").session.id;
    await simulated.spelling.settle();
    expect(simulated.store.getSession(b)!.trigger).toBe("Desing it");
    expect(simulated.speller.spellCalls).toEqual([]);
  });

  it("a fix is dropped when the text changed while it was being checked; Undo is refused after a later change", async () => {
    const ctx = setup({ "Desing it": "Design it" });
    const id = ctx.engine.createSession(ctx.productId, "Ana", "Desing it", "A").session.id;
    ctx.store.db.prepare("UPDATE sessions SET trigger_text = 'Something else' WHERE id = ?").run(id);
    await ctx.spelling.settle();
    expect(ctx.store.getSession(id)!.trigger).toBe("Something else");
    expect(ctx.spelling.list()).toEqual([]);

    const other = ctx.engine.createSession(ctx.productId, "Ana", "Desing it", "A").session.id;
    await ctx.spelling.settle();
    ctx.store.db.prepare("UPDATE sessions SET trigger_text = 'Changed again' WHERE id = ?").run(other);
    expect(() => ctx.spelling.undo("session.trigger", other)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("AC-07: a test's statement and quote are corrected spelling-only on their card, with CHG-004's tag and original", async () => {
    const ctx = setup({ "I cant find my food": "I can't find my food", "I forgt what I have": "I forgot what I have" });
    const session = ctx.store.createSession(ctx.productId, "Driver 3", "Test", "B", OPPORTUNITIES_STEP);
    const card = ctx.store.addCard(session.id, OPPORTUNITIES_STEP, "I cant find my food", "I forgt what I have", "own", false, "proposal");
    ctx.store.spelling.savedCard(session.id, card.id);
    await ctx.spelling.settle();
    expect(ctx.store.getCard(session.id, card.id)).toMatchObject({
      asked: "I can't find my food",
      answer: "I forgot what I have",
      spelling: "fixed",
      original: { asked: "I cant find my food", answer: "I forgt what I have" },
    });
  });

  it("AC-08: names are never sent: the person is not a checked text", async () => {
    const ctx = setup({});
    ctx.engine.createSession(ctx.productId, "Ikea's PM", "A car park", "A");
    await ctx.spelling.settle();
    expect(ctx.speller.spellCalls).toEqual([["A car park"]]);
  });
});
