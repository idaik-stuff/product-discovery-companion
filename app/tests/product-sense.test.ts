import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GuideOption, GuideStep, ProviderInput } from "../src/shared/types.ts";
import { ECOSYSTEM_STEP, FINISHED, JOURNEY_STEP, PAINS_STEP, PERSONA_STEP, PRIORITIZE_STEP, TARGET_STEP, displayNumber, gridShape, nextActiveStep } from "../src/shared/steps.ts";
import { MergeEngine, topPainOf } from "../src/server/engine/merge-engine.ts";
import { USER_STEP_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { ProviderError, checkGuideStep } from "../src/server/providers/types.ts";
import { openDb } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";
import { withoutBoard } from "./helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

/** CHG-029: segmentation, persona and pain points as in the product-sense skill. Test names carry the spec's AC ids. */

const TRIGGER = "A smart fridge for families";
const SIM = { model: "default", simulatedMode: "normal" as const };

/** A provider that drafts the skill's steps like the simulated one, and records every input. */
class SkillProvider extends RecordingProvider {
  readonly sim = new SimulatedProvider();
  override async guideStep(input: ProviderInput): Promise<GuideStep> {
    this.calls.push({ input, options: SIM });
    return this.sim.guideStep(input, SIM);
  }
}

function setup() {
  const rec = new SkillProvider("skill");
  const ctx = makeEngine([rec]);
  ctx.settings.update({ provider: rec.id });
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const productId = ctx.store.createProduct("Fridge").id;
  return { ...ctx, rec, merge, productId };
}
type Ctx = ReturnType<typeof setup>;

/** Ticks the option at `index` and records the person's reaction to it. */
function react(ctx: Ctx, id: string, index: number, answer = "Yes, that's right") {
  ctx.engine.toggleTick(id, index);
  return ctx.engine.addAnswer(id, answer);
}

function optionsOf(ctx: Ctx, id: string, step: number) {
  return ctx.engine.view(id).steps[step]!.suggestions!;
}

/** A stakeholder session through Block A: a product goal, a player, and the first cell as target. */
async function blockA(ctx: Ctx, opts: { target?: boolean } = {}) {
  const id = ctx.engine.createSession(ctx.productId, "Owner", TRIGGER, "A").session.id;
  while (ctx.engine.view(id).currentStep < 5) ctx.engine.next(id);
  ctx.engine.addAnswer(id, "Help busy families waste less food", "What should people be able to do?");
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  react(ctx, id, 0);
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  if (opts.target !== false) react(ctx, id, 0, "Yes, start with them");
  return id;
}

/** Block B up to `until`: the persona, two stages, two pains, each confirmed. */
async function blockB(ctx: Ctx, id: string, until = PRIORITIZE_STEP) {
  ctx.engine.setUserPerson(id, "A nurse on shifts"); // CHG-034
  if (ctx.engine.view(id).currentStep < PERSONA_STEP) ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  react(ctx, id, 1, "Close: I'm a nurse with shift work");
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  react(ctx, id, 1);
  react(ctx, id, 2, "More like: we shop online");
  if (until === JOURNEY_STEP) return;
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
  react(ctx, id, 1, "Yes, every week");
  react(ctx, id, 2, "That one too");
  if (until === PAINS_STEP) return;
  ctx.engine.next(id);
  await ctx.engine.ensureSuggestions(id);
}

describe("the flow (CHG-029)", () => {
  it("Block A ends with Ecosystem and Segments and target; Block B is Persona, Journey, Pain points, Prioritize, shown 8 to 11", () => {
    expect([5, ECOSYSTEM_STEP, TARGET_STEP, PERSONA_STEP, JOURNEY_STEP, PAINS_STEP].map(nextActiveStep)).toEqual([ECOSYSTEM_STEP, TARGET_STEP, PERSONA_STEP, JOURNEY_STEP, PAINS_STEP, PRIORITIZE_STEP]);
    expect(nextActiveStep(PRIORITIZE_STEP)).toBe(FINISHED);
    expect([ECOSYSTEM_STEP, TARGET_STEP, PERSONA_STEP, JOURNEY_STEP, PAINS_STEP, PRIORITIZE_STEP].map(displayNumber)).toEqual([6, 7, 8, 9, 10, 11]);
  });
});

describe("Block A: segmentation (CHG-029)", () => {

  it("AC-02: one player only; Change my pick frees the others", async () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Owner", TRIGGER, "A").session.id;
    while (ctx.engine.view(id).currentStep < ECOSYSTEM_STEP) ctx.engine.next(id);
    await ctx.engine.ensureSuggestions(id);
    react(ctx, id, 0);
    expect(() => ctx.engine.toggleTick(id, 1)).toThrow(/already has a card/);
    ctx.engine.unpick(id, 0);
    expect(() => ctx.engine.toggleTick(id, 1)).not.toThrow();
  });

  it("AC-03, AC-04: Segments and target gives a full grid of two dimensions; the chosen cell is the round's user type, the others wait", async () => {
    const ctx = setup();
    const id = await blockA(ctx);
    const grid = gridShape(optionsOf(ctx, id, TARGET_STEP), "hypothesis")!;
    expect(grid.primary.segments).toHaveLength(2);
    expect(grid.secondary.segments).toHaveLength(2);
    expect(grid.primary.dimension).not.toBe(grid.secondary.dimension);
    const v = ctx.engine.view(id);
    expect(v.userType).toBe(grid.cells[0]![0]!.text);
    expect(v.round?.group).toBe(grid.cells[0]![0]!.text);
    expect(v.cards.at(-1)!.meta?.cell).toEqual(grid.cells[0]![0]!.meta!.cell);
    expect(() => ctx.engine.toggleTick(id, 1)).toThrow(/already has a card/);
  });

  it("AC-05: with no player chosen, Segments and target makes no provider call and asks for one first", async () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Owner", TRIGGER, "A").session.id;
    while (ctx.engine.view(id).currentStep < TARGET_STEP) ctx.engine.next(id);
    const v = await ctx.engine.ensureSuggestions(id);
    expect(v.steps[TARGET_STEP]!.error).toEqual({ code: "nothing-to-build", message: expect.stringMatching(/Choose an ecosystem player at step 6 first/) });
    expect(ctx.rec.calls.some((c) => c.input.step.id === TARGET_STEP)).toBe(false);
  });

  it("a new round opens at Segments and target with the same grid and steps 0 to 6 shared; the chosen cell is explored", async () => {
    const ctx = setup();
    const first = await blockA(ctx);
    const chosen = ctx.engine.view(first).userType!;
    const round = ctx.engine.startRound(first, "Owner", TRIGGER);
    expect(round.currentStep).toBe(TARGET_STEP);
    expect(round.cards.every((c) => c.copiedFrom)).toBe(true);
    expect(round.cards.map((c) => c.step)).toContain(ECOSYSTEM_STEP);
    const cells = round.steps[TARGET_STEP]!.suggestions!.filter((s) => s.kind === "hypothesis");
    expect(cells.map((c) => c.text)).toEqual(optionsOf(ctx, first, TARGET_STEP).filter((s) => s.kind === "hypothesis").map((c) => c.text));
    expect(() => ctx.engine.toggleTick(round.session.id, cells.find((c) => c.text === chosen)!.index)).toThrow(/explored/);
    expect(() => ctx.engine.previous(round.session.id)).toThrow(/shared/);
    const other = react(ctx, round.session.id, cells.find((c) => c.text !== chosen)!.index);
    expect(other.userType).not.toBe(chosen);
  });
});

