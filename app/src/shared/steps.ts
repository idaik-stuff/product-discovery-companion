import type { Block, CardType, OptionMeta, OptionPart } from "./types.ts";

export interface StepDef {
  id: number;
  block: Block;
  name: string;
  purpose: string;
  /** CHG-016/CHG-017: a one-line reminder shown under the step title (every Block A step). */
  tip?: string;
  cardType: CardType;
  /**
   * CHG-006a: "options" = a paragraph to say plus three to six options (Block A, guideStep);
   * "questions" = three open questions plus an optional playback hypothesis (Block B, suggest).
   */
  mode: StepMode;
  /**
   * CHG-026: a step that left the flow. It is never offered or entered; it is kept so sessions
   * from before keep their cards (shown read-only under "Earlier format") and stored step ids.
   */
  retired?: boolean;
}

/** CHG-028: "note" = one free paragraph the PM types; no suggestions, no cards, no model call. */
export type StepMode = "options" | "questions" | "note";

/** Fixed step order from the design document ("Session flow"), extended by CHG-005. */
export const STEPS: readonly StepDef[] = [
  {
    id: 0,
    block: "A",
    name: "Clarify the request",
    purpose:
      "Paragraph: the intention behind the trigger, and the one or two things in it that could change the direction most. Options, in this order: for each of those one or two ambiguities, a question that carries its two or three most plausible readings (\"or both\" where it fits), followed by a proposal: the reading the PM would go on with if nobody answers, and why; then one closing question on what the stakeholder needs on the table to call this done, with generic deliverables as examples (a business case, a prototype, a clear recommendation)",
    tip: "Ask one; their answer brings a second round. If they have none, go on with your assumption.",
    cardType: "frame",
    mode: "options",
  },
  {
    id: 1,
    block: "A",
    name: "Mission and vision",
    purpose:
      "Paragraph: what the company is for, and that its mission frames everything that follows. Options, in this order: one opening question asking for the mission in the stakeholder's own words; then two to four missions as its fallbacks, if they have none (the company's public mission first when there is one), each with its reason. No other question: how the request supports the mission belongs to Rationale",
    tip: "Ask for their mission first; if they have none, let them pick one.",
    cardType: "frame",
    mode: "options",
  },
  {
    id: 2,
    block: "A",
    name: "Business goal",
    purpose:
      "Paragraph: how this kind of company can gain from the request, and that the gains differ, so one must be chosen. Options, in this order: two or three alternative business goals, each with its reason; then one guardrail, a proposal starting with \"Guardrail:\" (something this must never do or put at risk), with its reason; then one question on money or timing. The guardrail and the question are limits, not goals",
    tip: "Pick one business goal only; then ask about money and timing.",
    cardType: "frame",
    mode: "options",
  },
  {
    id: 3,
    block: "A",
    name: "Rationale",
    purpose:
      "Paragraph: the line of argument from the business goal to the request. Options: exactly four, one per part, in this order: why it matters to people; why now; what exists today and its gap; why us (this company's own strength). Each part is a proposal with its reason; only when a part depends on facts that cannot be reasoned out, it is a question followed by its fallback: a proposal of the same part worded as an assumption, with its reason. The parts are complementary, not alternatives: no other question, never ask which one matters most",
    tip: "Ideally go through all four parts; then write the thesis.",
    cardType: "frame",
    mode: "options",
  },
  {
    id: 4,
    block: "A",
    name: "Evidence today",
    purpose:
      "Paragraph: that before going on, it helps to know which claims rest on data and which on opinion; it never lists the claims, the options name them. Options: for one to three of those claims, one short spoken question each (about 15 words) naming the claim in a few words and asking what backs it, with that claim as a short label in meta.claim. Only questions: no proposals, no fallbacks",
    tip: "Ask what backs each claim; if there's nothing, keep them as beliefs to check in one go.",
    cardType: "evidence",
    mode: "options",
  },
  {
    id: 5,
    block: "A",
    name: "Product goal",
    purpose:
      "Paragraph: why the goal must be a behavior people show, not a feature or a business result. Options: three alternative goals in the form \"Help [who] [do what], so that [impact]\"; one question on how success would be noticed",
    tip: "Pick one product goal only: something people will do, not a feature or a revenue figure.",
    cardType: "outcome",
    mode: "options",
  },
  {
    id: 6,
    block: "A",
    name: "User types",
    purpose:
      "Paragraph: who touches the product, and that needs differ by what people are trying to do, so one group comes first. Options, in this order: four or five candidate groups, each a proposal with what makes its need different (goal, stakes, expertise, constraints, frequency; never demographics) as its reason; then one question on who matters most, last. No other question",
    tip: "Pick the group that matters most now; the others stay for a later round.",
    cardType: "userTypes",
    mode: "options",
    // CHG-029: replaced by Ecosystem (9) and Segments and target (10).
    retired: true,
  },
  {
    id: 7,
    block: "A",
    // CHG-028: the stakeholder's note, one paragraph. Stored id 7 was Suspected pains (retired by
    // CHG-026); old cards of that step keep cardType "hypothesis" and show as "Earlier format".
    // CHG-029: retired too; notes already kept stay read-only.
    name: "What the stakeholder thinks (note)",
    purpose: "One paragraph the PM types: what the stakeholder thinks is going on for the chosen group, and how they would solve it. A note, never evidence; no options, no model call",
    tip: "Write what they believe in one paragraph; if they are not sure, leave it empty.",
    cardType: "hypothesis",
    mode: "note",
    retired: true,
  },
  {
    id: 8,
    block: "A",
    name: "Solution in mind",
    purpose:
      "Paragraph: that a solution only makes sense now that the pain is named. Options: three options that differ in mechanism, each with its impact and effort as its reason (a solution named earlier is one of them); one or two questions",
    tip: "Note the idea they have in mind as one option, not the answer.",
    cardType: "idea",
    mode: "options",
    retired: true,
  },
  {
    // CHG-029: the product-sense skill, Step 4 (segment the market), part 1.
    id: 9,
    block: "A",
    name: "Ecosystem",
    purpose:
      "Segment the market, part 1. Do not jump straight to a persona: first identify the ecosystem players, then choose the player you want to serve. Paragraph: that several players touch this and one must be served first. Options, in this order: three to five ecosystem players as proposals, distinct and together covering the ecosystem (MECE), each with why it matters as its reason; compare every option on five criteria, one short line each in meta.criteria (goal: how much serving it moves the product goal and the business goal; size: how many of them there are, in words, never a number; whyUs: how well it fits the company's strength and stays inside the guardrail; strength: how often and how badly they feel the problem; learnSoon: whether the team can find and interview them this week); then mark one option as the pick (meta.pick set to model, with meta.wrongIf: what would make the pick wrong, as something to check in the interviews) and another as the runner-up (meta.pick set to runner-up); then one question on which player to serve first, last. No other question",
    tip: "Pick one player to serve first: if they don't love it, nothing else matters.",
    cardType: "player",
    mode: "options",
  },
  {
    // CHG-029: the product-sense skill, Step 4 (segment the market), part 2.
    id: 10,
    block: "A",
    name: "Segments and target",
    purpose:
      "Segment the market, part 2. Choose two segmentation dimensions that actually change needs for the chosen player. Good dimensions usually change the goal or job to be done, the stakes or consequence level, the expertise level, the workflow constraints, or the frequency of the problem. Weak dimensions are demographic cuts that do not change the product meaningfully. Paragraph: the two dimensions and why they change needs. Options, in this order: one proposal per combination of segments (two segments on one dimension, two or three on the other, every combination once), each naming that segment in a few words, with a one-line read of it as its reason (for example \"Highest waste + highest mental load\"); the two dimensions are independent of each other, and the segments on each are distinct and together cover the player; compare every option on five criteria, one short line each in meta.criteria (goal: how much serving it moves the product goal and the business goal; size: how many of them there are, in words, never a number; whyUs: how well it fits the company's strength and stays inside the guardrail; strength: how often and how badly they feel the problem; learnSoon: whether the team can find and interview them this week); then mark one option as the pick (meta.pick set to model, with meta.wrongIf: what would make the pick wrong, as something to check in the interviews) and another as the runner-up (meta.pick set to runner-up); then one question on which segment to target first, last. No other question",
    tip: "We cut the player on two dimensions. Pick one segment; the others wait for a later round.",
    cardType: "segment",
    mode: "options",
  },
  { id: 11, block: "B", name: "Context and habits", purpose: "The last real occurrence", cardType: "context", mode: "questions", retired: true },
  {
    id: 12,
    block: "B",
    name: "Journey moments",
    purpose:
      "Pains, unmet needs and desires per moment of that occurrence; frequency through the story (the time before that), what it cost, who else was involved. CHG-007: the three questions come in this order: first one about a pain, then one about a need, then one about a desire, all anchored in the occurrence just told",
    cardType: "opportunity",
    mode: "questions",
    retired: true,
  },
  {
    id: 13,
    block: "B",
    name: "Current alternatives",
    purpose:
      "Plan B, tools used today, workarounds. One of the three questions turns a workaround the user mentioned into the need behind it (\"When you do that, what are you trying to avoid?\")",
    cardType: "alternatives",
    mode: "questions",
    retired: true,
  },
  {
    id: 14,
    block: "B",
    name: "Opportunities",
    purpose:
      "Paragraph: a short playback of this user's story, using only what they said. Options: two to five opportunity statements in the user's own words, each tagged pain, need or desire, with one exact quote and its source cards; a wish that names a solution becomes the need behind it, plus the wish as an idea; one closing question: which of these matters most to them",
    cardType: "opportunity",
    mode: "options",
    retired: true,
  },
  {
    // CHG-029: the product-sense skill, the end of Step 4: the persona, here with a real user.
    id: 15,
    block: "B",
    // CHG-039: the story interview (it was Persona).
    name: "Story",
    purpose:
      "The story interview. Paragraph: one short sentence to open the interview. Options, in this order: one open question that starts \"Tell me about the last time\" and names a concrete past situation from the round's context (never the product or a solution); then three to five stories as its fallbacks, each one proposal: one natural paragraph in the first person (\"I\"), as the user would tell it, about one specific recent case, covering what happened, what they did step by step, the frictions and the alternatives they tried, with its reason",
    tip: "Ask for the last time first; read a story only if they get stuck.",
    cardType: "persona",
    mode: "options",
  },
  {
    // CHG-029: the product-sense skill, Step 5 (map pain points), part 1.
    id: 16,
    block: "B",
    name: "Journey",
    purpose:
      "Break the user journey into 4-6 stages. Paragraph: one short sentence on walking through it from start to end. Options, in this order: one open question asking them to walk through the last time they did this, from start to end; then four to six journey stages as its fallbacks, in order, distinct (MECE), each a short stage name with what happens in it as its reason",
    tip: "With the trio, right after the interview: map the story into stages and keep the user's words under each.",
    cardType: "stage",
    mode: "options",
  },
  {
    // CHG-029: the product-sense skill, Step 5 (map pain points), part 2.
    id: 17,
    block: "B",
    name: "Opportunities",
    purpose:
      "List the frictions across the user's journey stages. Pain points describe user friction, not missing features: \"no structured progression after each video\" is a pain; \"no AI learning path\" is already a solution. Paragraph: one short sentence on what got in the way. Options, in this order: one open question asking what was hard or went wrong at each stage; then three to ten pain points as its fallbacks, in journey order, distinct (they do not overlap), each tied to one of the user's stages and with its reason",
    tip: "Tick what you heard in the story; choose the ★ top by its impact on the product goal.",
    cardType: "pain",
    mode: "options",
  },
  {
    // CHG-029: the product-sense skill, Step 5 (map pain points), part 3.
    id: 18,
    block: "B",
    name: "Prioritize",
    purpose:
      "Prioritize the top pain point using frequency (how often the user hits it) and severity (how badly it blocks the job, how underserved it is, and the emotional cost). This is the fulcrum of the whole interview: a vague or weak pain point makes the solution generic. Paragraph: one short sentence on choosing what matters most. Options, in this order: one row per pain they kept, as a proposal with its letter, its frequency and its severity, and why; then the top pain as one proposal with its letter, the letters of the other pains it would improve too when it is their root cause, and its reason; then one question asking which happens most and which hurts most",
    tip: "Let them correct frequency and severity; then agree on one top pain.",
    cardType: "pain",
    mode: "options",
  },
];

