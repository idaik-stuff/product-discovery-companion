import { describe, expect, it } from "vitest";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { type MomentPick, type MomentPickInput, type OpportunityPick, type PickInput, type ProviderCallOptions, ProviderError, checkMomentPick, checkPick } from "../src/server/providers/types.ts";
import { PERSONA_STEP } from "../src/shared/steps.ts";
import { makeEngine } from "./helpers.ts";

/**
 * CHG-040b and CHG-041: the merge board, its two rounds (the moment, then the target inside it)
 * and Finish merge → find solutions. Test names carry CHG-041's AC ids unless they say CHG-040b.
 */

const TRIGGER = "A smart fridge";
const STORY = "Last Sunday I did the big shop and put the new things at the front. On Wednesday I opened the fridge and saw nothing quick, so I ordered a takeaway. Then on Friday I found two yoghurts gone off at the back and threw them out.";

class Picker extends SimulatedProvider {
  override readonly id = "picker" as "simulated";
  oppInputs: PickInput[] = [];
  momentInputs: MomentPickInput[] = [];
  failMoment = false;
  failOpp = false;
  override async pickOpportunity(input: PickInput, options: ProviderCallOptions): Promise<OpportunityPick> {
    this.oppInputs.push(input);
    if (this.failOpp) throw new ProviderError("unavailable", "down");
    return super.pickOpportunity(input, options);
  }
  override async pickMoment(input: MomentPickInput, options: ProviderCallOptions): Promise<MomentPick> {
    this.momentInputs.push(input);
    if (this.failMoment) throw new ProviderError("unavailable", "down");
    return super.pickMoment(input, options);
  }
}

function setup() {
  const rec = new Picker();
  const ctx = makeEngine([rec]);
  ctx.settings.update({ provider: rec.id });
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const productId = ctx.store.createProduct("Fridge").id;
  const owner = ctx.engine.createSession(productId, "Owner", TRIGGER, "A").session.id;
  while (ctx.engine.view(owner).currentStep < PERSONA_STEP) ctx.engine.next(owner);
  ctx.engine.setUserPerson(owner, "Ana");
  /**
   * Runs one interview to a finished board: ticks the first two opportunities, adds the trio's own
   * one in the second one's stage (so that moment has two), ★ on the second.
   */
  const interview = async (id: string) => {
    ctx.engine.addAnswer(id, STORY, "Tell me about the last time you found food you'd forgotten?");
    await ctx.engine.settle();
    ctx.engine.next(id);
    await ctx.engine.ensureSuggestions(id);
    ctx.engine.next(id);
    const v = await ctx.engine.ensureSuggestions(id);
    const [a, b] = v.board!.opps;
    // CHG-047: the model's pick comes ticked; the trio unticks it and ticks its own.
    for (const o of v.board!.opps.filter((x) => x.ticked)) ctx.engine.applyBoard(id, { op: "tick", oppId: o.id, ticked: false });
    ctx.engine.applyBoard(id, { op: "tick", oppId: a!.id, ticked: true });
    ctx.engine.applyBoard(id, { op: "tick", oppId: b!.id, ticked: true });
    ctx.engine.applyBoard(id, { op: "addOpp", stageId: b!.stageId, text: "They need to know what is left before dinner" });
    await ctx.engine.settle();
    ctx.engine.applyBoard(id, { op: "setTop", oppId: b!.id, covers: [] });
    ctx.engine.finishBoard(id);
    merge.close(id);
  };
  return { ...ctx, rec, merge, priorities, productId, owner, interview };
}