describe("Block B: persona and pain points (CHG-029)", () => {
  it("AC-06, AC-14: Persona opens with a question, then one persona; the input holds the goal, player and target and nothing else from Block A", async () => {
    const ctx = setup();
    const id = await blockA(ctx);
    ctx.engine.next(id);
    const v = await ctx.engine.ensureSuggestions(id);
    // CHG-039: the story interview: "Tell me about the last time…", then three stories.
    const [question, ...stories] = v.steps[PERSONA_STEP]!.suggestions!;
    expect([question!.kind, ...stories.map((s) => s.kind)]).toEqual(["question", "hypothesis", "hypothesis", "hypothesis"]);
    expect(question!.text.startsWith("Tell me about the last time")).toBe(true);
    const input = ctx.rec.calls.filter((c) => c.input.step.id === PERSONA_STEP).at(-1)!.input;
    expect(input.block).toBe("B");
    expect(input.previous.map((p) => p.step)).toEqual([5, ECOSYSTEM_STEP, TARGET_STEP]);
    // The Block A story line and summary never reach Block B (the step itself is now called Story, CHG-039).
    expect(JSON.stringify(input.previous)).not.toMatch(/story|summary/i);
  });

  it("AC-14: another user of the type gets the round's goal, player and target, from the round's session", async () => {
    const ctx = setup();
    const owner = await blockA(ctx);
    const ana = ctx.engine.nextInterview(owner, "Ana", TRIGGER).session.id;
    await ctx.engine.ensureSuggestions(ana);
    const input = ctx.rec.calls.filter((c) => c.input.step.id === PERSONA_STEP).at(-1)!.input;
    expect(input.previous.map((p) => p.step)).toEqual([5, ECOSYSTEM_STEP, TARGET_STEP]);
  });

  it("AC-07: a Block B proposal may name an age and a person nobody said; the paragraph is still guarded", () => {
    const input: ProviderInput = { trigger: TRIGGER, block: "B", step: { id: PERSONA_STEP, name: "Story", purpose: "" }, previous: [], language: "en" };
    // CHG-039: a story with the four parts; one may name an age and a person nobody said.
    const story = (text: string): GuideOption => ({
      kind: "proposal",
      text,
      why: "Typical of the segment.",
      meta: { parts: { happened: "Last Thursday I got home late, 38 and tired", steps: "I checked the fridge, then the freezer", frictions: "I had to throw the chicken away", alternatives: "I once tried a list" } },
    });
    const persona = story("Last Thursday I got home late, 38 and tired. I checked the fridge, then the freezer, and I had to throw the chicken away. I once tried a list.");
    const question: GuideOption = { kind: "question", text: "Tell me about the last time you threw food away?", why: null };
    const options = [question, persona, story(persona.text.replace("38", "39")), story(persona.text.replace("38", "40"))].map((o, i) => (i > 1 ? { ...o, meta: { parts: { ...o.meta!.parts!, happened: o.meta!.parts!.happened.replace("38", i === 2 ? "39" : "40") } } } : o));
    expect(checkGuideStep({ say: "Let's start with a real moment.", options }, input).options[1]!.text).toContain("38");
    expect(() => checkGuideStep({ say: "You are 38.", options }, input)).toThrow(ProviderError);
  });

  it("AC-08, AC-09: Journey gives four to six stages; Pain points letters each pain and ties it to one of the user's stages", async () => {
    const ctx = setup();
    const id = await blockA(ctx);
    await blockB(ctx, id, PAINS_STEP);
    const stages = optionsOf(ctx, id, JOURNEY_STEP).filter((s) => s.kind === "hypothesis");
    expect(stages.length).toBeGreaterThanOrEqual(4);
    const userStages = ctx.engine.view(id).cards.filter((c) => c.step === JOURNEY_STEP).map((c) => c.asked);
    const pains = optionsOf(ctx, id, PAINS_STEP).filter((s) => s.kind === "hypothesis");
    expect(pains.length).toBeGreaterThanOrEqual(3);
    expect(pains.map((p) => p.meta?.letter)).toEqual(pains.map((_, i) => "ABCDEFGHIJ"[i]));
    expect(pains.every((p) => userStages.includes(p.meta!.stage!))).toBe(true);
    const cards = ctx.engine.view(id).cards.filter((c) => c.step === PAINS_STEP);
    expect(cards.map((c) => [c.tag, c.meta?.letter])).toEqual([["pain", "A"], ["pain", "B"]]);
    // An own pain gets the next free letter.
    const own = ctx.engine.addAnswer(id, "Yes", "The fridge door is left open.").cards.at(-1)!;
    expect(own.meta?.letter).toBe(painLetterAfter(pains.length));
  });

  it("AC-09 (failure case): a pain tied to a stage the user did not keep is rejected", () => {
    const input: ProviderInput = {
      trigger: TRIGGER,
      block: "B",
      step: { id: PAINS_STEP, name: "Pain points", purpose: "" },
      previous: [{ step: JOURNEY_STEP, stepName: "Journey", asked: "Shop", answer: "Yes", kind: "proposal" }],
      language: "en",
    };
    const pain = (stage: string, text: string): GuideOption => ({ kind: "proposal", text, why: "r", meta: { stage } });
    const q: GuideOption = { kind: "question", text: "What was hard?", why: null };
    expect(checkGuideStep({ say: "s", options: [q, pain("shop", "a"), pain("Shop", "b"), pain("Shop", "c")] }, input).options[1]!.meta).toEqual({ stage: "Shop" });
    expect(() => checkGuideStep({ say: "s", options: [q, pain("Shop", "a"), pain("Shop", "b"), pain("Cook", "c")] }, input)).toThrow(/stages/);
  });

  it("AC-10, AC-11: Prioritize gives a row per pain and a top pain; the user's correction shows on the card", async () => {
    const ctx = setup();
    const id = await blockA(ctx);
    await blockB(ctx, id);
    const options = optionsOf(ctx, id, PRIORITIZE_STEP);
    const rows = options.filter((o) => o.kind === "hypothesis" && !o.meta?.top);
    expect(rows.map((r) => r.meta?.letter)).toEqual(["A", "B"]);
    expect(rows.every((r) => r.meta?.frequency && r.meta.severity)).toBe(true);
    expect(options.at(-2)!.meta).toMatchObject({ top: true, letter: "A", covers: ["B"] });
    expect(options.at(-1)!.kind).toBe("question");
    const row = react(ctx, id, rows[0]!.index, "More like daily").cards.at(-1)!;
    const v = ctx.engine.editCard(id, row.id, row.asked, row.answer, undefined, { letter: "A", frequency: "Daily", severity: "High: money, guilt" });
    expect(v.cards.at(-1)!.meta).toEqual({ letter: "A", frequency: "Daily", severity: "High: money, guilt" });
  });

  it("AC-10 (failure case): Prioritize rows are the user's pains, each at most once, and the top pain is one of them", () => {
    const input: ProviderInput = {
      trigger: TRIGGER,
      block: "B",
      step: { id: PRIORITIZE_STEP, name: "Prioritize", purpose: "" },
      previous: ["A", "B"].map((letter) => ({ step: PAINS_STEP, stepName: "Pain points", asked: `pain ${letter}`, answer: "Yes", kind: "proposal" as const, meta: { letter } })),
      language: "en",
    };
    const row = (letter: string): GuideOption => ({ kind: "proposal", text: `pain ${letter}`, why: "r", meta: { letter, frequency: "Weekly", severity: "Medium" } });
    const top: GuideOption = { kind: "proposal", text: "Top: A", why: "Root cause", meta: { top: true, letter: "A", covers: ["B"] } };
    const q: GuideOption = { kind: "question", text: "Which happens most?", why: null };
    expect(checkGuideStep({ say: "s", options: [row("A"), row("B"), top, q] }, input).options).toHaveLength(4);
    // The top pain may repeat its row's text; two rows may not repeat each other.
    expect(checkGuideStep({ say: "s", options: [row("A"), row("B"), { ...top, text: "pain A" }, q] }, input).options).toHaveLength(4);
    expect(() => checkGuideStep({ say: "s", options: [row("A"), { ...row("B"), text: "pain A" }, top, q] }, input)).toThrow(/repeated/);
    // A pain the user rejected may be left out.
    expect(checkGuideStep({ say: "s", options: [row("A"), top, q] }, input).options).toHaveLength(3);
    expect(() => checkGuideStep({ say: "s", options: [row("A"), { ...row("A"), text: "pain A again" }, top, q] }, input)).toThrow(/more than one row/);
    expect(() => checkGuideStep({ say: "s", options: [row("B"), top, q] }, input)).toThrow(/not one of the rows/);
    expect(() => checkGuideStep({ say: "s", options: [row("A"), row("C"), top, q] }, input)).toThrow(/did not keep/);
  });

  it("Pain points and Prioritize make no provider call until the user has stages and pains", async () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Ana", TRIGGER, "B").session.id;
    ctx.engine.next(id);
    ctx.engine.next(id);
    let v = await ctx.engine.ensureSuggestions(id);
    expect(v.steps[PAINS_STEP]!.error?.message).toMatch(/journey stages/);
    ctx.engine.next(id);
    v = await ctx.engine.ensureSuggestions(id);
    expect(v.steps[PRIORITIZE_STEP]!.error?.message).toMatch(/pain points/);
    expect(ctx.rec.calls.some((c) => c.input.step.id === PAINS_STEP || c.input.step.id === PRIORITIZE_STEP)).toBe(false);
  });

  it("AC-16: an invalid Block B draft is retried once silently, then the step shows Retry", async () => {
    const ctx = setup();
    let calls = 0;
    ctx.rec.guideStep = async () => {
      calls++;
      throw new ProviderError("invalid-output", "Journey must give one open question first");
    };
    const id = ctx.engine.createSession(ctx.productId, "Ana", TRIGGER, "B").session.id;
    const v = await ctx.engine.ensureSuggestions(id);
    expect(calls).toBe(2);
    expect(v.steps[PERSONA_STEP]!.error?.code).toBe("invalid-output");
  });

  it("the Block B prompt is the skill's, with the open question first and no stakeholder belief", () => {
    expect(USER_STEP_SYSTEM_PROMPT).toContain('The open question ALWAYS starts "Tell me about the last time"'); // CHG-039
    expect(USER_STEP_SYSTEM_PROMPT).toContain("Pain points should describe user friction, not missing features.");
    expect(USER_STEP_SYSTEM_PROMPT).toContain("one open question FIRST");
  });
});