/**
 * CHG-007: Journey moments questions were tagged by position; Opportunities closed Block B.
 * CHG-029: both retired (stored ids 12 and 14 since migration 26).
 */
export const MOMENTS_STEP = 12;
export const OPPORTUNITIES_STEP = 14;
export const STEP_10_TAGS = ["pain", "need", "desire"] as const;
/** Steps whose cards carry an editable tag (both retired: their cards stay read-only). */
export const TAGGED_STEPS: readonly number[] = [MOMENTS_STEP, OPPORTUNITIES_STEP];

/** CHG-029: the steps that copy the product-sense skill (its Step 4 and Step 5). */
export const ECOSYSTEM_STEP = 9;
export const TARGET_STEP = 10;
export const PERSONA_STEP = 15;
export const JOURNEY_STEP = 16;
export const PAINS_STEP = 17;
export const PRIORITIZE_STEP = 18;
/** CHG-040a: the stored steps that are the trio's interview board on screen (9 and 10). */
export const BOARD_STEPS: readonly number[] = [16, 17];
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const MIN_SEGMENTS = 2;
export const MAX_SEGMENTS = 3;
export const MIN_STAGES = 4;
export const MAX_STAGES = 6;
export const MIN_PAINS = 3;
export const MAX_PAINS = 10;
/** CHG-039: the story interview offers three to five stories under its open question. */
export const MIN_STORIES = 3;
export const MAX_STORIES = 5;
/** CHG-039: the opening of the story interview, checked in code. */
export const STORY_OPENING = "Tell me about the last time";

