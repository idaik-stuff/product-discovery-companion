import { describe, expect, it, vi } from "vitest";
import type { ProviderInput } from "../src/shared/types.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { schemaVersion } from "../src/server/storage/db.ts";
import { backfillFallbackQuestions } from "../src/server/storage/migrations/index.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-018: a card made from a fallback keeps the question of its group. Test names carry the spec's AC ids. */

async function startA() {
  const ctx = makeEngine();
  const product = ctx.store.createProduct("Fridge");
  const id = ctx.engine.createSession(product.id, "Owner", "Design a fridge by Google", "A").session.id;
  const view = await ctx.engine.ensureSuggestions(id);
  return { ...ctx, id, step0: view.steps[0]!.suggestions! };
}

describe("fallback cards keep their question (CHG-018)", () => {
  it("AC-01: a step 0 fallback added with the stakeholder's answer keeps its question", async () => {
    const { engine, id, step0 } = await startA();
    engine.toggleTick(id, 1);
    const card = engine.addAnswer(id, "Agreed").cards[0]!;
    expect(card).toMatchObject({ asked: step0[1]!.text, answer: "Agreed", question: step0[0]!.text });
  });

  it("AC-02: a step 1 mission with the stakeholder's answer keeps the mission question and counts as answered", async () => {
    const { engine, id } = await startA();
    engine.next(id);
    const step1 = (await engine.ensureSuggestions(id)).steps[1]!.suggestions!;
    engine.toggleTick(id, 1);
    const card = engine.addAnswer(id, "Agreed").cards[0]!;
    expect(card).toMatchObject({ asked: step1[1]!.text, answer: "Agreed", question: step1[0]!.text });
  });

  it("AC-03: questions, own statements and options of other steps get no question", async () => {
    const { engine, id } = await startA();
    engine.toggleTick(id, 0);
    expect(engine.addAnswer(id, "Both").cards[0]!.question).toBeNull(); // a question
    expect(engine.addAnswer(id, "Agreed", "I'm assuming it's for homes.").cards[1]!.question).toBeNull(); // an own statement
    engine.next(id);
    engine.next(id);
    const step2 = (await engine.ensureSuggestions(id)).steps[2]!.suggestions!;
    engine.toggleTick(id, step2.findIndex((s) => s.kind === "hypothesis"));
    expect(engine.addAnswer(id, "Agreed").cards[2]!.question).toBeNull(); // a step 2 proposal
  });

  it("AC-04: the migration backfill fills existing fallback cards and leaves edited ones alone", async () => {
    const { engine, store, id, step0 } = await startA();
    expect(schemaVersion(store.db)).toBeGreaterThanOrEqual(18);
    engine.toggleTick(id, 1);
    engine.addAnswer(id, "Agreed");
    // CHG-044: round 1 is one choice, and data from before migration 18 has no round 2: the
    // second fallback card is a mission (step 1).
    engine.next(id);
    await engine.ensureSuggestions(id);
    engine.toggleTick(id, 1);
    const edited = engine.addAnswer(id, "Agreed").cards[1]!;
    engine.editCard(id, edited.id, "I'm assuming it's for homes, mostly.", "Agreed");
    store.db.exec("UPDATE cards SET question = NULL"); // as before migration 18
    backfillFallbackQuestions(store.db);
    const [first, second] = store.listCards(id);
    expect(first!.question).toBe(step0[0]!.text);
    expect(second!.question).toBeNull(); // its text no longer matches a stored option
  });

  it("AC-06: provider inputs carry no question", async () => {
    const story = vi.spyOn(SimulatedProvider.prototype, "tellStory");
    const guide = vi.spyOn(SimulatedProvider.prototype, "guideStep");
    const { engine, id } = await startA();
    engine.toggleTick(id, 1);
    engine.addAnswer(id, "Agreed");
    await engine.settle();
    engine.next(id);
    await engine.ensureSuggestions(id);
    await engine.settle();
    const inputs: ProviderInput[] = [...story.mock.calls.map((c) => c[0]), ...guide.mock.calls.map((c) => c[0])].filter((i) => i.previous.length > 0);
    expect(inputs.length).toBeGreaterThan(1); // the story and at least one later step saw the fallback card
    for (const input of inputs) for (const p of input.previous) expect(Object.keys(p).sort()).toEqual(["answer", "asked", "kind", "step", "stepName"]);
    vi.restoreAllMocks();
  });

  it("AC-07: editing keeps the question", async () => {
    const { engine, id, step0 } = await startA();
    engine.toggleTick(id, 1);
    const card = engine.addAnswer(id, "Agreed").cards[0]!;
    const after = engine.editCard(id, card.id, "I'm assuming it's both, software first.", "Agreed").cards[0]!;
    expect(after).toMatchObject({ asked: "I'm assuming it's both, software first.", question: step0[0]!.text });
  });
});