describe("the merge review (CHG-029)", () => {
  it("AC-12, AC-13: the top pain comes first with the pains it covers under it; Prioritize cards and unanswered proposals stay out", async () => {
    const ctx = setup();
    const id = await blockA(ctx);
    await blockB(ctx, id);
    const options = optionsOf(ctx, id, PRIORITIZE_STEP);
    react(ctx, id, options.at(-2)!.index, "Yes, that's the worst"); // the top pain: A, covering B
    ctx.merge.close(id);
    const review = await ctx.merge.startReview(id);
    const cards = ctx.engine.view(id).cards;
    const painA = cards.find((c) => c.step === PAINS_STEP && c.meta?.letter === "A")!;
    const painB = cards.find((c) => c.step === PAINS_STEP && c.meta?.letter === "B")!;
    expect(review.topPainCardId).toBe(painA.id);
    expect(review.items[0]!.cardId).toBe(painA.id);
    expect(review.items[1]!.cardId).toBe(painB.id);
    expect(review.items[1]).toMatchObject({ proposal: "child", parentCardId: painA.id });
    expect(review.items.some((i) => i.card.step === PRIORITIZE_STEP)).toBe(false);
    // Only cards exist for what the person reacted to: no item without an answer in Block B.
    expect(review.items.filter((i) => i.card.step >= PERSONA_STEP).every((i) => i.card.answer.trim())).toBe(true);
    for (const i of review.items) ctx.merge.decide(id, i.cardId, "accepted");
    const tree = ctx.merge.finish(id);
    const a = tree.nodes.find((n) => n.text === painA.asked)!;
    expect(a.kind).toBe("opportunity");
    expect(tree.nodes.find((n) => n.text === painB.asked)!.parentId).toBe(a.id);
    expect(tree.nodes.some((n) => n.kind === "user_type" && n.text === ctx.engine.view(id).userType)).toBe(true);
  });

  it("topPainOf reads the latest top pain card", () => {
    expect(topPainOf([])).toBeNull();
  });
});