/** CHG-039: the four parts of a story (the owner's interview guide), in order. */
export const STORY_PARTS = ["happened", "steps", "frictions", "alternatives"] as const;
export type StoryPart = (typeof STORY_PARTS)[number];
export const STORY_PART_LABEL: Record<StoryPart, string> = { happened: "What happened", steps: "Step by step", frictions: "Frictions", alternatives: "Alternatives" };
/** CHG-039: a follow-up for a part the PM marked missing when the model wrote none for it. */
export const STORY_FALLBACK_FOLLOW_UP: Record<StoryPart, string> = {
  happened: "When was that, and what happened?",
  steps: "What did you do first? And after that?",
  frictions: "What was the hardest part of doing it that way?",
  alternatives: "Had you tried another way before?",
};

/**
 * CHG-029: reads the options of a step that opens with one question and puts the skill's
 * proposals under it as fallbacks (Persona, Journey, Pain points): the question first, then
 * `min` to `max` proposals. Null otherwise.
 */
export function openingShape<T extends { kind: string }>(options: readonly T[], min: number, max: number, proposalKind = "proposal"): { question: T; fallbacks: T[] } | null {
  const [question, ...fallbacks] = options;
  if (!question || question.kind !== "question") return null;
  if (fallbacks.length < min || fallbacks.length > max) return null;
  return fallbacks.every((f) => f.kind === proposalKind) ? { question, fallbacks } : null;
}

/** CHG-029: how many proposals follow the opening question in Persona, Journey and Pain points. */
export const OPENING_RANGE: Record<number, [number, number]> = {
  [PERSONA_STEP]: [MIN_STORIES, MAX_STORIES],
  [JOURNEY_STEP]: [MIN_STAGES, MAX_STAGES],
  [PAINS_STEP]: [MIN_PAINS, MAX_PAINS],
};