describe("the merge board: the moment, then the target (CHG-041)", () => {
  it("AC-01, AC-02, AC-04: one moment ticked (the model's pick); inside it, the target ticked with its why; the four factors come suggested (CHG-051)", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    const b = (await ctx.merge.startReview(ctx.owner)).board!;
    expect(b.moments).toHaveLength(b.stages.length);
    expect(b.moment.pick).not.toBeNull();
    expect(b.moment.choice).toEqual({ key: b.moment.pick!.key, by: "model" });
    const busiest = b.moments.find((m) => m.opps === 2)!;
    expect(b.moment.pick!.key).toBe(busiest.stageKey); // the ★ top's moment, with two opportunities
    expect(busiest).toMatchObject({ users: 1, topFor: 1 });
    const t = b.target!;
    expect(t.stageKey).toBe(busiest.stageKey);
    expect(t.rows).toHaveLength(2);
    expect(t.choice).toEqual({ key: t.pick!.key, reason: t.pick!.why, by: "model" });
    // CHG-051 (replaces "start empty"): the model's levels, suggested, where the column has data.
    for (const r of t.rows) {
      expect(t.suggested[r.key]!.size).toMatchObject({ level: expect.any(String), why: expect.any(String) });
      expect(t.ratings[r.key]!.size).toBe(t.suggested[r.key]!.size!.level);
      expect(t.suggested[r.key]!.market).toBeUndefined(); // no alternatives in the tree: "?", no level
    }
    // Each row's data is built in code; the evidence is what the tellers said in that stage.
    expect(t.rows[0]!.size).toMatch(/^1 of 1 users/);
    expect(t.rows[0]!.market).toEqual([]);
    expect(t.rows.every((r) => r.evidence.every((e) => e.person === "Ana"))).toBe(true);
    // The moment pick sees the moments' summaries; the opportunity pick only that moment's opportunities.
    expect(Object.keys(ctx.rec.momentInputs[0]!).sort()).toEqual(["moments", "productGoal"]);
    expect(ctx.rec.oppInputs.at(-1)!.opps.map((o) => o.text)).toEqual(t.rows.map((r) => r.text));
  });

  it("AC-03: ticking another moment; the model picks inside it once, and the earlier moment's tick is kept", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    let b = (await ctx.merge.startReview(ctx.owner)).board!;
    const first = b.target!;
    const other = first.rows.find((r) => r.key !== first.choice!.key)!;
    ctx.merge.setTarget(ctx.owner, other.key, "Ana meets it every week.");
    const elsewhere = b.moments.find((m) => m.opps > 0 && m.stageKey !== b.moment.choice!.key)!;
    b = (await ctx.merge.setMoment(ctx.owner, elsewhere.stageKey)).board!;
    expect(b.moment.choice).toEqual({ key: elsewhere.stageKey, by: "team" });
    expect(b.target!.stageKey).toBe(elsewhere.stageKey);
    expect(b.target!.choice!.by).toBe("model"); // AC-06: one opportunity there, picked, to confirm
    expect(b.target!.rows).toHaveLength(1);
    b = (await ctx.merge.setMoment(ctx.owner, first.stageKey)).board!;
    expect(b.target!.choice).toEqual({ key: other.key, reason: "Ana meets it every week.", by: "team" });
    await expect(ctx.merge.setMoment(ctx.owner, b.moments.find((m) => m.opps === 0)?.stageKey ?? "nope")).rejects.toThrow(/has opportunities/);
  });

  it("AC-05, AC-07: another target leaves why empty until written; the four factors become the target's ratings; Finish sets the target", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    const t = (await ctx.merge.startReview(ctx.owner)).board!.target!;
    const other = t.rows.find((r) => r.key !== t.choice!.key)!;
    expect(ctx.merge.setTarget(ctx.owner, other.key).board!.target!.choice).toEqual({ key: other.key, reason: "", by: "team" });
    expect(() => ctx.merge.finishBoard(ctx.owner)).toThrow(/why this opportunity/);
    ctx.merge.setTarget(ctx.owner, other.key, "It blocks dinner most days.");
    ctx.merge.setFactor(ctx.owner, other.key, "size", "high");
    ctx.merge.setFactor(ctx.owner, other.key, "market", "low");
    ctx.merge.setFactor(ctx.owner, other.key, "market", null);
    const inForce = ctx.merge.review(ctx.owner).board!.target!.ratings[other.key]!;
    expect(inForce.size).toBe("high");
    expect(inForce.market).toBeUndefined();
    const { nodeId, reason, ratings } = ctx.merge.finishBoard(ctx.owner);
    expect(ratings).toEqual(inForce); // CHG-051 AC-06: suggested levels the trio kept count too
    ctx.priorities.choose(ctx.productId, nodeId, reason);
    for (const [f, l] of Object.entries(ratings)) ctx.priorities.setRating(nodeId, f as "size", l ?? null);
    expect(ctx.priorities.log(ctx.productId).target!).toMatchObject({ nodeId, reason: "It blocks dinner most days." });
    expect(ctx.store.priorities.ratingsOf([nodeId]).get(nodeId)).toMatchObject({ size: "high" });
  });

  it("AC-08: a failed pick leaves nothing ticked there, with Retry; the PM ticks by hand and Finish works", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    ctx.rec.failMoment = true;
    let b = (await ctx.merge.startReview(ctx.owner)).board!;
    expect(b.moment).toMatchObject({ pick: null, choice: null, pickState: { pending: false, error: "down" } });
    expect(b.target).toBeNull();
    ctx.rec.failMoment = false;
    ctx.rec.failOpp = true;
    b = (await ctx.merge.retryPick(ctx.owner)).board!;
    expect(b.moment.choice!.by).toBe("model");
    expect(b.target).toMatchObject({ pick: null, choice: null, pickState: { pending: false, error: "down" } });
    ctx.merge.setTarget(ctx.owner, b.target!.rows[0]!.key, "Most of them meet it.");
    expect(ctx.merge.finishBoard(ctx.owner).reason).toBe("Most of them meet it.");
  });
});

