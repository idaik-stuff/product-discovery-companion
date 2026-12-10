import { describe, expect, it } from "vitest";
import type { GuideStep, ProviderInput } from "../src/shared/types.ts";
import { STEPS, fallbackShape, missionShape } from "../src/shared/steps.ts";
import { GUIDE_STEP_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import { checkGuideStep } from "../src/server/providers/types.ts";

/** CHG-017: Mission and vision as one opening question with its fallbacks. Test names carry the spec's AC ids. */

function input(step = 1): ProviderInput {
  const def = STEPS[step]!;
  return { trigger: "Design a fridge by Google", block: def.block, step: { id: def.id, name: def.name, purpose: def.purpose }, previous: [], language: "en" };
}

const q = (text: string) => ({ kind: "question" as const, text, why: null });
const p = (text: string, why = "It is the company's public mission.") => ({ kind: "proposal" as const, text, why });

const SAY = "Before we look at goals, let's agree on what the company is for.";
const ASK = q("What is the mission, in your own words?");
const PUBLIC = p("Organize the world's information and make it useful to everyone.");
const HOME = p("Make everyday life at home easier.", "Its home products point that way.");
const NEW = p("Open a new space beyond software.", "Hardware is a different business.");
const draft = (...options: GuideStep["options"]): GuideStep => ({ say: SAY, options });

describe("Mission and vision shape (CHG-017)", () => {
  it("AC-01: accepts one opening question followed by two to four missions", () => {
    expect(checkGuideStep(draft(ASK, PUBLIC, HOME), input()).options).toHaveLength(3);
    expect(checkGuideStep(draft(ASK, PUBLIC, HOME, NEW), input()).options).toHaveLength(4);
  });

  it("AC-02: rejects a closing question, a second question, a missing question or a single mission", () => {
    const wrong: GuideStep[] = [
      draft(ASK, PUBLIC, HOME, q("How does this fridge support that mission?")), // closing question (Rationale's job)
      draft(q("Is there a public mission?"), ASK, PUBLIC, HOME), // two questions
      draft(PUBLIC, HOME, NEW), // no question
      draft(PUBLIC, ASK, HOME), // question not first
      draft(ASK, PUBLIC, q("Anything else?")), // only one mission
      draft(ASK, PUBLIC, HOME, NEW, p("Help people waste less food."), p("Bring the assistant into the kitchen.")), // five missions
    ];
    for (const d of wrong) expect(() => checkGuideStep(d, input())).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("fallbackShape reads stored step 1 and step 0 suggestions, and nothing else", () => {
    const stored = [ASK, PUBLIC, HOME].map((o) => ({ ...o, kind: o.kind === "proposal" ? "hypothesis" : "question" }));
    const shaped = fallbackShape(1, stored, "hypothesis");
    expect(shaped?.groups).toHaveLength(1);
    expect(shaped?.groups[0]!.fallbacks).toHaveLength(2);
    expect(shaped?.closing).toBeNull();
    expect(fallbackShape(2, stored, "hypothesis")).toBeNull();
    expect(missionShape([q("a?"), q("b?"), q("c?")])).toBeNull(); // a session from before this change
  });

  it("the simulated provider, purpose, tip and prompt follow the new step", async () => {
    const out = await new SimulatedProvider().guideStep(input(), { model: "default", simulatedMode: "normal" });
    expect(missionShape(out.options)).not.toBeNull();
    expect(STEPS[1]!.tip).toBe("Ask for their mission first; if they have none, let them pick one.");
    expect(STEPS[1]!.purpose).toContain("No other question");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("Mission and vision (step 1):");
    expect(GUIDE_STEP_SYSTEM_PROMPT).toContain("How the request supports the mission belongs to the Rationale step.");
  });
});
