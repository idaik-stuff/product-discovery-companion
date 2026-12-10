import { describe, expect, it } from "vitest";
import type { ProviderInput } from "../src/shared/types.ts";
import { FINISHED, JOURNEY_STEP, PAINS_STEP, PERSONA_STEP, PRIORITIZE_STEP } from "../src/shared/steps.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type BoardOppsInput, type ClassifyInput, type Classification, type ProviderCallOptions, ProviderError, checkJourneyDraft, checkOppsDraft } from "../src/server/providers/types.ts";
import { makeEngine } from "./helpers.ts";

/** CHG-040a: steps 9 and 10 as the trio's interview board. Test names carry the spec's AC ids. */

const STORY = "Last Sunday I did the big shop and put the new things at the front. On Wednesday I opened the fridge and saw nothing quick, so I ordered a takeaway. Then on Friday I found two yoghurts gone off at the back and threw them out.";

/** The simulated Guide; it records what each board call receives, and its classification can fail. */
class Recorder extends SimulatedProvider {
  override readonly id = "recorder" as "simulated";
  journeyInputs: ProviderInput[] = [];
  oppsInputs: BoardOppsInput[] = [];
  classifyInputs: ClassifyInput[] = [];
  failClassify = false;
  override async draftJourney(input: ProviderInput, options: ProviderCallOptions) {
    this.journeyInputs.push(input);
    return super.draftJourney(input, options);
  }
  override async draftOpportunities(input: BoardOppsInput, options: ProviderCallOptions) {
    this.oppsInputs.push(input);
    return super.draftOpportunities(input, options);
  }
  override async classifyOpportunity(input: ClassifyInput, options: ProviderCallOptions): Promise<Classification> {
    this.classifyInputs.push(input);
    if (this.failClassify) throw new ProviderError("unavailable", "down");
    return super.classifyOpportunity(input, options);
  }
}

async function atBoard() {
  const rec = new Recorder();
  const ctx = makeEngine([rec]);
  ctx.settings.update({ provider: rec.id });
  const productId = ctx.store.createProduct("Fridge").id;
  const id = ctx.engine.createSession(productId, "Ana", "A smart fridge", "B").session.id;
  ctx.engine.addAnswer(id, STORY, "Tell me about the last time you found food you'd forgotten at the back of the fridge?");
  await ctx.engine.settle();
  ctx.engine.next(id);
  return { ...ctx, rec, id, productId };
}

/** Step 10 with the model's draft; unless `keepPick`, the trio has unticked the model's pick (CHG-047). */
async function atOpps(keepPick = false) {
  const ctx = await atBoard();
  await ctx.engine.ensureSuggestions(ctx.id);
  ctx.engine.next(ctx.id);
  const v = await ctx.engine.ensureSuggestions(ctx.id);
  if (!keepPick) for (const o of v.board!.opps.filter((x) => x.ticked)) ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: o.id, ticked: false });
  return ctx;
}

const storyInput = (): ProviderInput => ({ trigger: "A smart fridge", block: "B", step: { id: JOURNEY_STEP, name: "Journey", purpose: "" }, previous: [{ step: PERSONA_STEP, stepName: "Story", asked: "Tell me about the last time?", answer: STORY, kind: "question" }], language: "en" });
const stage = (name: string, facts: string[]) => ({ name, why: "Because.", facts });
const GOOD_STAGES = [stage("Shop", ["I did the big shop"]), stage("Put away", ["put the new things at the front"]), stage("Decide dinner", ["saw nothing quick"]), stage("Clear out", ["threw them out"])];