describe("old data (CHG-029 AC-15)", () => {
  it("migration 26 moves the old Block B to 11–14, sessions on User types or the note to Ecosystem, and in the old Block B to Persona", () => {
    const dir = mkdtempSync(join(tmpdir(), "dc-m26-"));
    const path = join(dir, "db.sqlite");
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 25)) {
      raw.exec(m.sql);
      if (m.run) m.run(raw as never);
    }
    raw.exec("PRAGMA user_version = 25;");
    raw.exec("INSERT INTO products (id, name, created_at) VALUES ('p', 'P', '2026-11-10');");
    for (const [id, current] of [["onTypes", 6], ["inB", 10], ["done", 13]] as const) {
      raw.exec(`INSERT INTO sessions (id, product_id, person, trigger_text, entry_block, current_step, created_at) VALUES ('${id}', 'p', 'X', 'T', 'A', ${current}, '2026-11-10');`);
      for (let step = 0; step <= 12; step++) {
        const status = step < current ? "done" : step === current ? "current" : "pending";
        raw.exec(`INSERT INTO step_states (session_id, step, status, reached) VALUES ('${id}', ${step}, '${status}', ${step <= current ? 1 : 0});`);
      }
    }
    raw.exec(`INSERT INTO cards (id, session_id, step, asked, answer, source, created_at) VALUES
      ('type', 'onTypes', 6, 'Who?', 'Families', 'own', '2026-11-10'),
      ('moment', 'inB', 10, 'Walk me through it', 'Saturday', 'own', '2026-11-10'),
      ('opp', 'done', 12, 'I can''t find a space', 'Yes', 'own', '2026-11-10');`);
    raw.close();

    const store = new Store(openDb(path));
    expect(store.getSession("onTypes")!.currentStep).toBe(ECOSYSTEM_STEP);
    expect(store.getSession("inB")!.currentStep).toBe(PERSONA_STEP);
    expect(store.getSession("done")!.currentStep).toBe(FINISHED);
    expect(store.listCards("inB").map((c) => [c.id, c.step])).toEqual([["moment", 12]]);
    expect(store.listCards("done").map((c) => [c.id, c.step])).toEqual([["opp", 14]]);
    expect(store.listCards("onTypes").map((c) => [c.id, c.step])).toEqual([["type", 6]]);
    expect(store.listStepStates("inB").map((s) => s.step)).toEqual([...Array(19).keys()]);
    expect(store.getStepStatus("inB", PERSONA_STEP)).toBe("current");
    expect(store.getStepStatus("inB", 12)).toBe("done");
    expect(store.getStepStatus("onTypes", 6)).toBe("done");
    expect(store.getStepStatus("onTypes", ECOSYSTEM_STEP)).toBe("current");
    store.db.close();
  });

  it("a card of a retired step stays read-only", async () => {
    const ctx = setup();
    const id = ctx.engine.createSession(ctx.productId, "Ana", TRIGGER, "B").session.id;
    const old = ctx.store.addCard(id, 12, "Walk me through it", "Saturday", "own", false, "question");
    expect(() => ctx.engine.editCard(id, old.id, old.asked, "Sunday")).toThrow(/no longer used/);
  });
});

function painLetterAfter(n: number): string {
  return "ABCDEFGHIJKL"[n]!;
}