/** CHG-033: the model's pick and its runner-up among a step's options, when both are there. */
export function modelPick<T extends { meta?: OptionMeta | null }>(options: readonly T[]): { pick: T; runnerUp: T } | null {
  const pick = options.filter((o) => o.meta?.pick === "model");
  const runnerUp = options.filter((o) => o.meta?.pick === "runner-up");
  return pick.length === 1 && runnerUp.length === 1 ? { pick: pick[0]!, runnerUp: runnerUp[0]! } : null;
}

/** CHG-029: Ecosystem: three to five players (proposals), then one question, last. Null otherwise. */
export function ecosystemShape<T extends { kind: string }>(options: readonly T[], proposalKind = "proposal"): { players: T[]; question: T } | null {
  const n = options.length;
  if (n < MIN_PLAYERS + 1 || n > MAX_PLAYERS + 1) return null;
  const players = options.slice(0, n - 1);
  const question = options[n - 1]!;
  if (!players.every((o) => o.kind === proposalKind)) return null;
  return question.kind === "question" ? { players, question } : null;
}

export interface Grid<T> {
  primary: { dimension: string; segments: string[] };
  secondary: { dimension: string; segments: string[] };
  /** cells[i][j]: the option for primary segment i and secondary segment j. */
  cells: T[][];
  question: T;
}

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * CHG-029: Segments and target: one proposal per cell (two or three segments on each of two
 * dimensions, every combination once, each naming its two segments in `meta.cell`), then one
 * question, last. Null otherwise.
 */
export function gridShape<T extends { kind: string; meta?: OptionMeta | null }>(options: readonly T[], proposalKind = "proposal"): Grid<T> | null {
  const question = options.at(-1);
  if (!question || question.kind !== "question") return null;
  const cells = options.slice(0, -1);
  if (cells.length === 0 || !cells.every((c) => c.kind === proposalKind && c.meta?.cell)) return null;
  const first = cells[0]!.meta!.cell!;
  if (sameText(first.primary.dimension, first.secondary.dimension)) return null;
  const primary: string[] = [];
  const secondary: string[] = [];
  for (const c of cells) {
    const cell = c.meta!.cell!;
    if (!sameText(cell.primary.dimension, first.primary.dimension) || !sameText(cell.secondary.dimension, first.secondary.dimension)) return null;
    if (!primary.some((p) => sameText(p, cell.primary.segment))) primary.push(cell.primary.segment);
    if (!secondary.some((p) => sameText(p, cell.secondary.segment))) secondary.push(cell.secondary.segment);
  }
  for (const list of [primary, secondary]) if (list.length < MIN_SEGMENTS || list.length > MAX_SEGMENTS) return null;
  // CHG-033: at most 2×3: one of the two dimensions has two segments.
  if (primary.length === MAX_SEGMENTS && secondary.length === MAX_SEGMENTS) return null;
  if (cells.length !== primary.length * secondary.length) return null;
  const grid = primary.map((p) => secondary.map((q) => cells.find((c) => sameText(c.meta!.cell!.primary.segment, p) && sameText(c.meta!.cell!.secondary.segment, q))));
  if (grid.some((row) => row.some((c) => !c))) return null;
  const full = grid as T[][];
  if (new Set(full.flat()).size !== cells.length) return null;
  return { primary: { dimension: first.primary.dimension, segments: primary }, secondary: { dimension: first.secondary.dimension, segments: secondary }, cells: full, question };
}

/**
 * CHG-029: Prioritize: one row per pain (a proposal with its letter, frequency and severity), then
 * the top pain (a proposal with `meta.top`), then one question, last. Null otherwise.
 */
export function prioritizeShape<T extends { kind: string; meta?: OptionMeta | null }>(options: readonly T[], proposalKind = "proposal"): { rows: T[]; top: T; question: T } | null {
  const n = options.length;
  if (n < 3) return null;
  const rows = options.slice(0, n - 2);
  const top = options[n - 2]!;
  const question = options[n - 1]!;
  if (!rows.every((r) => r.kind === proposalKind && r.meta?.letter && r.meta.frequency && r.meta.severity && !r.meta.top)) return null;
  if (top.kind !== proposalKind || !top.meta?.top || !top.meta.letter) return null;
  return question.kind === "question" ? { rows, top, question } : null;
}

/** CHG-029: the letter of the n-th pain (0-based): A, B, C… then AA, AB… past Z. */
export function painLetter(n: number): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return n < letters.length ? letters[n]! : `${letters[Math.floor(n / letters.length) - 1]}${letters[n % letters.length]}`;
}

/** CHG-029: the round's target: its step 10 card (a cell, or the answer naming one), or null. */
export function chosenTargetCard<T extends { step: number; kind: string; answer: string; copiedFrom?: string | null }>(cards: readonly T[]): T | null {
  const own = cards.filter((c) => c.step === TARGET_STEP && !c.copiedFrom);
  return own.find((c) => c.kind === "proposal") ?? own.find((c) => c.answer.trim() !== "") ?? null;
}

/** CHG-029: the chosen ecosystem player: its step 9 card (a proposal, or the answer naming one), or null. */
export function chosenPlayerCard<T extends { step: number; kind: string; answer: string }>(cards: readonly T[]): T | null {
  const own = cards.filter((c) => c.step === ECOSYSTEM_STEP);
  return own.find((c) => c.kind === "proposal") ?? own.find((c) => c.answer.trim() !== "") ?? null;
}

