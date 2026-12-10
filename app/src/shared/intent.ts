/** CHG-014: the intent document's nine sections, in order (design document, "The intent document"). */
export const INTENT_SECTIONS = ["problem", "for_whom", "why", "direction", "evidence", "metrics", "guardrails", "risks", "trail"] as const;
export type IntentSectionKey = (typeof INTENT_SECTIONS)[number];

export const INTENT_SECTION_LABEL: Record<IntentSectionKey, string> = {
  problem: "Problem",
  for_whom: "For whom",
  why: "Why it matters",
  direction: "Validated direction",
  evidence: "Evidence",
  metrics: "Success metrics",
  guardrails: "Guardrails and constraints",
  risks: "Open risks",
  trail: "Decision trail",
};

/** One fact gathered in code. A quote fact carries the exact words and who said them. */
export interface IntentFact {
  /** 1-based, as numbered in the document's fact list. */
  n: number;
  section: IntentSectionKey;
  text: string;
  quote: { person: string; role: "stakeholder" | "user" } | null;
}

/** How a fact reads in the draft input, the page and the export: a quote is shown in curly quotes with who said it. */
export function factLine(f: Pick<IntentFact, "text" | "quote">): string {
  return f.quote ? `“${f.text}” — ${f.quote.person} (${f.quote.role})` : f.text;
}

export interface IntentSection {
  key: IntentSectionKey;
  text: string;
  /** The facts it cites, copied as they were when cited (so an edited section keeps its sources). */
  facts: IntentFact[];
  /** Still the Guide's (or the facts') wording: not edited by the PM. */
  suggested: boolean;
  editedAt: string | null;
}

export interface IntentDocument {
  id: string;
  decisionId: string;
  solutionId: string;
  title: string;
  /** Read-only when its decision has been superseded. */
  current: boolean;
  sections: IntentSection[];
  createdAt: string;
  updatedAt: string;
}

export interface IntentPage {
  productId: string;
  /** Null when a solution must go forward first (the reason). */
  blocked: string | null;
  document: IntentDocument | null;
  /** Facts that changed since the draft: added or gone, in plain words. */
  changes: string[];
  draftError: string | null;
  earlier: { id: string; title: string; createdAt: string }[];
}

/** CHG-014: what draftIntent receives: this document's numbered facts only. */
export interface DraftIntentInput {
  solution: string;
  facts: { n: number; section: IntentSectionKey; line: string }[];
}

export type DraftIntentResult = { key: IntentSectionKey; text: string; facts: number[] }[];

/**
 * CHG-046: one experiment of the solution going forward, as the intent.md draft receives it (the
 * owner's exception to CHG-013b: results reach this draft only, for this solution only).
 */
export interface IntentExperiment {
  assumption: string;
  plan: string;
  criterion: string;
  originalCriterion: string | null;
  ran: boolean;
  outcome: string | null;
  met: "yes" | "no" | "unclear" | null;
}

/** CHG-046: what draftIntentMd receives: Block A's answers, the target, the solution and its experiments. */
export interface DraftIntentMdInput {
  context: { label: string; text: string }[];
  opportunity: string;
  quotes: string[];
  solution: string;
  steps: string[];
  experiments: IntentExperiment[];
}

/** CHG-046: the two paragraphs the model writes; everything else is built in code. */
export interface IntentMdProse {
  howWeGotHere: string;
  hypothesis: string;
}

/** CHG-046: C5, the intent.md of the current solution decision. */
export interface IntentMdPage {
  productId: string;
  /** Why there is no document (no solution has gone forward), or null. */
  blocked: string | null;
  /** On screen only: experiments not run or not met; never in the file. */
  warning: { notRun: number; notMet: number; total: number } | null;
  document: { id: string; text: string; filename: string; updatedAt: string } | null;
  versions: { id: string; text: string; createdAt: string; supersededAt: string }[];
  draftError: string | null;
}