describe("the merge board's lanes and merged board (CHG-040b)", () => {
  it("AC-01 to AC-03: the second interview of the segment: two lanes, unified stages, merged counts, left-out ones and the changes", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    await ctx.merge.startReview(ctx.owner);
    ctx.merge.finishBoard(ctx.owner);
    const ben = ctx.engine.nextInterview(ctx.owner, "Ben", TRIGGER).session.id;
    await ctx.interview(ben);
    const b = (await ctx.merge.startReview(ben)).board!;
    expect(b.lanes.map((l) => [l.person, l.merging])).toEqual([
      ["Ana", false],
      ["Ben", true],
    ]);
    expect(b.stages.every((s) => !s.isNew)).toBe(true);
    expect(new Set(b.stages.map((s) => s.text)).size).toBe(b.stages.length);
    expect(b.merged.opps.map((o) => o.users)).toEqual([2, 2, 2]);
    expect(b.merged.of).toBe(2);
    expect(b.merged.facts.some((f) => f.people.join() === "Ana,Ben")).toBe(true);
    expect(b.merged.leftOut.every((l) => l.count === 2)).toBe(true);
    expect(Object.values(b.lanes[1]!.leftOut).flat().every((l) => l.repeated === 2)).toBe(true);
    expect(b.changes.some((c) => c.startsWith("Stage · Ben's"))).toBe(true);
    expect(b.changes.some((c) => c.startsWith("Left out · Ben's"))).toBe(true);
    // Round 1 counts both users in the busiest moment; round 2 shows severity per user.
    const m = b.moments.find((x) => x.stageKey === b.moment.choice!.key)!;
    expect(m).toMatchObject({ users: 2, topFor: 2 });
    expect(b.target!.rows.find((r) => r.customer.severities.length === 2)!.customer.severities.map((s) => s.person)).toEqual(["Ana", "Ben"]);
  });

  it("AC-09: a session without an interview board keeps the card-by-card review", async () => {
    const ctx = setup();
    ctx.engine.addAnswer(ctx.owner, STORY, "Tell me about the last time?");
    await ctx.engine.settle();
    ctx.merge.close(ctx.owner);
    const review = await ctx.merge.startReview(ctx.owner);
    expect(review.board).toBeNull();
    expect(review.items.length).toBeGreaterThan(0);
  });

  it("the pick checks: an existing moment or opportunity, a reason and a could-be-wrong-if, no number never said", () => {
    const input: PickInput = { productGoal: "Fewer takeaways", opps: [{ text: "Sees nothing quick", kind: "pain", users: 2, of: 3, topFor: 1, frequency: "Daily", severity: "High" }] };
    expect(checkPick({ opp: 1, why: "2 of 3 users told it.", wrongIf: "Others rarely." }, input).opp).toBe(1);
    expect(() => checkPick({ opp: 2, why: "x", wrongIf: "y" }, input)).toThrow(/does not exist/);
    expect(() => checkPick({ opp: 1, why: "7 of 10 users told it.", wrongIf: "y" }, input)).toThrow(/never said/);
    const moments: MomentPickInput = { productGoal: "Fewer takeaways", moments: [{ text: "Decide dinner", users: 2, of: 3, topFor: 1, worstSeverity: "High", opps: input.opps }] };
    expect(checkMomentPick({ moment: 1, why: "2 of 3 users have one here.", wrongIf: "Others rarely." }, moments).moment).toBe(1);
    expect(() => checkMomentPick({ moment: 2, why: "x", wrongIf: "y" }, moments)).toThrow(/does not exist/);
    expect(() => checkMomentPick({ moment: 1, why: "9 users", wrongIf: "y" }, moments)).toThrow(/never said/);
    // Testing 2026-11-14: the model names a moment or opportunity by its number, or counts them; those numbers were shown to it.
    const four: MomentPickInput = { productGoal: "Fewer takeaways", moments: ["Plan", "Shop", "Store", "Decide dinner"].map((text) => ({ ...moments.moments[0]!, text })) };
    expect(checkMomentPick({ moment: 4, why: "Moment 4 is where all 4 moments end.", wrongIf: "Others rarely." }, four).moment).toBe(4);
    expect(() => checkMomentPick({ moment: 4, why: "Moment 5 matters more.", wrongIf: "y" }, four)).toThrow(/never said/);
    const two: PickInput = { productGoal: "Fewer takeaways", opps: [input.opps[0]!, { ...input.opps[0]!, text: "Forgets what is there" }] };
    expect(checkPick({ opp: 2, why: "Opportunity 2 of the 2 opportunities.", wrongIf: "Others rarely." }, two).opp).toBe(2);
  });
});

