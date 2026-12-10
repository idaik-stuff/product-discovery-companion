import { LEVELS, type Level } from "./types.ts";

/**
 * CHG-040a: the interview board. Right after an interview, the trio builds one board from the
 * user's story: journey stages (blue), what the user said under each stage (yellow), and the
 * opportunities under each stage (red). Stored steps 16 (Journey) and 17 (Pain points) are its
 * two screens; the former step 18 (Prioritize) is part of step 17's screen.
 */

/** Kinds of opportunity (Torres): need, pain, desire; "solution" is flagged and cannot be ticked. */
export const OPP_KINDS = ["need", "pain", "desire", "solution"] as const;
export type OppKind = (typeof OPP_KINDS)[number];
/** The kinds a trio member can set by hand (a solution is only ever the model's verdict). */
export const TEAM_KINDS = ["need", "pain", "desire"] as const;

export const BOARD_MIN_STAGES = 4;
export const BOARD_MAX_STAGES = 6;
export const BOARD_MIN_PAINS = 3;
export const BOARD_MAX_PAINS = 10;
/** The longest fact excerpt the model may propose, in words. */
export const MAX_FACT_WORDS = 14;

/** How often the user meets an opportunity: a fixed scale, chosen from a list. */
export const FREQUENCIES = ["Daily", "Most days", "Weekly", "Monthly", "Rarely"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const SEVERITIES: readonly Level[] = LEVELS;

/** Who set a value: the model's proposal (no mark) or the team (the person icon). */
export type SetBy = "model" | "team";

export interface BoardStage {
  id: string;
  name: string;
  by: SetBy;
}

export interface BoardFact {
  id: string;
  stageId: string;
  text: string;
  /** "team" once the trio typed it, edited it or moved it to another stage. */
  by: SetBy;
}

export interface BoardOpp {
  id: string;
  stageId: string;
  text: string;
  /** Kept inside for the merge and the wall (C1); never shown on screen. */
  letter: string;
  /** True for an opportunity the trio added with (+). */
  added: boolean;
  /** "team" once the trio added it or changed its text. */
  by: SetBy;
  /** Null while an added opportunity is classified, or when that failed. */
  kind: OppKind | null;
  kindBy: SetBy;
  /** The model's reason for the kind (shown with a "solution" alert). */
  kindWhy: string | null;
  ticked: boolean;
  frequency: Frequency | null;
  frequencyWhy: string | null;
  frequencyBy: SetBy;
  severity: Level | null;
  severityWhy: string | null;
  severityBy: SetBy;
  /** The model's advice: it would tick this one. Never pre-ticks it. */
  modelTick: boolean;
}

/** The model's advice on step 10, shown openly; it never reaches a card, the tree or a prompt. */
export interface BoardAdvice {
  topId: string;
  covers: string[];
  why: string;
  wrongIf: string;
}

export interface InterviewBoard {
  stages: BoardStage[];
  facts: BoardFact[];
  opps: BoardOpp[];
  /** The trio's ★ top opportunity and the others it also improves. */
  top: { oppId: string; covers: string[] } | null;
  advice: BoardAdvice | null;
  /** The model's drafts were made (each once, then fixed). */
  journeyDrafted: boolean;
  oppsDrafted: boolean;
  /** Set when the board was finished and turned into step 16 to 18 cards. */
  finished: boolean;
}

export interface BoardCallState {
  pending: boolean;
  error: string | null;
}

/** What the session view carries for the board. */
export interface BoardView extends Omit<InterviewBoard, "facts"> {
  facts: (BoardFact & { inStory: boolean })[];
  journey: BoardCallState;
  draft: BoardCallState;
  classify: Record<string, BoardCallState>;
}

export function emptyBoard(): InterviewBoard {
  return { stages: [], facts: [], opps: [], top: null, advice: null, journeyDrafted: false, oppsDrafted: false, finished: false };
}

/** Case, spacing, quotes and punctuation do not matter when a fact is looked for in the story. */
export function normaliseForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

/**
 * The user's words in the step 8 cards: every answer, and the text of a proposed story the user
 * reacted to (a proposal card: the user took that story as theirs; CHG-029, confirming it is the
 * PM's responsibility). Its answer may be only "Agreed", so the story is where their words are.
 */
export function storyWords(cards: readonly { asked: string; answer: string; kind: string }[]): string[] {
  return cards.flatMap((c) => (c.kind === "proposal" ? [c.asked, c.answer] : [c.answer])).filter((t) => t.trim());
}

/** True when `fact` is found word for word in one of the user's answers. */
export function factInStory(fact: string, answers: readonly string[]): boolean {
  const f = normaliseForMatch(fact);
  if (!f) return false;
  return answers.some((a) => ` ${normaliseForMatch(a)} `.includes(` ${f} `));
}

/** Why the board's step 10 cannot be finished yet, or null. */
export function finishBlocker(board: Pick<InterviewBoard, "opps" | "top">): string | null {
  const ticked = board.opps.filter((o) => o.ticked && o.kind !== "solution");
  if (ticked.length === 0) return "Tick at least one opportunity.";
  if (!board.top || !ticked.some((o) => o.id === board.top!.oppId)) return "Choose a ★ top opportunity among the ticked ones.";
  return null;
}

/** One change the trio makes on the board (POST /api/sessions/:id/board). */
export type BoardOp =
  | { op: "addStage"; name: string }
  | { op: "renameStage"; stageId: string; name: string }
  | { op: "moveStage"; stageId: string; by: -1 | 1 }
  | { op: "removeStage"; stageId: string }
  | { op: "addFact"; stageId: string; text: string }
  | { op: "editFact"; factId: string; text: string }
  | { op: "moveFact"; factId: string; stageId: string }
  | { op: "removeFact"; factId: string }
  | { op: "tick"; oppId: string; ticked: boolean }
  | { op: "addOpp"; stageId: string; text: string }
  | { op: "editOpp"; oppId: string; text: string }
  | { op: "setKind"; oppId: string; kind: OppKind }
  | { op: "classify"; oppId: string }
  | { op: "setFrequency"; oppId: string; value: Frequency }
  | { op: "setSeverity"; oppId: string; value: Level }
  | { op: "removeOpp"; oppId: string }
  | { op: "setTop"; oppId: string | null; covers: string[] };

/**
 * CHG-040b: the merge board of a session with an interview board. View 1 (by interview): the
 * unified stages and one lane per interview of the segment; View 2 (merged): the board as it will
 * be after Finish; the changes the merge made; the opportunity the segment keeps.
 */
export interface MergeBoardStage {
  key: string;
  text: string;
  /** Only the interview being merged has it. */
  isNew: boolean;
}

export interface MergeBoardLane {
  sessionId: string;
  person: string;
  merging: boolean;
  /** By unified stage key. */
  facts: Record<string, string[]>;
  opps: Record<string, { text: string; kind: OppKind | null; top: boolean; frequency: string | null; severity: string | null }[]>;
  leftOut: Record<string, { text: string; repeated: number }[]>;
}

export interface MergedOpp {
  key: string;
  stageKey: string;
  text: string;
  kind: OppKind | null;
  users: number;
  topFor: number;
  frequency: string | null;
  severity: string | null;
}

export interface MergeBoardView {
  group: string | null;
  outcome: string | null;
  people: string[];
  stages: MergeBoardStage[];
  lanes: MergeBoardLane[];
  merged: {
    facts: { stageKey: string; text: string; people: string[] }[];
    opps: MergedOpp[];
    leftOut: { stageKey: string; text: string; count: number }[];
    of: number;
  };
  changes: string[];
  /** CHG-041: round 1, one summary per stage. */
  moments: MomentSummary[];
  /** CHG-041: the moment ticked (the model's pick until the PM ticks another). */
  moment: { pick: ModelPick | null; pickState: BoardCallState; choice: { key: string; by: SetBy } | null };
  /** CHG-041: round 2, inside the ticked moment: its opportunities on the four factors; the one ticked is the target. */
  target: {
    stageKey: string;
    rows: TargetRow[];
    pick: ModelPick | null;
    pickState: BoardCallState;
    choice: { key: string; reason: string; by: SetBy } | null;
    /** The levels in force: the trio's where set, else the model's suggestion (CHG-051). */
    ratings: Record<string, Partial<Record<Factor, FactorLevel>>>;
    /** CHG-051: the model's levels the trio has not changed yet, with their why ("suggested"). */
    suggested: Record<string, Partial<Record<Factor, SuggestedLevel>>>;
  } | null;
}

/** CHG-051: one factor's level as the model suggests it, with its one-line why. */
export interface SuggestedLevel {
  level: FactorLevel;
  why: string;
}

/** CHG-041: Torres' four factors, as prioritization stores them (CHG-009). */
export const FACTORS = ["size", "customer", "market", "company"] as const;
export type Factor = (typeof FACTORS)[number];
export type FactorLevel = "high" | "medium" | "low";

/** CHG-041: what the merge board keeps per session: the model's picks and the PM's choices. */
export interface MergeChoiceState {
  /** CHG-051: `levels`, by opportunity key, the model's suggested factors (made with that moment's pick). */
  picks: { moment: ModelPick | null; opps: Record<string, ModelPick>; levels?: Record<string, Partial<Record<Factor, SuggestedLevel>>> };
  choice: {
    moment: { key: string; by: SetBy } | null;
    /** By stage key: a tick in one moment is kept when the PM looks at another. */
    target: Record<string, { key: string; reason: string; by: SetBy }>;
    /** The trio's levels; null = the trio emptied it (CHG-051: the suggestion no longer applies). */
    ratings: Record<string, Partial<Record<Factor, FactorLevel | null>>>;
  };
}

export function emptyMergeChoice(): MergeChoiceState {
  return { picks: { moment: null, opps: {} }, choice: { moment: null, target: {}, ratings: {} } };
}

/** A model's pick, openly: `key` is a stage key (moment) or an opportunity key. */
export interface ModelPick {
  key: string;
  why: string;
  wrongIf: string;
}

export interface MomentSummary {
  stageKey: string;
  text: string;
  opps: number;
  users: number;
  topFor: number;
  worstSeverity: string | null;
}

export interface TargetRow {
  key: string;
  text: string;
  kind: OppKind | null;
  /** Built in code from the tree and the boards; empty when there is no data ("?"). */
  size: string;
  customer: { severities: { person: string; severity: string }[]; said: { text: string; person: string } | null };
  market: string[];
  company: string[];
  /** What the users who told it said in that stage. */
  evidence: { text: string; person: string }[];
}
