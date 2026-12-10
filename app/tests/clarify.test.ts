import { describe, expect, it } from "vitest";
import type { GuideStep, ProviderInput } from "../src/shared/types.ts";
import { STEPS, clarifyShape } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { checkGuideStep } from "../src/server/providers/types.ts";

/** CHG-016: Clarify the request as question/fallback pairs and a closing question. Test names carry the spec's AC ids. */

const TRIGGER = "Design a fridge by Google";

function input(step = 0, trigger = TRIGGER): ProviderInput {
  const def = STEPS[step]!;
  return { trigger, block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous: [], language: "en" };
}

const q = (text: string) => ({ kind: "question" as const, text, why: null });
const p = (text: string, why = "Google usually builds software, not appliances.") => ({ kind: "proposal" as const, text, why });

const SAY = "Two things could send us in different directions: what we would build, and what Google's part is.";
const WHAT = q("Do you mean the appliance itself, a smart layer on top of it, or both?");
const WHAT_FALLBACK = p("I'm assuming it's the smart layer.");
const ROLE = q("Would Google make and sell it, or partner with a fridge maker?");
const ROLE_FALLBACK = p("I'm assuming Google would partner with an appliance maker.", "That is how Google tends to enter hardware it does not own.");
const DONE = q("What do you need on the table to call this done: a business case, a prototype or a clear recommendation?");

const draft = (...options: GuideStep["options"]): GuideStep => ({ say: SAY, options });

describe("Clarify the request shape (CHG-016)", () => {
  it("AC-01: accepts one or two question/fallback pairs followed by one closing question", () => {
    expect(checkGuideStep(draft(WHAT, WHAT_FALLBACK, ROLE, ROLE_FALLBACK, DONE), input()).options).toHaveLength(5);
    expect(checkGuideStep(draft(WHAT, WHAT_FALLBACK, DONE), input()).options).toHaveLength(3);
  });

  it("AC-06: rejects any other shape", () => {
    const wrong: GuideStep[] = [
      draft(WHAT_FALLBACK, WHAT, DONE), // a fallback with no question before it
      draft(WHAT, WHAT_FALLBACK, ROLE, DONE), // a question with no fallback
      draft(WHAT, WHAT_FALLBACK, DONE, q("Who asked for this?")), // two closing questions
      draft(WHAT, WHAT_FALLBACK, ROLE, ROLE_FALLBACK, q("Is this for families, offices or both?"), p("I'm assuming families.")), // three pairs
      draft(WHAT, WHAT_FALLBACK, ROLE_FALLBACK), // ends on a proposal
      draft(p("A fridge Google sells."), p("A smart layer for fridges."), p("An app for fridges."), DONE), // the old one-axis list
    ];
    for (const d of wrong) expect(() => checkGuideStep(d, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("AC-07: the number guard still applies to step 0", () => {
    const withNumber = draft(WHAT, p("I'm assuming it's the smart layer, for 3 models."), DONE);
    expect(() => checkGuideStep(withNumber, input())).toThrow(/never said/);
  });

  it("AC-08: other Block A steps keep their own shape", () => {
    const old = draft(p("More visits and longer stays."), p("Income from the car park itself."), q("By when does it need to pay off?"));
    expect(checkGuideStep(old, input(5)).options).toHaveLength(3); // CHG-019/CHG-020: steps 2 and 3 have their own shape now
  });

  it("clarifyShape reads stored suggestions too, and returns null for an old-format step", () => {
    const stored = [WHAT, WHAT_FALLBACK, DONE].map((o) => ({ ...o, kind: o.kind === "proposal" ? "hypothesis" : "question" }));
    expect(clarifyShape(stored, "hypothesis")?.pairs).toHaveLength(1);
    expect(clarifyShape([q("a?"), q("b?"), q("c?"), { kind: "hypothesis" }], "hypothesis")).toBeNull();
  });

  it("the simulated provider follows the shape, and step 0 has its one-line tip", async () => {
    const out = await new SimulatedProvider().guideStep(input(), { model: "default", simulatedMode: "normal" });
    expect(clarifyShape(out.options)?.pairs).toHaveLength(2);
    expect(STEPS[0]!.tip).toBe("Ask one; their answer brings a second round. If they have none, go on with your assumption.");
    // CHG-017: every Block A step has a tip now; Block B steps have none.
    expect(STEPS.filter((s) => s.tip).map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 16, 17, 18]); // CHG-029: the skill steps have tips in both blocks
  });

  it("the Block A prompt tells the Guide how to clarify", () => {
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("The two questions sit on different axes"); // CHG-036
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Never add a reading to fill the question.");
    expect(STEPS[0]!.purpose).toContain("followed by a proposal: the reading the PM would go on with if nobody answers");
  });
});