/** CHG-016: Clarify the request; its options are question/fallback pairs and a closing question. */
export const CLARIFY_STEP = 0;
export const MAX_CLARIFY_PAIRS = 2;

/**
 * CHG-044: Clarify in two rounds. Round 1 is the stored draft (pairs and the closing question);
 * round 2 is one or two more pairs, appended with `meta.round` 2, written once the first card of
 * round 1 is added. Null when the round 1 options are in no known shape.
 */
export function clarifyRounds<T extends { kind: string; meta?: OptionMeta | null }>(options: readonly T[], proposalKind = "proposal"): { round1: [T, T][]; round2: [T, T][]; closing: T } | null {
  const first = clarifyShape(options.filter((o) => o.meta?.round !== 2), proposalKind);
  if (!first) return null;
  const later = options.filter((o) => o.meta?.round === 2);
  const round2: [T, T][] = [];
  for (let i = 0; i + 1 < later.length; i += 2) round2.push([later[i]!, later[i + 1]!]);
  return { round1: first.pairs, round2, closing: first.closing };
}

/** CHG-044: one or two question/fallback pairs and nothing else: the shape of round 2. */
export function clarifyRound2Shape<T extends { kind: string }>(options: readonly T[], proposalKind = "proposal"): [T, T][] | null {
  const n = options.length;
  if (n === 0 || n % 2 !== 0 || n / 2 > MAX_CLARIFY_PAIRS) return null;
  const pairs: [T, T][] = [];
  for (let i = 0; i < n; i += 2) {
    if (options[i]!.kind !== "question" || options[i + 1]!.kind !== proposalKind) return null;
    pairs.push([options[i]!, options[i + 1]!]);
  }
  return pairs;
}

/**
 * CHG-044: round 1 is used once one of its candidates has a card, or the PM added their own step 0
 * card (whatever was answered first is what round 2 builds on). The closing question does not count.
 */
export function clarifyRound1Used<T extends { kind: string; state: string; meta?: OptionMeta | null }>(options: readonly T[], ownCard: boolean, proposalKind = "proposal"): boolean {
  const rounds = clarifyRounds(options, proposalKind);
  return !!rounds && (ownCard || rounds.round1.some((pair) => pair.some((o) => o.state === "answered")));
}

/** CHG-044: round 2 is due once round 1 is used, until it is written. */
export function clarifyRound2Due<T extends { kind: string; state: string; meta?: OptionMeta | null }>(options: readonly T[], ownCard: boolean, proposalKind = "proposal"): boolean {
  const rounds = clarifyRounds(options, proposalKind);
  return !!rounds && rounds.round2.length === 0 && clarifyRound1Used(options, ownCard, proposalKind);
}

/** CHG-044: true when the session has a step 0 card the PM wrote (not made from an option). */
export function ownClarifyCard(cards: readonly { step: number; source: string; copiedFrom?: string | null }[]): boolean {
  return cards.some((c) => c.step === CLARIFY_STEP && c.source === "own" && !c.copiedFrom);
}

/**
 * CHG-016: reads Clarify options in their fixed order: one or two pairs (a question, then the
 * proposal that is its fallback), then one closing question. Null for any other shape.
 */
export function clarifyShape<T extends { kind: string }>(options: readonly T[], proposalKind = "proposal"): { pairs: [T, T][]; closing: T } | null {
  const n = options.length;
  if (n % 2 === 0 || n < 3 || (n - 1) / 2 > MAX_CLARIFY_PAIRS) return null;
  const pairs: [T, T][] = [];
  for (let i = 0; i < n - 1; i += 2) {
    const q = options[i]!;
    const fallback = options[i + 1]!;
    if (q.kind !== "question" || fallback.kind !== proposalKind) return null;
    pairs.push([q, fallback]);
  }
  const closing = options[n - 1]!;
  return closing.kind === "question" ? { pairs, closing } : null;
}

/** CHG-017: Mission and vision; its options are one opening question, then its fallbacks. */
export const MISSION_STEP = 1;
export const MIN_MISSION_FALLBACKS = 2;
export const MAX_MISSION_FALLBACKS = 4;

/** CHG-017: one question first, then two to four proposals (missions to pick from). Null otherwise. */
export function missionShape<T extends { kind: string }>(options: readonly T[], proposalKind = "proposal"): { question: T; fallbacks: T[] } | null {
  const [question, ...fallbacks] = options;
  if (!question || question.kind !== "question") return null;
  if (fallbacks.length < MIN_MISSION_FALLBACKS || fallbacks.length > MAX_MISSION_FALLBACKS) return null;
  return fallbacks.every((f) => f.kind === proposalKind) ? { question, fallbacks } : null;
}

export interface FallbackGroup<T> {
  question: T;
  fallbacks: T[];
}

/**
 * CHG-017: the shared layout "a question with one or more fallbacks", for the steps that use it
 * (Clarify, Mission and vision). Null for any other step, or for options in another shape.
 */