describe("step 9, the journey (CHG-040a)", () => {
  it("AC-01, AC-02: step 9 is the trio's board: no suggestions to the user; the draft gives stages with the user's own words under them", async () => {
    const ctx = await atBoard();
    const v = await ctx.engine.ensureSuggestions(ctx.id);
    expect(v.currentStep).toBe(JOURNEY_STEP);
    expect(v.steps[JOURNEY_STEP]!.suggestions).toBeNull();
    const board = v.board!;
    expect(board.stages.length).toBeGreaterThanOrEqual(4);
    expect(board.stages.length).toBeLessThanOrEqual(6);
    for (const st of board.stages) expect(board.facts.some((f) => f.stageId === st.id)).toBe(true);
    expect(board.facts.every((f) => f.inStory && f.by === "model")).toBe(true);
    // The draft receives the step 8 cards only.
    expect(ctx.rec.journeyInputs).toHaveLength(1);
    expect(ctx.rec.journeyInputs[0]!.previous.map((p) => p.step)).toEqual([PERSONA_STEP]);
    // Drafted once, then fixed.
    await ctx.engine.ensureSuggestions(ctx.id);
    expect(ctx.rec.journeyInputs).toHaveLength(1);
  });

  it("AC-03: a fact not in the user's answers is left out, and so is a stage left with no fact; fewer than four stages is invalid", () => {
    expect(checkJourneyDraft({ stages: GOOD_STAGES }, storyInput()).stages).toHaveLength(4);
    // A paraphrase is left out; the stage keeps its facts in the user's words.
    const mixed = checkJourneyDraft({ stages: [...GOOD_STAGES.slice(0, 3), stage("Clear out", ["Earlier they tried a shared notes app", "threw them out"])] }, storyInput());
    expect(mixed.stages[3]!.facts).toEqual(["threw them out"]);
    // A stage with no fact left is left out; with five proposed, four remain.
    const five = [...GOOD_STAGES, stage("Clean", ["she cleaned the whole fridge"])];
    expect(checkJourneyDraft({ stages: five }, storyInput()).stages.map((s) => s.name)).toEqual(["Shop", "Put away", "Decide dinner", "Clear out"]);
    // Below four stages, the draft is invalid and says why.
    expect(() => checkJourneyDraft({ stages: [...GOOD_STAGES.slice(0, 3), stage("Clear out", ["she cleaned the whole fridge"])] }, storyInput())).toThrow(/not in the user's answers/);
    expect(() => checkJourneyDraft({ stages: [...GOOD_STAGES.slice(0, 3), stage("Clear out", [])] }, storyInput())).toThrow(/no fact/);
    expect(() => checkJourneyDraft({ stages: GOOD_STAGES.slice(0, 3) }, storyInput())).toThrow(/4 to 6 stages/);
    // A proposed story the user reacted to ("Agreed") is their words: its excerpts are facts (2026-11-14).
    const told = "Two weeks ago my partner and I were at the store and I couldn't remember if we still had yogurt. At home we already had six. Once I tried a shared grocery list app.";
    const agreed: ProviderInput = { ...storyInput(), previous: [{ step: PERSONA_STEP, stepName: "Story", asked: told, answer: "Agreed", kind: "proposal" }] };
    const fromStory = [stage("Shop", ["Two weeks ago my partner and I were at the store"]), stage("Doubt", ["I couldn't remember if we still had yogurt"]), stage("Home", ["At home we already had six"]), stage("Before", ["Once I tried a shared grocery list app"])];
    expect(checkJourneyDraft({ stages: fromStory }, agreed).stages).toHaveLength(4);
    // A question's text is never the user's words.
    expect(() => checkJourneyDraft({ stages: fromStory }, { ...agreed, previous: [{ ...agreed.previous[0]!, kind: "question" }] })).toThrow(/not in the user's answers/);
    // Case and punctuation do not matter; the words do.
    expect(checkJourneyDraft({ stages: [...GOOD_STAGES.slice(0, 3), stage("Clear out", ["Threw them out."])] }, storyInput()).stages[3]!.facts).toEqual(["Threw them out."]);
  });

  it("AC-04: a fact the trio types that is not in the story is kept, with the warning, and carries the person icon", async () => {
    const ctx = await atBoard();
    const v0 = await ctx.engine.ensureSuggestions(ctx.id);
    const first = v0.board!.stages[0]!;
    const v = ctx.engine.applyBoard(ctx.id, { op: "addFact", stageId: first.id, text: "The kids never check dates" });
    const fact = v.board!.facts.at(-1)!;
    expect(fact).toMatchObject({ text: "The kids never check dates", by: "team", inStory: false });
    const renamed = ctx.engine.applyBoard(ctx.id, { op: "renameStage", stageId: first.id, name: "Shop for the week" }).board!.stages[0]!;
    expect(renamed).toMatchObject({ name: "Shop for the week", by: "team" });
  });
});

describe("step 10, the opportunities and the ★ top (CHG-040a)", () => {
  it("AC-05: the draft proposes needs, pains and desires on the stages, with frequency, severity and the model's open advice", async () => {
    const ctx = await atOpps(true);
    const board = ctx.engine.view(ctx.id).board!;
    expect(board.opps.length).toBeGreaterThanOrEqual(3);
    expect(board.opps.every((o) => o.kind !== null && o.kind !== "solution" && o.frequency && o.severity && o.frequencyBy === "model")).toBe(true);
    expect(new Set(board.opps.map((o) => o.kind))).toEqual(new Set(["pain", "need", "desire"]));
    expect(board.opps.some((o) => o.modelTick)).toBe(true);
    expect(board.advice).not.toBeNull();
    // It receives the stages, what the user said under them and the product goal, nothing else.
    const input = ctx.rec.oppsInputs[0]!;
    expect(Object.keys(input).sort()).toEqual(["productGoal", "stages", "trigger"]);
    expect(input.stages.map((s) => s.name)).toEqual(board.stages.map((s) => s.name));
  });

  it("CHG-047 AC-01, AC-03: the model's ticks come ticked and its ★ top is the top, once; the trio's changes stay", async () => {
    const ctx = await atOpps(true);
    let board = ctx.engine.view(ctx.id).board!;
    expect(board.opps.map((o) => o.ticked)).toEqual(board.opps.map((o) => o.modelTick));
    expect(board.top?.oppId).toBe(board.advice!.topId);
    expect(board.top!.covers).toEqual([]); // owner 2026-11-17: the model's "also improves" is not applied
    // AC-02: another ticked one becomes the top; one ★ only.
    const other = board.opps.find((o) => o.ticked && o.id !== board.top!.oppId)!;
    board = ctx.engine.applyBoard(ctx.id, { op: "setTop", oppId: other.id, covers: [] }).board!;
    expect(board.top).toEqual({ oppId: other.id, covers: [] });
    // AC-03: the trio's changes stay; the pick is not applied again.
    const first = board.opps.find((o) => o.ticked)!;
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: first.id, ticked: false });
    await ctx.engine.ensureSuggestions(ctx.id);
    board = ctx.engine.view(ctx.id).board!;
    expect(board.opps.find((o) => o.id === first.id)!.ticked).toBe(false);
    expect(board.top?.oppId).toBe(first.id === other.id ? undefined : other.id);
  });

  it("the opportunities draft check: a kind each, no solution words, the fixed scales, journey order, and a ★ top among the ticked", () => {
    const input: BoardOppsInput = { trigger: "A smart fridge", productGoal: "Fewer takeaways", stages: [{ name: "Shop", facts: ["big shop"] }, { name: "Dinner", facts: ["nothing quick"] }] };
    const pain = (stage: number, text: string, extra = {}) => ({ stage, kind: "pain", text, why: "Said so.", frequency: "Weekly", frequencyWhy: "Weekly.", severity: "High", severityWhy: "Bad.", tick: true, ...extra });
    const top = { opp: 1, covers: [2], why: "Moves the goal.", wrongIf: "Others rarely." };
    expect(checkOppsDraft({ opps: [pain(1, "Forgets what is there"), pain(2, "Needs to know what is left", { kind: "need" }), pain(2, "Would like dinner to feel calmer", { kind: "desire" })], top }, input).opps.map((o) => o.kind)).toEqual(["pain", "need", "desire"]);
    expect(() => checkOppsDraft({ opps: [pain(1, "A", { kind: "solution" }), pain(2, "B"), pain(2, "C")], top }, input)).toThrow(/kind/);
    expect(() => checkOppsDraft({ opps: [pain(1, "No app to track food"), pain(2, "Sees nothing quick"), pain(2, "Gives up")], top }, input)).toThrow(/solution/);
    expect(() => checkOppsDraft({ opps: [pain(1, "A", { frequency: "Often" }), pain(2, "B"), pain(2, "C")], top }, input)).toThrow(/frequency/);
    expect(() => checkOppsDraft({ opps: [pain(2, "A"), pain(1, "B"), pain(2, "C")], top }, input)).toThrow(/journey order/);
    expect(() => checkOppsDraft({ opps: [pain(1, "A", { tick: false }), pain(2, "B"), pain(2, "C")], top }, input)).toThrow(/★ top is not one/);
  });

  it("AC-06: the trio ticks what they heard; unticking the ★ top clears it", async () => {
    const ctx = await atOpps();
    const [a, b] = ctx.engine.view(ctx.id).board!.opps;
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: a!.id, ticked: true });
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: b!.id, ticked: true });
    let board = ctx.engine.applyBoard(ctx.id, { op: "setTop", oppId: a!.id, covers: [b!.id] }).board!;
    expect(board.top).toEqual({ oppId: a!.id, covers: [b!.id] });
    board = ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: a!.id, ticked: false }).board!;
    expect(board.top).toBeNull();
  });

  it("AC-07: an opportunity the trio adds is ticked and classified by the model from its text, stage and that stage's facts; a click changes its kind", async () => {
    const ctx = await atOpps();
    const st = ctx.engine.view(ctx.id).board!.stages[0]!;
    ctx.engine.applyBoard(ctx.id, { op: "addOpp", stageId: st.id, text: "They need to plan the week's meals in one go" });
    let opp = ctx.engine.view(ctx.id).board!.opps.at(-1)!;
    expect(opp).toMatchObject({ added: true, ticked: true, by: "team" });
    await ctx.engine.settle();
    opp = ctx.engine.view(ctx.id).board!.opps.at(-1)!;
    expect(opp).toMatchObject({ kind: "need", kindBy: "model" });
    expect(ctx.rec.classifyInputs.at(-1)).toEqual({ text: "They need to plan the week's meals in one go", stage: st.name, facts: ctx.engine.view(ctx.id).board!.facts.filter((f) => f.stageId === st.id).map((f) => f.text) });
    opp = ctx.engine.applyBoard(ctx.id, { op: "setKind", oppId: opp.id, kind: "desire" }).board!.opps.at(-1)!;
    expect(opp).toMatchObject({ kind: "desire", kindBy: "team" });
    // The model's proposals have the kind it gave; a click changes it too.
    const first = ctx.engine.applyBoard(ctx.id, { op: "setKind", oppId: ctx.engine.view(ctx.id).board!.opps[0]!.id, kind: "need" }).board!.opps[0]!;
    expect(first).toMatchObject({ kind: "need", kindBy: "team" });
  });

  it("AC-07b: a solution cannot be ticked; reworded as a need, it is classified again; a failed call shows ? with Retry", async () => {
    const ctx = await atOpps();
    const st = ctx.engine.view(ctx.id).board!.stages[1]!;
    ctx.engine.applyBoard(ctx.id, { op: "addOpp", stageId: st.id, text: "An app that lists what's in the fridge" });
    await ctx.engine.settle();
    let opp = ctx.engine.view(ctx.id).board!.opps.at(-1)!;
    expect(opp).toMatchObject({ kind: "solution", ticked: false });
    expect(opp.kindWhy).toBeTruthy();
    expect(() => ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: opp.id, ticked: true })).toThrow(/solution cannot be ticked/);
    expect(() => ctx.engine.applyBoard(ctx.id, { op: "setTop", oppId: opp.id, covers: [] })).toThrow(/★ top/);
    ctx.engine.applyBoard(ctx.id, { op: "editOpp", oppId: opp.id, text: "They need to know what is in the fridge" });
    await ctx.engine.settle();
    opp = ctx.engine.view(ctx.id).board!.opps.at(-1)!;
    expect(opp.kind).toBe("need");
    expect(ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: opp.id, ticked: true }).board!.opps.at(-1)!.ticked).toBe(true);

    ctx.rec.failClassify = true;
    ctx.engine.applyBoard(ctx.id, { op: "addOpp", stageId: st.id, text: "Cannot tell what has gone off" });
    await ctx.engine.settle();
    let board = ctx.engine.view(ctx.id).board!;
    const failed = board.opps.at(-1)!;
    expect(failed.kind).toBeNull();
    expect(board.classify[failed.id]).toEqual({ pending: false, error: "down" });
    ctx.rec.failClassify = false;
    ctx.engine.applyBoard(ctx.id, { op: "classify", oppId: failed.id });
    await ctx.engine.settle();
    board = ctx.engine.view(ctx.id).board!;
    expect(board.opps.at(-1)!.kind).toBe("pain");
    expect(board.classify[failed.id]).toBeUndefined();
  });

  it("AC-08: the board cannot be finished with nothing ticked or no ★ top; Finish writes the cards and finishes the session", async () => {
    const ctx = await atOpps();
    const board = ctx.engine.view(ctx.id).board!;
    expect(() => ctx.engine.finishBoard(ctx.id)).toThrow(/Tick at least one/);
    const [a, b, c] = board.opps;
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: a!.id, ticked: true });
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: b!.id, ticked: true });
    expect(() => ctx.engine.finishBoard(ctx.id)).toThrow(/★ top/);
    ctx.engine.applyBoard(ctx.id, { op: "setFrequency", oppId: b!.id, value: "Daily" });
    ctx.engine.applyBoard(ctx.id, { op: "setTop", oppId: b!.id, covers: [a!.id] });
    const v = ctx.engine.finishBoard(ctx.id);
    expect(v.currentStep).toBe(FINISHED);
    expect(v.board!.finished).toBe(true);
    const cards = v.cards;
    const stages = cards.filter((x) => x.step === JOURNEY_STEP && x.kind === "proposal");
    expect(stages.map((x) => x.asked)).toEqual(board.stages.map((s) => s.name));
    expect(cards.filter((x) => x.step === JOURNEY_STEP && x.meta?.fact).length).toBe(board.facts.length);
    const opps = cards.filter((x) => x.step === PAINS_STEP);
    expect(opps.map((x) => x.asked)).toEqual([a!.text, b!.text]);
    expect(opps.map((x) => x.tag)).toEqual([a!.kind, b!.kind]); // the kind goes to the card as its tag
    expect(opps.some((x) => x.asked === c!.text)).toBe(false);
    const rows = cards.filter((x) => x.step === PRIORITIZE_STEP);
    expect(rows.find((x) => x.meta?.letter === b!.letter && !x.meta.top)!.meta!.frequency).toBe("Daily");
    expect(rows.find((x) => x.meta?.top)!.meta).toMatchObject({ top: true, letter: b!.letter, covers: [a!.letter] });

    // Back from a finished board reopens it; its cards go until Finish writes them again.
    const back = ctx.engine.previous(ctx.id);
    expect(back.currentStep).toBe(PAINS_STEP);
    expect(back.board!.finished).toBe(false);
    expect(back.cards.some((x) => x.step >= JOURNEY_STEP && x.step <= PRIORITIZE_STEP)).toBe(false);
    expect(back.board!.top!.oppId).toBe(b!.id);
  });

  it("AC-10: in the merge review, ticked opportunities and what the user said are proposed under their stage; the ★ top comes first; step 11 cards are no nodes", async () => {
    const ctx = await atOpps();
    const board = ctx.engine.view(ctx.id).board!;
    const [a, b] = board.opps;
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: a!.id, ticked: true });
    ctx.engine.applyBoard(ctx.id, { op: "tick", oppId: b!.id, ticked: true });
    ctx.engine.applyBoard(ctx.id, { op: "setTop", oppId: b!.id, covers: [] });
    ctx.engine.finishBoard(ctx.id);
    const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
    merge.close(ctx.id);
    const review = await merge.startReview(ctx.id);
    expect(review.items[0]!.card.asked).toBe(b!.text);
    expect(review.items.some((i) => i.card.step === PRIORITIZE_STEP)).toBe(false);
    const kinds = new Map(review.items.map((i) => [i.card.meta?.fact ? "fact" : i.card.step === PAINS_STEP ? "opp" : "stage", i.nodeKind]));
    expect(kinds.get("fact")).toBe("context");
    expect(kinds.get("opp")).toBe("opportunity");
    expect(kinds.get("stage")).toBe("moment");
    const stageCard = review.items.find((i) => i.card.step === JOURNEY_STEP && i.card.kind === "proposal" && i.card.asked === board.stages.find((s) => s.id === a!.stageId)!.name)!;
    const oppItem = review.items.find((i) => i.card.asked === a!.text)!;
    expect(oppItem).toMatchObject({ proposal: "child", parentCardId: stageCard.cardId });
  });

  it("Next past step 10 leaves the board unfinished, with no cards; Previous reopens it", async () => {
    const ctx = await atOpps();
    const v = ctx.engine.next(ctx.id);
    expect(v.currentStep).toBe(FINISHED);
    expect(v.cards.some((c) => c.step >= JOURNEY_STEP)).toBe(false);
    expect(ctx.engine.previous(ctx.id).currentStep).toBe(PAINS_STEP);
  });

  it("CHG-050: going back from a finished board to step 8 reopens the board; its cards wait for Finish", async () => {
    const ctx = await atOpps(true);
    ctx.engine.finishBoard(ctx.id);
    const v = ctx.engine.goTo(ctx.id, PERSONA_STEP);
    expect(v.currentStep).toBe(PERSONA_STEP);
    expect(v.board!.finished).toBe(false);
    expect(v.cards.some((c) => c.step >= JOURNEY_STEP && c.step <= PRIORITIZE_STEP)).toBe(false);
    expect(v.cards.some((c) => c.step === PERSONA_STEP)).toBe(true);
    expect(() => ctx.engine.goTo(ctx.id, PRIORITIZE_STEP)).toThrow(expect.objectContaining({ status: 409 }));
  });
});
