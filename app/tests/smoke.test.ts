import { describe, expect, it } from "vitest";
import { STEPS } from "../src/shared/steps.ts";

describe("steps", () => {
  it("AC-01: has the steps of blocks A and B in stored order (CHG-005, CHG-007, CHG-029)", () => {
    expect(STEPS.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(STEPS.map((s) => s.name)).toEqual([
      "Clarify the request",
      "Mission and vision",
      "Business goal",
      "Rationale",
      "Evidence today",
      "Product goal",
      "User types",
      "What the stakeholder thinks (note)",
      "Solution in mind",
      "Ecosystem",
      "Segments and target",
      "Context and habits",
      "Journey moments",
      "Current alternatives",
      "Opportunities",
      "Story",
      "Journey",
      "Opportunities",
      "Prioritize",
    ]);
    expect(STEPS.filter((s) => s.block === "A")).toHaveLength(11);
    // CHG-029: the flow skips the retired steps.
    expect(STEPS.filter((s) => !s.retired).map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 9, 10, 15, 16, 17, 18]);
    expect(STEPS[7]!.cardType).toBe("hypothesis"); // CHG-028: old Suspected pains cards keep their look
    expect(STEPS[8]!.cardType).toBe("idea");
  });
});