export function fallbackShape<T extends { kind: string; part?: string | null; meta?: OptionMeta | null }>(step: number, options: readonly T[], proposalKind = "proposal"): { groups: FallbackGroup<T>[]; closing: T | null } | null {
  if (step === CLARIFY_STEP) {
    // CHG-044: round 1's pairs, then round 2's, then the closing question apart.
    const c = clarifyRounds(options, proposalKind);
    return c && { groups: [...c.round1, ...c.round2].map(([question, fallback]) => ({ question, fallbacks: [fallback] })), closing: c.closing };
  }
  if (step === MISSION_STEP) {
    const m = missionShape(options, proposalKind);
    return m && { groups: [m], closing: null };
  }
  // CHG-031: Evidence today: the questions, each on its own; the single "no data" option is apart.
  if (step === EVIDENCE_STEP) {
    const e = evidenceShape(options, proposalKind);
    return e && { groups: e.questions.map((question) => ({ question, fallbacks: [] })), closing: null };
  }
  // CHG-029: Persona, Journey and Pain points: the open question first, the skill's proposals under it.
  const range = OPENING_RANGE[step];
  if (range) {
    const o = openingShape(options, range[0], range[1], proposalKind);
    return o && { groups: [o], closing: null };
  }
  // CHG-020 amendment: a Rationale part asked as a question has its fallback under it.
  if (step === RATIONALE_STEP) {
    const r = rationaleShape(options, proposalKind);
    return r && { groups: r.flatMap((g) => (g.question ? [{ question: g.question, fallbacks: [g.proposal] }] : [])), closing: null };
  }
  return null;
}

/**
 * CHG-020: reads the Rationale options (the thesis option aside): the four parts in order, each
 * one proposal, or a question followed by its fallback proposal of the same part. Null otherwise.
 */
export function rationaleShape<T extends { kind: string; part?: string | null }>(options: readonly T[], proposalKind = "proposal"): { part: string; question: T | null; proposal: T }[] | null {
  const parts = options.filter((o) => o.part !== "thesis");
  const groups: { part: string; question: T | null; proposal: T }[] = [];
  let i = 0;
  for (const part of ["people", "now", "gap", "us"]) {
    const first = parts[i];
    if (!first || first.part !== part) return null;
    if (first.kind === proposalKind) {
      groups.push({ part, question: null, proposal: first });
      i += 1;
    } else {
      const fallback = parts[i + 1];
      if (first.kind !== "question" || !fallback || fallback.kind !== proposalKind || fallback.part !== part) return null;
      groups.push({ part, question: first, proposal: fallback });
      i += 2;
    }
  }
  return i === parts.length ? groups : null;
}

/** CHG-031: Evidence today; one to three questions, each with its claim, then one "no data" option. */
export const EVIDENCE_STEP = 4;
export const MAX_EVIDENCE_QUESTIONS = 3;
export const MAX_EVIDENCE_QUESTION_LENGTH = 120;
export const MAX_CLAIM_LENGTH = 60;
/** CHG-031: the single option, built in code, that keeps every claim still open as a belief to check. */
export const NO_DATA_OPTION = "No data on any of these yet: they are beliefs to check";
export const NO_DATA_WHY = "A claim with nothing behind it is kept to check later, not dropped.";

type EvidenceOption = { kind: string; state?: string; meta?: { claim?: string; noData?: boolean } | null };

/** CHG-031: the model's draft: one to three questions, each with its claim label. Null otherwise. */
export function evidenceQuestionsShape<T extends EvidenceOption>(options: readonly T[]): T[] | null {
  if (options.length === 0 || options.length > MAX_EVIDENCE_QUESTIONS) return null;
  return options.every((o) => o.kind === "question" && !!o.meta?.claim?.trim()) ? [...options] : null;
}

/** CHG-031: the stored step: the questions, then the single "no data" option, last. Null otherwise. */
export function evidenceShape<T extends EvidenceOption>(options: readonly T[], proposalKind = "proposal"): { questions: T[]; noData: T } | null {
  const noData = options[options.length - 1];
  if (!noData || noData.kind !== proposalKind || !noData.meta?.noData) return null;
  const questions = evidenceQuestionsShape(options.slice(0, -1));
  return questions && { questions, noData };
}

/** CHG-031: the claims whose question has no card yet. */
export function openClaims<T extends EvidenceOption>(questions: readonly T[]): string[] {
  return questions.filter((q) => q.state !== "answered").map((q) => q.meta!.claim!.trim());
}

/** CHG-031: what the single option says once added: the claims still open, named. */
export function noDataCardText(claims: readonly string[]): string {
  return `No data yet on: ${claims.join("; ")}. They are beliefs to check.`;
}

/** CHG-020: Rationale; its options are the four parts of the thesis, in order. */
export const RATIONALE_STEP = 3;
/** CHG-020: how each Rationale part, and the thesis, is labelled on screen. */
export const PART_LABEL: Record<OptionPart, string> = { people: "why it matters", now: "why now", gap: "what exists", us: "why us", thesis: "thesis" };

/** CHG-019: Business goal; its options are two or three goals, then a guardrail, then a question. */
export const BUSINESS_GOAL_STEP = 2;
export const MIN_GOALS = 2;
export const MAX_GOALS = 3;
export const GUARDRAIL_PREFIX = "Guardrail:";

/** CHG-019: reads step 2 options in their fixed order. Null for any other shape (or an older step). */
export function goalShape<T extends { kind: string; text: string }>(options: readonly T[], proposalKind = "proposal"): { goals: T[]; guardrail: T; question: T } | null {
  const n = options.length;
  if (n < MIN_GOALS + 2 || n > MAX_GOALS + 2) return null;
  const goals = options.slice(0, n - 2);
  const guardrail = options[n - 2]!;
  const question = options[n - 1]!;
  if (!goals.every((g) => g.kind === proposalKind && !isGuardrail(g.text))) return null;
  if (guardrail.kind !== proposalKind || !isGuardrail(guardrail.text)) return null;
  return question.kind === "question" ? { goals, guardrail, question } : null;
}