describe("the Target tab's suggested factors (CHG-051)", () => {
  it("AC-01: the pick's call receives each column's data, and the levels come with their why", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    const t = (await ctx.merge.startReview(ctx.owner)).board!.target!;
    const input = ctx.rec.oppInputs.at(-1)!;
    expect(input.opps.every((o) => o.factors && Array.isArray(o.factors.customer) && Array.isArray(o.factors.market))).toBe(true);
    expect(input.opps.some((o) => o.factors!.customer.some((c) => c.includes("— Ana")))).toBe(true);
    expect(Object.keys(t.suggested)).toEqual(t.rows.map((r) => r.key));
  });

  it("AC-02: a level for a column with no data is dropped; a broken level is invalid output", () => {
    const input: PickInput = { productGoal: "Less food thrown away", company: [], opps: [{ text: "Food goes off", kind: "pain", users: 1, of: 1, topFor: 1, frequency: null, severity: null, factors: { customer: ["Severity High — Ana"], market: [] } }] };
    const cell = (level: string) => ({ level, why: "From the data." });
    const p = checkPick({ opp: 1, why: "Told first.", wrongIf: "Others rarely.", levels: [{ opp: 1, size: cell("High"), customer: cell("Medium"), market: cell("Low"), company: cell("High") }] }, input);
    expect(p.levels).toEqual({ 1: { size: { level: "high", why: "From the data." }, customer: { level: "medium", why: "From the data." } } });
    expect(() => checkPick({ opp: 1, why: "Told first.", wrongIf: "Others rarely.", levels: [{ opp: 1, size: cell("Huge"), customer: cell("none"), market: cell("none"), company: cell("none") }] }, input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    expect(() => checkPick({ opp: 1, why: "Told first.", wrongIf: "Others rarely.", levels: [{ opp: 2, size: cell("High"), customer: cell("none"), market: cell("none"), company: cell("none") }] }, input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    // Nothing invented: a number never said in a why is refused.
    expect(() => checkPick({ opp: 1, why: "Told first.", wrongIf: "Others rarely.", levels: [{ opp: 1, size: { level: "High", why: "7 users told it." }, customer: cell("none"), market: cell("none"), company: cell("none") }] }, input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("AC-03, AC-04: the trio's level wins, also when emptied, and is not overwritten when the model picks again", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    const t = (await ctx.merge.startReview(ctx.owner)).board!.target!;
    const row = t.rows[0]!;
    const theirs = t.suggested[row.key]!.size!.level === "high" ? "low" : "high";
    ctx.merge.setFactor(ctx.owner, row.key, "size", theirs);
    ctx.merge.setFactor(ctx.owner, row.key, "customer", null);
    let now = ctx.merge.review(ctx.owner).board!.target!;
    expect(now.ratings[row.key]!.size).toBe(theirs);
    expect(now.suggested[row.key]!.size).toBeUndefined();
    expect(now.ratings[row.key]!.customer).toBeUndefined(); // emptied by the trio: no suggestion back
    expect(now.suggested[row.key]!.customer).toBeUndefined();
    // Another moment and back: the model picks there; the trio's levels here stay.
    const b = ctx.merge.review(ctx.owner).board!;
    const elsewhere = b.moments.find((m) => m.opps > 0 && m.stageKey !== b.moment.choice!.key)!;
    const there = (await ctx.merge.setMoment(ctx.owner, elsewhere.stageKey)).board!.target!;
    expect(Object.keys(there.suggested[there.rows[0]!.key]!)).toContain("size");
    now = (await ctx.merge.setMoment(ctx.owner, t.stageKey)).board!.target!;
    expect(now.ratings[row.key]!.size).toBe(theirs);
  });

  it("a pick saved before the levels existed gets its levels when the merge opens; the saved pick is kept", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    const t = (await ctx.merge.startReview(ctx.owner)).board!.target!;
    const st = ctx.store.getMergeChoice(ctx.owner);
    const other = t.rows.find((r) => r.key !== t.pick!.key)!;
    st.picks.opps[t.stageKey] = { key: other.key, why: "An older pick.", wrongIf: "Older." };
    delete st.picks.levels;
    ctx.store.saveMergeChoice(ctx.owner, st);
    const calls = ctx.rec.oppInputs.length;
    const now = (await ctx.merge.startReview(ctx.owner)).board!.target!;
    expect(ctx.rec.oppInputs.length).toBe(calls + 1);
    expect(now.pick).toEqual({ key: other.key, why: "An older pick.", wrongIf: "Older." });
    expect(Object.keys(now.suggested[other.key]!)).toContain("size");
    // Asked once: opening again makes no new call.
    await ctx.merge.startReview(ctx.owner);
    expect(ctx.rec.oppInputs.length).toBe(calls + 1);
  });

  it("AC-05: when the pick fails, the selects stay empty and Finish still works", async () => {
    const ctx = setup();
    await ctx.interview(ctx.owner);
    ctx.rec.failOpp = true;
    const t = (await ctx.merge.startReview(ctx.owner)).board!.target!;
    expect(t.pickState.error).not.toBeNull();
    expect(Object.values(t.ratings).every((r) => Object.keys(r).length === 0)).toBe(true);
    ctx.merge.setTarget(ctx.owner, t.rows[0]!.key, "Ana meets it every week.");
    expect(ctx.merge.finishBoard(ctx.owner).ratings).toEqual({});
  });
});
