import type { LearningDecision, TestType, Verdict } from "./types.ts";

/**
 * CHG-013b: a result meets its criterion "at least n of m" when at least m people took part and
 * the share is at least n/m. Fewer people than planned never counts as met (AC-07, AC-08).
 */
export function criterionMet(criterion: { n: number; m: number }, resultN: number, resultM: number): { met: boolean; fewerThanPlanned: boolean } {
  const fewerThanPlanned = resultM < criterion.m;
  return { met: !fewerThanPlanned && resultN * criterion.m >= criterion.n * resultM, fewerThanPlanned };
}

/** What the numbers point to; the PM may still choose another verdict. */
export function expectedVerdict(met: boolean): Verdict {
  return met ? "supported" : "refuted";
}

export const TEST_TYPE_LABEL: Record<TestType, string> = {
  prototype: "Prototype test",
  survey: "One-question survey",
  data: "Data mining",
  spike: "Research spike",
  other: "Other",
};

/** One line per type, in our own words. */
export const TEST_TYPE_HINT: Record<TestType, string> = {
  prototype: "Let people try a rough version of one step and watch what they do.",
  survey: "Ask one short question about a past event, not a future intention.",
  data: "Look at data you already have, or can get, for what people actually did.",
  spike: "A short technical try-out to see whether it can be built or run.",
  other: "Any other small test; say what you will watch for.",
};

export const VERDICT_LABEL: Record<Verdict, string> = { supported: "Supported", refuted: "Refuted", inconclusive: "Inconclusive" };

/** CHG-015a: what the team will do after a learning card. */
export const DECISION_LABEL: Record<LearningDecision, string> = {
  continue: "Continue: the solution stays as it is",
  adjust: "Adjust: change the solution and test again",
  drop: "Drop: this solution goes no further",
};

/** CHG-015a, AC-02: the decision the verdict points to; the PM may choose another. */
export function expectedDecision(verdict: Verdict): LearningDecision {
  return verdict === "supported" ? "continue" : verdict === "refuted" ? "drop" : "adjust";
}