/** CHG-019: a guardrail is worded with its prefix, so it reads as a limit wherever it goes. */
export function isGuardrail(text: string): boolean {
  return text.trimStart().toLowerCase().startsWith(GUARDRAIL_PREFIX.toLowerCase());
}

/**
 * Once one option of a question-with-fallbacks group has a card (the question answered, or a
 * fallback added), the rest of that group is settled: they can no longer be ticked. The closing
 * question is not part of any group. CHG-019: the same holds for the goals of Business goal.
 * CHG-025: and for the groups of User types; `ownGroupChosen` says the PM wrote their own group.
 */
export function settledOptions<T extends { kind: string; state: string; text: string; part?: string | null; earlier?: boolean; meta?: OptionMeta | null }>(step: number, options: readonly T[], proposalKind = "proposal", ownGroupChosen = false): Set<T> {
  const settled = new Set<T>();
  // CHG-044: round 1 of Clarify is one choice: once used, its other candidate is not used.
  // Round 2's candidates are independent (each pair still settles on its own, below).
  if (step === CLARIFY_STEP && clarifyRound1Used(options, ownGroupChosen, proposalKind)) {
    for (const pair of clarifyRounds(options, proposalKind)!.round1) for (const o of pair) if (o.state !== "answered") settled.add(o);
  }
  // CHG-029: in Journey and Pain points every stage or pain can get its own card.
  const multi = step === JOURNEY_STEP || step === PAINS_STEP;
  for (const { question, fallbacks } of multi ? [] : (fallbackShape(step, options, proposalKind)?.groups ?? [])) {
    const group = [question, ...fallbacks];
    if (group.some((o) => o.state === "answered")) for (const o of group) if (o.state !== "answered") settled.add(o);
  }
  // CHG-031: in Evidence today, the "no data" option covers every question still open, and is
  // covered itself once every question has a card.
  if (step === EVIDENCE_STEP) {
    const e = evidenceShape(options, proposalKind);
    if (e && e.noData.state === "answered") for (const q of e.questions) if (q.state !== "answered") settled.add(q);
    if (e && e.noData.state !== "answered" && e.questions.every((q) => q.state === "answered")) settled.add(e.noData);
  }
  // CHG-019: in Business goal, the goals are one group with no question: one goal only.
  if (step === BUSINESS_GOAL_STEP) {
    const goals = goalShape(options, proposalKind)?.goals ?? [];
    if (goals.some((g) => g.state === "answered")) for (const g of goals) if (g.state !== "answered") settled.add(g);
  }
  // CHG-024: in Product goal, the proposed goals are one group too: one product goal only.
  if (step === PRODUCT_GOAL_STEP) {
    const goals = options.filter((o) => o.kind === proposalKind);
    if (goals.some((g) => g.state === "answered")) for (const g of goals) if (g.state !== "answered") settled.add(g);
  }
  // CHG-029: one ecosystem player and one target segment: their proposals are one group each.
  // CHG-033: the PM's own player or segment is the pick too.
  if (step === ECOSYSTEM_STEP || step === TARGET_STEP) {
    const picks = options.filter((o) => o.kind === proposalKind);
    if (ownGroupChosen || picks.some((g) => g.state === "answered")) for (const g of picks) if (g.state !== "answered") settled.add(g);
  }
  // CHG-025: in User types, the groups (with those carried from earlier rounds) are one group:
  // one user type per round. The PM's own statement chooses a group too.
  if (step === USER_TYPES_STEP) {
    const groups = userTypeGroups(options, proposalKind);
    if (ownGroupChosen || groups.some((g) => g.state === "answered")) for (const g of groups) if (g.state !== "answered") settled.add(g);
  }
  return settled;
}

/** CHG-025: User types; its proposals are candidate groups, and one is chosen per round. */
export const USER_TYPES_STEP = 6;
export const MIN_USER_TYPES = 4;
export const MAX_USER_TYPES = 5;

/**
 * CHG-025: reads the step 6 options generated for this round (groups carried from earlier rounds
 * aside): four or five groups, then one question on who matters most, last. Null otherwise.
 */
export function userTypesShape<T extends { kind: string; earlier?: boolean }>(options: readonly T[], proposalKind = "proposal"): { groups: T[]; question: T } | null {
  const own = options.filter((o) => !o.earlier);
  const n = own.length;
  if (n < MIN_USER_TYPES + 1 || n > MAX_USER_TYPES + 1) return null;
  const groups = own.slice(0, n - 1);
  const question = own[n - 1]!;
  if (!groups.every((g) => g.kind === proposalKind)) return null;
  return question.kind === "question" ? { groups, question } : null;
}

/**
 * CHG-025: the step 6 options that are groups to pick one from: those carried from earlier
 * rounds, then this round's. A step from before this change (another shape) has none, so no lock.
 */
export function userTypeGroups<T extends { kind: string; earlier?: boolean }>(options: readonly T[], proposalKind = "proposal"): T[] {
  const shape = userTypesShape(options, proposalKind);
  if (!shape) return [];
  return [...options.filter((o) => o.earlier), ...shape.groups];
}

