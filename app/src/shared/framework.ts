/**
 * CHG-045: what the framework (Teresa Torres, Continuous Discovery Habits) recommends on each
 * step and Block C screen, in our own words, and, where the app goes further on purpose, one
 * sentence that says so. Fixed texts: no model call. The owner reviewed them on 2026-11-13.
 */

export interface FrameworkLine {
  /** What the method recommends here. */
  text: string;
  /** A departure on purpose, said openly; shown after "This app:". */
  app?: string;
}

const TRANSLATE = "lets you translate their words; what you keep is yours.";

/** By stored step id (the session steps that are run today; retired steps have none). */
export const FRAMEWORK_STEPS: Readonly<Record<number, FrameworkLine>> = {
  0: { text: "Start from the outcome they want, not from the solution they asked for.", app: "starts from their request and clarifies it first." },
  1: { text: "Tie the work to why the company exists, so the outcome serves it (long term: 3+ years)." },
  2: { text: "One business outcome at a time: a result the business can measure (medium term: 1 year)." },
  3: { text: "Why it matters, why now and why you are beliefs until tested." },
  4: { text: "Separate what you know from what you believe; beliefs are assumptions to test." },
  5: { text: "A product outcome is a change in what people do that the team can influence (short term: 1 quarter)." },
  9: { text: "Know who is involved before choosing whom to serve.", app: "adds a market segmentation." },
  10: { text: "Choose one group to learn from first, and talk to them every week.", app: "adds a market segmentation." },
  15: { text: "Ask about one specific past story, in the user's own words. Keep their words.", app: `proposes stories if they have none, and ${TRANSLATE}` },
  // CHG-040a: steps 16 and 17 are the trio's interview board, right after the interview.
  16: { text: "The trio maps the moments of the story as the user lived them. Keep their words.", app: "proposes; the trio ticks or changes." },
  17: { text: "The team finds the opportunities in what the user told: needs, pains and desires, never solutions. Choose the one with the biggest impact on the product goal; don't score.", app: "proposes; the trio ticks or changes." },
  18: { text: "Compare opportunities that share a parent; choose, don't score. Keep their words.", app: TRANSLATE },
};

export type FrameworkScreen = "wall" | "prioritize" | "ideate" | "solution" | "assumptions" | "map" | "tests" | "intent";

/** The Block C screens. */
export const FRAMEWORK_SCREENS: Readonly<Record<FrameworkScreen, FrameworkLine>> = {
  wall: { text: "Synthesize each interview while it is fresh." },
  prioritize: { text: "Pick one target opportunity, comparing siblings only." },
  ideate: { text: "Generate many ideas for one target, then compare three different approaches, the ones most likely to move the outcome." },
  solution: { text: "Map the story of how the solution works, step by step." },
  assumptions: { text: "Every solution rests on assumptions: desirability, usability, feasibility, viability and ethics." },
  map: { text: "Test first what matters most and has the least evidence." },
  tests: { text: "Small, fast tests; set what success looks like before you run them." },
  intent: { text: "Share what you learned and decided, with the evidence behind it." },
};

/** The tooltip and accessible name of the framework icon. */
export const FRAMEWORK_LABEL = "What the framework recommends (Teresa Torres, Continuous Discovery Habits)";
