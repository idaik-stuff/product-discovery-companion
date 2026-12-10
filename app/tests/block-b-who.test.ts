import { describe, expect, it } from "vitest";
import { PERSONA_STEP } from "../src/shared/steps.ts";
import { buildUserPrompt } from "../src/server/providers/prompt.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-034: who the PM talks to in Block B of a session that started in Block A. Test names carry the spec's AC ids. */

function setup() {
  const ctx = makeEngine();
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const productId = ctx.store.createProduct("Fridge").id;
  return { ...ctx, merge, productId };
}

/** A stakeholder session with one Block A card, standing on Persona (Block B). */
function atPersona(ctx: ReturnType<typeof setup>) {
  const id = ctx.engine.createSession(ctx.productId, "Head of product", "A smart fridge", "A").session.id;
  ctx.engine.addAnswer(id, "Consumer households", "Who is it for?");
  while (ctx.engine.view(id).currentStep < PERSONA_STEP) ctx.engine.next(id);
  return id;
}

describe("Block B: who are you talking to? (CHG-034)", () => {
  it("AC-02: in Block B of a session that started in Block A, no card is added until the user is named", () => {
    const ctx = setup();
    const id = atPersona(ctx);
    expect(ctx.engine.view(id).session.userPerson).toBeNull();
    expect(() => ctx.engine.addAnswer(id, "Twice a week", "How often do you shop?")).toThrow(/Write who you are talking to first/);
    expect(() => ctx.engine.setUserPerson(id, "  ")).toThrow(/Write who you are talking to/);
    const v = ctx.engine.setUserPerson(id, "Mum of two, works full time");
    expect(v.session).toMatchObject({ person: "Head of product", userPerson: "Mum of two, works full time" });
    expect(ctx.engine.addAnswer(id, "Twice a week", "How often do you shop?").cards).toHaveLength(2);
    // It can be changed later.
    expect(ctx.engine.setUserPerson(id, "Ana").session.userPerson).toBe("Ana");
  });

  it("AC-03: the merge stores Block B quotes with the user and Block A quotes with the stakeholder", async () => {
    const ctx = setup();
    const id = atPersona(ctx);
    ctx.engine.setUserPerson(id, "Mum of two, works full time");
    ctx.engine.addAnswer(id, "Twice a week", "How often do you shop?");
    ctx.merge.close(id);
    for (const i of (await ctx.merge.startReview(id)).items) ctx.merge.decide(id, i.cardId, "accepted");
    const evidence = ctx.merge.finish(id).nodes.flatMap((n) => n.evidence);
    expect(evidence.find((e) => e.role === "stakeholder")).toMatchObject({ person: "Head of product" });
    expect(evidence.find((e) => e.role === "user")).toMatchObject({ person: "Mum of two, works full time" });
  });

  it("AC-04: a session that started in Block B has no extra field; its person is the user", () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Ana", "A smart fridge", "B").session.id;
    expect(ctx.engine.addAnswer(id, "Twice a week", "How often do you shop?").cards).toHaveLength(1);
    expect(() => ctx.engine.setUserPerson(id, "Ben")).toThrow(/started with the user/);
  });

  it("AC-05: a Block B prompt does not hold the user's line", () => {
    const ctx = setup();
    const id = atPersona(ctx);
    ctx.engine.setUserPerson(id, "Mum of two, works full time");
    expect(buildUserPrompt(ctx.engine.buildInput(id, PERSONA_STEP))).not.toContain("Mum of two");
  });
});