/** CHG-025: the PM wrote their own group at step 6 (an own statement): it is the chosen one. */
export function ownGroupChosen(cards: readonly { step: number; source: string; kind: string; copiedFrom?: string | null }[], step: number): boolean {
  // CHG-029: the target segment (step 10) is the round's user type now; step 6 is kept for older rounds.
  // CHG-033: an own ecosystem player (step 9) is the pick too. Only the step's own cards count.
  // CHG-044: in Clarify, any step 0 card the PM wrote uses round 1.
  if (step === CLARIFY_STEP) return ownClarifyCard(cards);
  if (step !== USER_TYPES_STEP && step !== TARGET_STEP && step !== ECOSYSTEM_STEP) return false;
  return cards.some((c) => c.step === step && c.source === "own" && c.kind === "proposal" && !c.copiedFrom);
}

/** CHG-025: the user type a round chose: its step 6 group card, or the answer to "who matters most". */
export function chosenGroupCard<T extends { step: number; kind: string; answer: string; copiedFrom?: string | null }>(cards: readonly T[]): T | null {
  // CHG-029: the target segment chosen at step 10; rounds from before keep their step 6 card.
  const target = chosenTargetCard(cards);
  if (target) return target;
  const own = cards.filter((c) => c.step === USER_TYPES_STEP && !c.copiedFrom);
  return own.find((c) => c.kind === "proposal") ?? own.find((c) => c.answer.trim() !== "") ?? null;
}

/** CHG-025: the text of a chosen group card (a proposal's statement, a question's answer). */
export function groupText(card: { kind: string; asked: string; answer: string }): string {
  return card.kind === "proposal" ? card.asked : card.answer;
}

/** CHG-025: two group texts name the same group when they match ignoring case, spacing and end punctuation. */
export function sameGroup(a: string, b: string): boolean {
  return normaliseGroup(a) === normaliseGroup(b);
}

export function normaliseGroup(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").replace(/[.!?;:,\s]+$/, "").trim();
}

/** CHG-025: a new round shares steps 0 to 5 with the round it comes from. CHG-029: and Ecosystem. */
export const LAST_SHARED_STEP = 5;
export function isSharedStep(step: number): boolean {
  return step <= LAST_SHARED_STEP || step === ECOSYSTEM_STEP;
}

/** CHG-024: Product goal; its proposals are alternative goals, and only one can be chosen. */
export const PRODUCT_GOAL_STEP = 5;

/**
 * The step a session opens at in each block. CHG-029: Block B opens at Persona; stored ids 11 to
 * 14 are Block B steps from before (retired). Use `stepDef(step).block` to tell a step's block.
 */
export const FIRST_STEP_OF_BLOCK: Record<Block, number> = { A: 0, B: PERSONA_STEP };
export const LAST_STEP = STEPS.length - 1;
/** currentStep value once the PM moves past the last step. */
export const FINISHED = STEPS.length;

export function stepDef(id: number): StepDef {
  const def = STEPS[id];
  if (!def) throw new Error(`Unknown step ${id}`);
  return def;
}

/** CHG-028: the stakeholder's note (CHG-029: retired; notes already kept show read-only). */
export const NOTE_STEP = 7;
/** CHG-028: the name old cards of stored step 7 (from before CHG-026) are shown under. */
export const EARLIER_STEP_7_NAME = "Suspected pains";

/** CHG-029: Block A ends with Segments and target; Block B is stored as 15 to 18 (8 to 11 on screen). */
export const LAST_BLOCK_A_STEP = TARGET_STEP;

/** CHG-026: the steps of the flow, in order (retired steps left out). */
export const ACTIVE_STEPS: readonly StepDef[] = STEPS.filter((s) => !s.retired);

/** CHG-026: the first step of the flow after `id`, or FINISHED. */
export function nextActiveStep(id: number): number {
  return ACTIVE_STEPS.find((s) => s.id > id)?.id ?? FINISHED;
}

/** CHG-026: the last step of the flow before `id`, or null at the first step. */
export function previousActiveStep(id: number): number | null {
  return ACTIVE_STEPS.filter((s) => s.id < id).at(-1)?.id ?? null;
}

/**
 * CHG-050: the steps an open session can go back to from `current` (a step id, or FINISHED):
 * every step of the flow before it. A new round's shared steps belong to the round it comes
 * from (CHG-025), and a session with the trio's board has no step 11 screen (CHG-040a).
 */
export function goBackTargets(current: number, opts: { newRound: boolean; board: boolean }): number[] {
  return ACTIVE_STEPS.filter((s) => s.id < current)
    .filter((s) => !(opts.newRound && isSharedStep(s.id)))
    .filter((s) => !(opts.board && s.id === PRIORITIZE_STEP))
    .map((s) => s.id);
}

/**
 * CHG-050 part 3: the steps a closed session can go back to: as an open one, plus the step it was
 * closed at (a session can be closed before its last step).
 */
export function closedGoBackTargets(current: number, opts: { newRound: boolean; board: boolean }): number[] {
  return goBackTargets(Math.min(current + 1, FINISHED), opts);
}

/**
 * CHG-026: the number the PM sees: the step's place in the flow, so there is no gap where the
 * retired steps were (Block B reads 7 to 10). A retired step keeps its stored id.
 */
export function displayNumber(id: number): number {
  const at = ACTIVE_STEPS.findIndex((s) => s.id === id);
  return at === -1 ? id : at;
}
