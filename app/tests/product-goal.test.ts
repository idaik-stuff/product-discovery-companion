import { describe, expect, it } from "vitest";
import { STEPS, PRODUCT_GOAL_STEP, settledOptions } from "../src/shared/steps.ts";

/** CHG-024: Product goal, one goal only. */

const goal = (text: string, state = "idle") => ({ kind: "hypothesis", text, state });
const question = (text: string, state = "idle") => ({ kind: "question", text, state });

describe("one product goal only (CHG-024)", () => {
  it("the tip asks to pick one product goal only", () => {
    expect(STEPS[PRODUCT_GOAL_STEP]!.name).toBe("Product goal");
    expect(STEPS[PRODUCT_GOAL_STEP]!.tip).toMatch(/^Pick one product goal only/);
  });

  it("nothing is locked until a goal has a card", () => {
    const options = [goal("Help A do X"), goal("Help B do Y"), goal("Help C do Z"), question("How would we notice?")];
    expect(settledOptions(PRODUCT_GOAL_STEP, options, "hypothesis").size).toBe(0);
  });

  it("once a goal has a card, the other goals are locked; the question stays open", () => {
    const options = [goal("Help A do X"), goal("Help B do Y", "answered"), goal("Help C do Z", "ticked"), question("How would we notice?")];
    const settled = settledOptions(PRODUCT_GOAL_STEP, options, "hypothesis");
    expect([...settled].map((o) => o.text)).toEqual(["Help A do X", "Help C do Z"]);
  });

  it("other steps with several proposals are not locked by this rule", () => {
    const options = [goal("Group A", "answered"), goal("Group B"), question("Who matters most?")];
    expect(settledOptions(PRODUCT_GOAL_STEP + 1, options, "hypothesis").size).toBe(0);
  });
});
