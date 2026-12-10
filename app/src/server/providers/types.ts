import { CARD_TAGS, CRITERIA_KEYS, CRITERIA_LABEL, LEVELS, RATIONALE_PARTS, type CardTag, type Criteria, type Level, type OptionMeta, type OptionPart, type GuideOption, type GuideStep, type GuideSuggestions, type AssumptionCategory, type FindEvidenceInput, type FindEvidenceResult, type PreMortemInput, type SuggestAssumptionsInput, type SuggestAssumptionsResult, type DescribeInput, type DraftMvpInput, type MvpDraft, type ExploreInput, type ExplorerIdea, type SolutionDraft, type MergeInput, type MergeProposalItem, type ProviderErrorCode, type ProviderInfo, type ProviderInput, type SimulatedMode, type SuggestTestsInput, type TestIdea } from "../../shared/types.ts";
import type { DraftIntentInput, DraftIntentResult } from "../../shared/intent.ts";
import { BUSINESS_GOAL_STEP, CLARIFY_STEP, ECOSYSTEM_STEP, JOURNEY_STEP, MISSION_STEP, OPENING_RANGE, OPPORTUNITIES_STEP, PAINS_STEP, PERSONA_STEP, PRIORITIZE_STEP, RATIONALE_STEP, EVIDENCE_STEP, TARGET_STEP, USER_TYPES_STEP, MAX_CLAIM_LENGTH, MAX_EVIDENCE_QUESTION_LENGTH, MAX_EVIDENCE_QUESTIONS, MAX_PAINS, MAX_PLAYERS, MAX_SEGMENTS, MIN_SEGMENTS, MIN_STORIES, MAX_STORIES, STORY_OPENING, STORY_PARTS, type StoryPart, modelPick, clarifyShape, clarifyRound2Shape, ecosystemShape, evidenceQuestionsShape, goalShape, gridShape, missionShape, openingShape, prioritizeShape, rationaleShape, userTypesShape } from "../../shared/steps.ts";
import { unsaidNumbers } from "./number-guard.ts";
import type { Critique, CritiqueInput, HmwInput, IdeasPick, PickIdeasInput } from "./ideation.ts";
import type { CriticalPick, CriticalPickInput } from "./c4.ts";
import type { DraftIntentMdInput, IntentMdProse } from "../../shared/intent.ts";
import { BOARD_MAX_PAINS, BOARD_MAX_STAGES, BOARD_MIN_PAINS, BOARD_MIN_STAGES, FACTORS, FREQUENCIES, type Factor, type FactorLevel, type SuggestedLevel, MAX_FACT_WORDS, OPP_KINDS, TEAM_KINDS, factInStory, normaliseForMatch, storyWords, type Frequency, type OppKind } from "../../shared/board.ts";

/** Per-call options chosen in settings. Never contains session data or secrets beyond what the provider needs. */
export interface ProviderCallOptions {
  model: string;
  simulatedMode: SimulatedMode;
  /** Only passed to providers that declare `usesApiKey`. None do in CHG-002. */
  apiKey?: string;
}

/**
 * The app-owned contract every model provider implements (R9, R10).
 * Session, tree and storage code depend only on this interface.
 */
export interface GuideProvider extends ProviderInfo {
  /** Whether this provider needs the stored API key. */
  readonly usesApiKey: boolean;
  /** Block B: exactly three questions and at most one hypothesis, or throws ProviderError. */
  suggest(input: ProviderInput, options: ProviderCallOptions): Promise<GuideSuggestions>;
  /**
   * CHG-006a, Block A: one paragraph to say and three to six options, already checked with
   * `checkGuideStep`, or throws ProviderError.
   */
  guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep>;
  /**
   * CHG-006b: one line, the story so far, from the Block A cards in `input` only (already
   * checked with `checkStory`), or throws ProviderError.
   */
  tellStory(input: ProviderInput, options: ProviderCallOptions): Promise<string>;
  /**
   * CHG-006b: the Block A closing paragraph (for whom, which pain, which first bet), from the
   * Block A cards in `input` only (already checked with `checkSummary`), or throws ProviderError.
   */
  summarizeBlockA(input: ProviderInput, options: ProviderCallOptions): Promise<string>;
  /**
   * CHG-020: the Rationale thesis, one line, from the business goal and the step 3 cards in
   * `input` only (already checked with `checkThesis`), or throws ProviderError.
   */
  writeThesis(input: ProviderInput, options: ProviderCallOptions): Promise<string>;
  /**
   * CHG-008a, the Scribe: one proposal per card of the closing session, against this product's
   * tree (already checked with `checkMergeProposals`), or throws ProviderError.
   */
  proposeMerge(input: MergeInput, options: ProviderCallOptions): Promise<MergeProposalItem[]>;
  /** CHG-010, the Solution Explorer: three to six ideas with a lens each, from the target only (checked). */
  exploreSolutions(input: ExploreInput, options: ProviderCallOptions): Promise<ExplorerIdea[]>;
  /** CHG-010, the Guide: how one solution solves the target, its story map, and a guardrail warning (checked). */
  describeSolution(input: DescribeInput, options: ProviderCallOptions): Promise<SolutionDraft>;
  /** CHG-030, the Guide: the MVP's core features, v1 exclusions and risks with mitigations, for one solution only (checked). */
  draftMvp(input: DraftMvpInput, options: ProviderCallOptions): Promise<MvpDraft>;
  /** CHG-011, the Guide: assumptions per story map step (or a reason for none) and two line checks (checked). */
  suggestAssumptions(input: SuggestAssumptionsInput, options: ProviderCallOptions): Promise<SuggestAssumptionsResult>;
  /** CHG-011, the Devil's Advocate: three to six reasons the solution failed (checked). */
  preMortem(input: PreMortemInput, options: ProviderCallOptions): Promise<{ text: string; category: AssumptionCategory }[]>;
  /** CHG-012, the mapping hint: which evidence rows bear on one assumption, by number (checked). */
  findEvidence(input: FindEvidenceInput, options: ProviderCallOptions): Promise<FindEvidenceResult>;
  /** CHG-013b, the Guide: one to three ways to test one assumption, each with a criterion (checked). */
  suggestTests(input: SuggestTestsInput, options: ProviderCallOptions): Promise<TestIdea[]>;
  /** CHG-014, the Guide: the intent document's nine sections, worded from its numbered facts only (checked). */
  draftIntent(input: DraftIntentInput, options: ProviderCallOptions): Promise<DraftIntentResult>;
  /**
   * CHG-004: returns the same texts with only spelling fixed, one per input, in order.
   * Optional: providers without it leave text as typed.
   */
  fixSpelling?(texts: string[], options: ProviderCallOptions): Promise<string[]>;
  /**
   * CHG-027: the spelling fix of each text and, apart, a grammar suggestion or null, in one call.
   * Optional: a provider with only fixSpelling gives no grammar suggestions.
   */
  checkWriting?(texts: string[], options: ProviderCallOptions): Promise<WritingCheck[]>;
  /**
   * CHG-039: which of the four parts the story told at step 8 covers (the step 8 cards in `input`
   * only), and a follow-up question for each missing part (checked with `checkStoryJudgment`).
   * Optional: without it the PM marks the parts by hand.
   */
  judgeStory?(input: ProviderInput, options: ProviderCallOptions): Promise<StoryJudgment>;
  /**
   * CHG-040a: the interview board's journey: four to six stages, each with excerpts of the user's
   * answers (the step 8 cards in `input` only), checked with `checkJourneyDraft`.
   */
  draftJourney?(input: ProviderInput, options: ProviderCallOptions): Promise<JourneyDraft>;
  /**
   * CHG-040a: the board's opportunities (needs, pains and desires the user told), each tied to a
   * stage with its kind, a frequency and a severity, and the model's advice (the ones it would
   * tick, its ★ top), from the stages, facts and the product goal only; checked with `checkOppsDraft`.
   */
  draftOpportunities?(input: BoardOppsInput, options: ProviderCallOptions): Promise<OppsDraft>;
  /** CHG-040a: the kind of one opportunity the trio typed (need, pain, desire or solution), checked. */
  classifyOpportunity?(input: ClassifyInput, options: ProviderCallOptions): Promise<Classification>;
  /**
   * CHG-040b: the one opportunity of a merged board the model would keep for the segment (biggest
   * impact on the product goal), with why and what would make it wrong; checked with `checkPick`.
   */
  pickOpportunity?(input: PickInput, options: ProviderCallOptions): Promise<OpportunityPick>;
  /** CHG-041: the moment (stage) the trio works on first, from the moments' summaries and the product goal only; checked with `checkMomentPick`. */
  pickMoment?(input: MomentPickInput, options: ProviderCallOptions): Promise<MomentPick>;
  /** CHG-042a: the How-might-we line for C3, from the target, its quotes and the product goal only (checked with `checkHmw`). */
  howMightWe?(input: HmwInput, options: ProviderCallOptions): Promise<string>;
  /** CHG-042a: the model's pick of three different approaches among the ideas on the wall (checked with `checkIdeasPick`). */
  pickIdeas?(input: PickIdeasInput, options: ProviderCallOptions): Promise<IdeasPick>;
  /** CHG-042b: the critic: checks every idea on the wall against the target (checked with `checkCritique`); it never writes an idea. */
  critiqueIdeas?(input: CritiqueInput, options: ProviderCallOptions): Promise<Critique>;
  /** CHG-043: the critical assumptions to test first, one or two per option (checked with `checkCriticalPick`). */
  pickCritical?(input: CriticalPickInput, options: ProviderCallOptions): Promise<CriticalPick>;
  /** CHG-046: the two paragraphs of intent.md (checked with `checkIntentMdProse`). */
  draftIntentMd?(input: DraftIntentMdInput, options: ProviderCallOptions): Promise<IntentMdProse>;
}

/** CHG-041: each moment's summary and opportunities (never a left-out one), and the product goal. */
export interface MomentPickInput {
  productGoal: string | null;
  moments: { text: string; users: number; of: number; topFor: number; worstSeverity: string | null; opps: { text: string; kind: string; users: number; topFor: number; frequency: string | null; severity: string | null }[] }[];
}

/** CHG-041: `moment` is a 1-based position in the input. */
export interface MomentPick {
  moment: number;
  why: string;
  wrongIf: string;
}

/** CHG-041: an existing moment, a reason and a could-be-wrong-if, with no number never said. */
export function checkMomentPick(value: unknown, input: MomentPickInput): MomentPick {
  const raw = (value ?? {}) as { moment?: unknown; why?: unknown; wrongIf?: unknown };
  const n = raw.moment;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > input.moments.length) invalid("The pick names a moment that does not exist.");
  const why = textOf(raw.why);
  const wrongIf = textOf(raw.wrongIf);
  if (!why || !wrongIf) invalid("The pick has no reason or no 'could be wrong if'.");
  const said: ProviderInput = {
    // The model sees the moments numbered, and how many there are: those numbers were said too.
    trigger: `${input.productGoal ?? ""}
${input.moments.length} moments`,
    block: "B",
    step: { id: 0, name: "", purpose: "" },
    previous: input.moments.map((m, i) => ({ step: 0, stepName: "", asked: `${i + 1}. ${m.text}`, answer: `${m.users} of ${m.of} users, top for ${m.topFor}, ${m.opps.length} opportunities: ${m.opps.map((o) => `${o.text} (${o.users} users, top for ${o.topFor})`).join("; ")}`, kind: "question" as const })),
    language: "en",
  };
  guardNumbers(why, said, "pick's reason");
  guardNumbers(wrongIf, said, "pick's reason");
  return { moment: n, why, wrongIf };
}

/**
 * CHG-040b: the merged board's opportunities (never a left-out one) and the round's product goal.
 * CHG-051: with `factors`, the data the Target tab shows under each factor (built in code from the
 * tree), so the model also suggests the four levels; an empty list is "?" (no data, no level).
 */
export interface PickInput {
  productGoal: string | null;
  opps: { text: string; kind: string; users: number; of: number; topFor: number; frequency: string | null; severity: string | null; factors?: { customer: string[]; market: string[] } }[];
  /** CHG-051: the Company column's data, the same for every opportunity. */
  company?: string[];
}

/** CHG-040b: `opp` is a 1-based position in the input. CHG-051: `levels` by that position. */
export interface OpportunityPick {
  opp: number;
  why: string;
  wrongIf: string;
  levels?: Record<number, Partial<Record<Factor, SuggestedLevel>>>;
}

/** CHG-051: one opportunity's four levels as the model writes them ("none" = no level). */
export interface RawLevels {
  opp: number;
  size: { level: string; why: string };
  customer: { level: string; why: string };
  market: { level: string; why: string };
  company: { level: string; why: string };
}

/** CHG-040b: an existing opportunity, a reason and a could-be-wrong-if, with no number never said. */
export function checkPick(value: unknown, input: PickInput): OpportunityPick {
  const raw = (value ?? {}) as { opp?: unknown; why?: unknown; wrongIf?: unknown; levels?: unknown };
  const n = raw.opp;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > input.opps.length) invalid("The pick names an opportunity that does not exist.");
  const why = textOf(raw.why);
  const wrongIf = textOf(raw.wrongIf);
  if (!why || !wrongIf) invalid("The pick has no reason or no 'could be wrong if'.");
  const said: ProviderInput = {
    // The model sees the opportunities numbered, and how many there are: those numbers were said too.
    trigger: `${input.productGoal ?? ""}
${input.opps.length} opportunities`,
    block: "B",
    step: { id: 0, name: "", purpose: "" },
    previous: input.opps.map((o, i) => ({ step: 0, stepName: "", asked: `${i + 1}. ${o.text}`, answer: [`${o.users} of ${o.of} users, top for ${o.topFor}`, ...(o.factors?.customer ?? []), ...(o.factors?.market ?? [])].join("\n"), kind: "question" as const })),
    language: "en",
  };
  if (input.company?.length) said.trigger += `\n${input.company.join("\n")}`;
  guardNumbers(why, said, "pick's reason");
  guardNumbers(wrongIf, said, "pick's reason");
  return { opp: n, why, wrongIf, ...(raw.levels === undefined ? {} : { levels: checkLevels(raw.levels, input, said) }) };
}

/**
 * CHG-051: the model's levels, one entry per opportunity at most. A factor whose column has no
 * data ("?") gets no level, whatever the model says; a broken entry makes the output invalid.
 */
function checkLevels(value: unknown, input: PickInput, said: ProviderInput): Record<number, Partial<Record<Factor, SuggestedLevel>>> {
  if (!Array.isArray(value)) invalid("The levels are not a list.");
  const out: Record<number, Partial<Record<Factor, SuggestedLevel>>> = {};
  for (const item of value as RawLevels[]) {
    const n = item?.opp;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > input.opps.length || out[n]) invalid("The levels name an opportunity that does not exist, or twice.");
    const o = input.opps[n - 1]!;
    const hasData: Record<Factor, boolean> = { size: true, customer: (o.factors?.customer.length ?? 0) > 0, market: (o.factors?.market.length ?? 0) > 0, company: (input.company?.length ?? 0) > 0 };
    const row: Partial<Record<Factor, SuggestedLevel>> = {};
    for (const f of FACTORS) {
      const cell = (item as unknown as Record<string, { level?: unknown; why?: unknown } | undefined>)[f];
      const level = typeof cell?.level === "string" ? cell.level.toLowerCase() : "";
      if (level === "none" || !hasData[f]) continue;
      if (level !== "high" && level !== "medium" && level !== "low") invalid(`A level is not High, Medium or Low: ${String(cell?.level)}.`);
      const why = textOf(cell?.why);
      if (!why) invalid("A level has no why.");
      guardNumbers(why, said, "level's why");
      row[f] = { level: level as FactorLevel, why };
    }
    out[n] = row;
  }
  return out;
}

/** CHG-040a: the journey the model proposes from the story. */
export interface JourneyDraft {
  stages: { name: string; why: string; facts: string[] }[];
}

/** CHG-040a: what the opportunities draft receives: the board's stages and facts, and the round's product goal. */
export interface BoardOppsInput {
  trigger: string;
  productGoal: string | null;
  stages: { name: string; facts: string[] }[];
}

/** CHG-040a: the opportunities draft; `stage`, `opp` and `covers` are 1-based positions. */
export interface OppsDraft {
  opps: { stage: number; kind: "need" | "pain" | "desire"; text: string; why: string; frequency: Frequency; frequencyWhy: string; severity: Level; severityWhy: string; tick: boolean }[];
  top: { opp: number; covers: number[]; why: string; wrongIf: string };
}

/** CHG-040a: one opportunity the trio typed, its stage and that stage's facts only. */
export interface ClassifyInput {
  text: string;
  stage: string;
  facts: string[];
}

export interface Classification {
  kind: OppKind;
  why: string;
}

/** CHG-040a: words that name a product or a way to solve it; an opportunity names the user's need, pain or desire instead. */
export const SOLUTION_WORDS = /\b(app|apps|application|feature|features|tool|platform|dashboard|software|website|button|chatbot|integration)\b/i;

/** CHG-040a: the user's words in the journey input (the step 8 cards; a story they reacted to counts). */
function storyAnswers(input: ProviderInput): string[] {
  return storyWords(input.previous);
}

/**
 * CHG-040a: four to six distinct stages, each with a reason and at least one fact; every fact is
 * a short excerpt found word for word in the user's answers; no number that was never said.
 * A fact that is not the user's words (or too long) is left out, not shown; a stage left with no
 * fact is left out too. The draft is invalid only when fewer than four stages remain.
 */
export function checkJourneyDraft(value: unknown, input: ProviderInput): JourneyDraft {
  const raw = (value ?? {}) as { stages?: unknown };
  if (!Array.isArray(raw.stages) || raw.stages.length < BOARD_MIN_STAGES || raw.stages.length > BOARD_MAX_STAGES) {
    invalid(`The journey must have ${BOARD_MIN_STAGES} to ${BOARD_MAX_STAGES} stages.`);
  }
  const answers = storyAnswers(input);
  const seen = new Set<string>();
  let dropped: string | null = null;
  const stages = (raw.stages as unknown[]).flatMap((st) => {
    const item = (st ?? {}) as { name?: unknown; why?: unknown; facts?: unknown };
    const name = textOf(item.name);
    const why = textOf(item.why);
    if (!name || !why) invalid("A stage has no name or no reason.");
    const key = normaliseForMatch(name);
    if (seen.has(key)) invalid(`The stage "${name}" is repeated.`);
    seen.add(key);
    guardNumbers(name, input, "stage name");
    const proposed = Array.isArray(item.facts) ? item.facts.map(textOf).filter((f) => f) : [];
    const facts = proposed.filter((f) => {
      if (wordCount(f) > MAX_FACT_WORDS) dropped ??= `A fact is longer than ${MAX_FACT_WORDS} words: "${f}".`;
      else if (!factInStory(f, answers)) dropped ??= `A fact is not in the user's answers: "${f}".`;
      else return true;
      return false;
    });
    if (facts.length === 0) {
      dropped ??= `The stage "${name}" has no fact.`;
      return [];
    }
    return [{ name, why, facts }];
  });
  if (stages.length < BOARD_MIN_STAGES) invalid(dropped ?? `The journey must have ${BOARD_MIN_STAGES} to ${BOARD_MAX_STAGES} stages.`);
  return { stages };
}

/** CHG-040a: what the opportunities draft may build on, for the number guard. */
function boardSaid(input: BoardOppsInput): ProviderInput {
  const previous = input.stages.map((st) => ({ step: 0, stepName: "", asked: st.name, answer: st.facts.join("\n"), kind: "question" as const }));
  return { trigger: [input.trigger, input.productGoal ?? ""].join("\n"), block: "B", step: { id: 0, name: "", purpose: "" }, previous, language: "en" };
}

/**
 * CHG-040a: three to ten distinct opportunities in journey order, each a need, a pain or a desire
 * on a stage with a frequency and a severity from the fixed scales and their reasons, never naming
 * a product; the model ticks at least one and picks its ★ top among those, with what it also
 * improves; no number never said.
 */
export function checkOppsDraft(value: unknown, input: BoardOppsInput): OppsDraft {
  const raw = (value ?? {}) as { opps?: unknown; top?: unknown };
  if (!Array.isArray(raw.opps) || raw.opps.length < BOARD_MIN_PAINS || raw.opps.length > BOARD_MAX_PAINS) {
    invalid(`The draft must have ${BOARD_MIN_PAINS} to ${BOARD_MAX_PAINS} opportunities.`);
  }
  const said = boardSaid(input);
  const seen = new Set<string>();
  let lastStage = 0;
  const opps = (raw.opps as unknown[]).map((p) => {
    const item = (p ?? {}) as Record<string, unknown>;
    const stage = item.stage;
    if (typeof stage !== "number" || !Number.isInteger(stage) || stage < 1 || stage > input.stages.length) invalid("An opportunity names a stage that does not exist.");
    if (stage < lastStage) invalid("The opportunities are not in journey order.");
    lastStage = stage;
    const text = textOf(item.text);
    const why = textOf(item.why);
    if (!text || !why) invalid("An opportunity has no text or no reason.");
    const kind = textOf(item.kind) as "need" | "pain" | "desire";
    if (!(TEAM_KINDS as readonly string[]).includes(kind)) invalid(`An opportunity's kind is not need, pain or desire: "${text}".`);
    if (SOLUTION_WORDS.test(text)) invalid(`An opportunity names a solution, not the user's need: "${text}".`);
    const key = normaliseForMatch(text);
    if (seen.has(key)) invalid(`The opportunity "${text}" is repeated.`);
    seen.add(key);
    const frequency = textOf(item.frequency) as Frequency;
    const severity = textOf(item.severity) as Level;
    if (!FREQUENCIES.includes(frequency)) invalid(`A frequency is not one of ${FREQUENCIES.join(", ")}.`);
    if (!LEVELS.includes(severity)) invalid(`A severity is not one of ${LEVELS.join(", ")}.`);
    const frequencyWhy = textOf(item.frequencyWhy);
    const severityWhy = textOf(item.severityWhy);
    if (!frequencyWhy || !severityWhy) invalid("A frequency or severity has no reason.");
    if (typeof item.tick !== "boolean") invalid("An opportunity does not say whether the model would tick it.");
    for (const t of [text, why, frequencyWhy, severityWhy]) guardNumbers(t, said, "opportunity");
    return { stage, kind, text, why, frequency, frequencyWhy, severity, severityWhy, tick: item.tick };
  });
  if (!opps.some((p) => p.tick)) invalid("The model ticks no opportunity.");
  const top = (raw.top ?? {}) as { opp?: unknown; covers?: unknown; why?: unknown; wrongIf?: unknown };
  const n = opps.length;
  const topPain = top.opp;
  if (typeof topPain !== "number" || !Number.isInteger(topPain) || topPain < 1 || topPain > n) invalid("The ★ top names an opportunity that does not exist.");
  if (!opps[topPain - 1]!.tick) invalid("The ★ top is not one the model would tick.");
  const covers = Array.isArray(top.covers) ? [...new Set(top.covers as unknown[])] : [];
  if (!covers.every((c) => typeof c === "number" && Number.isInteger(c) && c >= 1 && c <= n && c !== topPain)) invalid("The ★ top covers an opportunity that does not exist.");
  const topWhy = textOf(top.why);
  const wrongIf = textOf(top.wrongIf);
  if (!topWhy || !wrongIf) invalid("The ★ top has no reason or no 'could be wrong if'.");
  guardNumbers(topWhy, said, "★ top reason");
  guardNumbers(wrongIf, said, "★ top reason");
  return { opps, top: { opp: topPain, covers: covers as number[], why: topWhy, wrongIf } };
}

/** CHG-040a: one of need, pain, desire or solution, with a reason. */
export function checkClassification(value: unknown): Classification {
  const raw = (value ?? {}) as { kind?: unknown; why?: unknown };
  const kind = textOf(raw.kind) as OppKind;
  if (!OPP_KINDS.includes(kind)) invalid(`The kind must be one of ${OPP_KINDS.join(", ")}.`);
  const why = textOf(raw.why);
  if (!why) invalid("The classification has no reason.");
  return { kind, why };
}


/** CHG-039: the model's judgment of the story so far. */
export interface StoryJudgment {
  parts: Record<StoryPart, boolean>;
  followUps: Partial<Record<StoryPart, string>>;
}

/**
 * CHG-039: four booleans, and for each part judged missing one follow-up question (ends with "?",
 * no number that was never said). A follow-up for a covered part is ignored.
 */
export function checkStoryJudgment(value: unknown, input: ProviderInput): StoryJudgment {
  const raw = (value ?? {}) as { parts?: Record<string, unknown>; followUps?: Record<string, unknown> };
  const parts = {} as Record<StoryPart, boolean>;
  const followUps: Partial<Record<StoryPart, string>> = {};
  for (const part of STORY_PARTS) {
    const covered = raw.parts?.[part];
    if (typeof covered !== "boolean") invalid(`The judgment does not say whether the story covers "${part}".`);
    parts[part] = covered;
    if (covered) continue;
    const q = textOf(raw.followUps?.[part]);
    if (!q || !q.endsWith("?")) invalid(`The judgment has no follow-up question for "${part}".`);
    guardNumbers(q, input, "follow-up question");
    followUps[part] = q;
  }
  return { parts, followUps };
}

/** CHG-027: one text checked: its spelling fix, and a grammar suggestion the PM may use (or null). */
export interface WritingCheck {
  spelling: string;
  grammar: string | null;
  /** CHG-038: the text in English when it is not in English; null or absent otherwise. */
  translation?: string | null;
}

/** CHG-027: true when the provider can check spelling (with or without grammar). */
export function canCheckWriting(provider: GuideProvider): boolean {
  return typeof provider.checkWriting === "function" || typeof provider.fixSpelling === "function";
}

/** CHG-027: checks texts with the provider: one call, through checkWriting when it has it. */
export async function checkWritingWith(provider: GuideProvider, texts: string[], options: ProviderCallOptions): Promise<WritingCheck[]> {
  if (provider.checkWriting) return provider.checkWriting(texts, options);
  if (provider.fixSpelling) return (await provider.fixSpelling(texts, options)).map((spelling) => ({ spelling, grammar: null }));
  return texts.map((spelling) => ({ spelling, grammar: null }));
}

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export const SUGGESTION_COUNT = 3;

/** Validates provider output: exactly three non-empty, distinct strings. */
export function checkQuestions(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== SUGGESTION_COUNT) {
    throw new ProviderError("invalid-output", `The provider did not return ${SUGGESTION_COUNT} questions.`);
  }
  const questions = value.map((q) => (typeof q === "string" ? q.trim() : ""));
  if (questions.some((q) => q.length === 0) || new Set(questions).size !== questions.length) {
    throw new ProviderError("invalid-output", "The provider returned empty or repeated questions.");
  }
  return questions;
}

/** CHG-005: validates the hypothesis. Empty or missing means none; it must differ from the questions. */
export function checkHypothesis(value: unknown, questions: string[]): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new ProviderError("invalid-output", "The provider returned an invalid hypothesis.");
  const text = value.trim();
  if (!text) return null;
  if (questions.includes(text)) throw new ProviderError("invalid-output", "The hypothesis repeats one of the questions.");
  return text;
}

export function checkSuggestions(value: { questions?: unknown; hypothesis?: unknown }): GuideSuggestions {
  const questions = checkQuestions(value.questions);
  return { questions, hypothesis: checkHypothesis(value.hypothesis, questions) };
}

export const MIN_OPTIONS = 3;
export const MAX_OPTIONS = 6;
export const MAX_RATIONALE_OPTIONS = 8;
/** Block A: the prompt asks for under 200 characters; code allows some slack before rejecting a draft. */
export const MAX_SAY_LENGTH = 260;
/** Step 12 plays back the user's story, so its paragraph may be longer (the prompt asks for under 350). */
export const MAX_PLAYBACK_SAY_LENGTH = 450;
/** The step whose options are questions only (Evidence today). */
/** Evidence today (step 4); questions only until CHG-023, now question/fallback pairs. */
export const QUESTIONS_ONLY_STEP = 4;

function invalid(message: string): never {
  throw new ProviderError("invalid-output", message);
}

/**
 * CHG-006a: validates a Block A draft in code. Rejects an empty or long paragraph, a wrong
 * number of options, empty or repeated options, a proposal without a reason, a question
 * without a question mark, a proposal in step 4, and any number that was never said.
 */
export function checkGuideStep(value: unknown, input: ProviderInput): GuideStep {
  const raw = (value ?? {}) as { say?: unknown; options?: unknown };
  const say = typeof raw.say === "string" ? raw.say.trim() : "";
  if (!say) invalid("The provider returned no paragraph.");
  const maxSay = input.step.id === OPPORTUNITIES_STEP ? MAX_PLAYBACK_SAY_LENGTH : MAX_SAY_LENGTH;
  if (say.length > maxSay) invalid(`The paragraph is longer than ${maxSay} characters.`);
  // CHG-020: the Rationale may have up to eight options (each part a question with its fallback).
  // CHG-029: the skill's steps have their own counts (a grid, up to ten pains, a row per pain).
  const maxOptions = OPTION_LIMITS[input.step.id]?.[1] ?? (input.step.id === RATIONALE_STEP ? MAX_RATIONALE_OPTIONS : MAX_OPTIONS);
  // CHG-031: Evidence today may ask about a single claim (one question).
  // CHG-044: Clarify's second round may be a single question and its fallback.
  const minOptions = input.clarifyRound === 2 ? 2 : (OPTION_LIMITS[input.step.id]?.[0] ?? (input.step.id === EVIDENCE_STEP ? 1 : MIN_OPTIONS));
  if (!Array.isArray(raw.options) || raw.options.length < minOptions || raw.options.length > maxOptions) {
    invalid(`The provider did not return ${minOptions} to ${maxOptions} options.`);
  }
  const opportunities = input.step.id === OPPORTUNITIES_STEP;
  const options: GuideOption[] = raw.options.map((o: unknown) => {
    const item = (o ?? {}) as { kind?: unknown; text?: unknown; why?: unknown; tag?: unknown; quote?: unknown; sources?: unknown; part?: unknown; meta?: unknown };
    const kind = item.kind === "proposal" || item.kind === "question" ? item.kind : invalid("An option has no valid kind.");
    const text = typeof item.text === "string" ? item.text.trim() : "";
    if (!text) invalid("The provider returned an empty option.");
    const why = typeof item.why === "string" && item.why.trim() ? item.why.trim() : null;
    if (kind === "proposal" && !why) invalid("A proposal has no reason.");
    // The story interview's opening ("Tell me about the last time…", CHG-039) is an invitation and may end with a period.
    if (kind === "question" && !text.endsWith("?") && !(text.startsWith(STORY_OPENING) && text.endsWith("."))) invalid("A question does not end with a question mark.");
    if (opportunities && kind === "proposal") return { kind, text, why, ...checkOpportunity(item, input) };
    // CHG-031: an Evidence today question carries its claim, in a few words.
    if (input.step.id === EVIDENCE_STEP && kind === "question") return { kind, text, why: null, meta: { claim: checkClaim(item.meta) } };
    // CHG-029: the skill's steps carry a structured part on their proposals.
    if (META_STEPS.includes(input.step.id) && kind === "proposal") return { kind, text, why, meta: checkMeta(input, item.meta) };
    // CHG-020: only the Rationale step keeps a part.
    const part = input.step.id === RATIONALE_STEP && RATIONALE_PARTS.includes(item.part as OptionPart) ? { part: item.part as OptionPart } : {};
    return { kind, text, why: kind === "proposal" ? why : null, ...part };
  });
  if (opportunities) {
    const proposals = options.filter((o) => o.kind === "proposal").length;
    if (proposals < MIN_OPPORTUNITIES || proposals > MAX_OPPORTUNITIES) invalid(`Opportunities must offer ${MIN_OPPORTUNITIES} to ${MAX_OPPORTUNITIES} statements.`);
    if (options.length - proposals > 1) invalid("Opportunities may close with one question only.");
  }
  // CHG-029: the top pain names one of the Prioritize rows, so it may repeat that row's text.
  const distinct = options.filter((o) => !o.meta?.top);
  if (new Set(distinct.map((o) => o.text.toLowerCase())).size !== distinct.length) invalid("The provider returned repeated options.");
  // CHG-031: one to three short questions, each with its claim; the "no data" option is built in code.
  if (input.step.id === EVIDENCE_STEP) {
    if (!evidenceQuestionsShape(options)) invalid(`Evidence today must give one to ${MAX_EVIDENCE_QUESTIONS} questions, each with its claim, and no proposal.`);
    if (new Set(options.map((o) => o.meta!.claim!.toLowerCase())).size !== options.length) invalid("Two Evidence today questions name the same claim.");
    if (options.some((o) => o.kind === "question" && o.text.length > MAX_EVIDENCE_QUESTION_LENGTH)) invalid(`An Evidence today question is longer than ${MAX_EVIDENCE_QUESTION_LENGTH} characters.`);
  }
  // CHG-016: one or two question/fallback pairs, then one closing question.
  // CHG-044: Clarify's second round: one or two pairs that do not ask again what step 0 asked.
  if (input.step.id === CLARIFY_STEP && input.clarifyRound === 2) {
    const pairs = clarifyRound2Shape(options);
    if (!pairs) invalid("Clarify round 2 must give one or two questions, each followed by its fallback proposal, and nothing else.");
    if (pairs.length === 2 && clarifyQuestionsOverlap(pairs[0]![0].text, pairs[1]![0].text, input.trigger)) {
      invalid("The two round 2 questions ask almost the same thing; ask two different ambiguities, or only one.");
    }
    const asked = input.previous.filter((p) => p.step === CLARIFY_STEP).map((p) => p.asked);
    if (pairs.some(([q]) => asked.some((a) => q.text.toLowerCase() === a.toLowerCase() || clarifyQuestionsOverlap(q.text, a, input.trigger)))) {
      invalid("A round 2 question asks again what step 0 already asked.");
    }
  } else if (input.step.id === CLARIFY_STEP) {
    const shape = clarifyShape(options);
    if (!shape) invalid("Clarify the request must give one or two questions, each followed by its fallback proposal, then one closing question.");
    // CHG-036: the two ambiguities sit on different axes; two questions sharing most of their words do not.
    if (shape.pairs.length === 2 && clarifyQuestionsOverlap(shape.pairs[0]![0].text, shape.pairs[1]![0].text, input.trigger)) {
      invalid("The two Clarify questions ask almost the same thing; ask two different ambiguities, or only one.");
    }
  }
  // CHG-017: one opening question, then two to four missions as its fallbacks.
  if (input.step.id === MISSION_STEP && !missionShape(options)) {
    invalid("Mission and vision must give one opening question, then two to four missions as its fallbacks, and no other question.");
  }
  // CHG-019: two or three goals, then one guardrail ("Guardrail: …"), then one question.
  if (input.step.id === BUSINESS_GOAL_STEP && !goalShape(options)) {
    invalid('Business goal must give two or three goals, then one guardrail starting with "Guardrail:", then one question on money or timing.');
  }
  // CHG-025: four or five candidate groups, then one question on who matters most.
  if (input.step.id === USER_TYPES_STEP && !userTypesShape(options)) {
    invalid("User types must give four or five candidate groups, each a proposal, then one question on who matters most, last.");
  }
  // CHG-029: the product-sense skill's steps.
  if (input.step.id === ECOSYSTEM_STEP && !ecosystemShape(options)) {
    invalid(`Ecosystem must give three to ${MAX_PLAYERS} players, each a proposal with its criteria, then one question on which player to serve first, last.`);
  }
  // CHG-033: one pick and one runner-up, two different options of the step.
  if ((input.step.id === ECOSYSTEM_STEP || input.step.id === TARGET_STEP) && !modelPick(options)) {
    invalid("The step must mark exactly one option as the model's pick and another as the runner-up.");
  }
  if (input.step.id === TARGET_STEP && !gridShape(options)) {
    invalid(`Segments and target must give one proposal per combination of two different dimensions, two segments on one and two or ${MAX_SEGMENTS} on the other (every combination once), then one question, last.`);
  }
  const opening = OPENING_RANGE[input.step.id];
  if (opening && !openingShape(options, opening[0], opening[1])) {
    invalid(`${input.step.name} must give one open question first, then ${opening[0] === opening[1] ? opening[0] : `${opening[0]} to ${opening[1]}`} proposals as its fallbacks.`);
  }
  if (input.step.id === PRIORITIZE_STEP) checkPrioritize(options);
  // CHG-039: the story interview: "Tell me about the last time…", then stories that show all four parts.
  if (input.step.id === PERSONA_STEP) checkStories(options);
  // CHG-020: the four Rationale parts, one each, in order.
  if (input.step.id === RATIONALE_STEP && !rationaleShape(options)) {
    invalid("Rationale must give the four parts in order (why it matters to people, why now, what exists and its gap, why us), each a proposal, or a question followed by its fallback proposal of the same part.");
  }

  const said = [input.trigger, ...input.previous.flatMap((p) => [p.asked, p.answer])].join("\n");
  // CHG-029: in Block B the skill's proposals may name an age, a family or a routine (owner's
  // decision); the guard still covers the paragraph and every Block A draft.
  const guarded = input.block === "B" && META_STEPS.includes(input.step.id) ? [say, ...options.filter((o) => o.kind === "question").map((o) => o.text)] : [say, ...options.flatMap((o) => [o.text, o.why ?? "", o.meta?.claim ?? "", o.meta?.wrongIf ?? "", ...Object.values(o.meta?.criteria ?? {})])];
  const unsaid = guarded.flatMap((t) => unsaidNumbers(t, said));
  if (unsaid.length > 0) invalid(`The draft states a number that was never said (${unsaid.join(", ")}).`);
  return { say, options };
}

/** CHG-029: the steps whose proposals carry a structured part. */
const META_STEPS: readonly number[] = [ECOSYSTEM_STEP, TARGET_STEP, JOURNEY_STEP, PAINS_STEP, PRIORITIZE_STEP, PERSONA_STEP];

/** CHG-039: the four excerpts of a proposed story (checked against its text in `checkStories`). */
function checkStoryParts(value: unknown): NonNullable<OptionMeta["parts"]> {
  const p = (value ?? {}) as Record<string, unknown>;
  const parts = { happened: textOf(p.happened), steps: textOf(p.steps), frictions: textOf(p.frictions), alternatives: textOf(p.alternatives) };
  for (const part of STORY_PARTS) if (!parts[part]) invalid(`A story does not show its part "${part}".`);
  return parts;
}

const FIRST_PERSON = /\b(i|i'm|i've|i'd|my|me|mine|myself|we|we're|we've|we'd|our|ours|us)\b/i;

/**
 * CHG-039: the story interview. The open question starts "Tell me about the last time"; each
 * story is in the first person, told as the user would tell it ("I"; owner, 2026-11-14), and each of its four parts is words found in the story.
 */
function checkStories(options: readonly GuideOption[]): void {
  const [question, ...stories] = options;
  if (!question || !question.text.startsWith(STORY_OPENING)) invalid(`The story interview's open question must start "${STORY_OPENING}".`);
  for (const s of stories) {
    if (!FIRST_PERSON.test(s.text)) invalid("A story is not in the first person; write it as the user would tell it, with \"I\".");
    const parts = s.meta?.parts;
    const text = s.text.toLowerCase();
    if (!parts || STORY_PARTS.some((part) => !text.includes(parts[part].toLowerCase()))) invalid("A story's part is not in its text.");
  }
}

/** CHG-029: fewest and most options of the skill's steps. */
const OPTION_LIMITS: Record<number, [number, number]> = {
  [ECOSYSTEM_STEP]: [4, MAX_PLAYERS + 1],
  [TARGET_STEP]: [5, MIN_SEGMENTS * MAX_SEGMENTS + 1],
  [PAINS_STEP]: [4, MAX_PAINS + 1],
  [PRIORITIZE_STEP]: [3, MAX_PAINS + 2],
  [JOURNEY_STEP]: [5, 7],
  [PERSONA_STEP]: [MIN_STORIES + 1, MAX_STORIES + 1],
};

function textOf(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** CHG-033: the five criteria lines of a player or segment, and the model's pick or runner-up mark. */
function checkPickMeta(m: Record<string, unknown>): Pick<OptionMeta, "criteria" | "pick" | "wrongIf"> {
  const c = (m.criteria ?? {}) as Record<string, unknown>;
  const criteria = Object.fromEntries(CRITERIA_KEYS.map((k) => [k, textOf(c[k])])) as unknown as Criteria;
  const missing = CRITERIA_KEYS.filter((k) => !criteria[k]);
  if (missing.length > 0) invalid(`An option has no ${missing.map((k) => CRITERIA_LABEL[k]).join(", ")} line.`);
  const pick = m.pick === "model" || m.pick === "runner-up" ? m.pick : undefined;
  const wrongIf = textOf(m.wrongIf);
  if (pick === "model" && !wrongIf) invalid("The model's pick does not say what would make it wrong.");
  return { criteria, ...(pick ? { pick } : {}), ...(pick === "model" ? { wrongIf } : {}) };
}

/** CHG-029: the stages the user confirmed at Journey (their cards), as named on the cards. */
function stagesOf(input: ProviderInput): string[] {
  return input.previous.filter((p) => p.step === JOURNEY_STEP && p.kind === "proposal").map((p) => p.asked.trim());
}

/** CHG-029: the letters of the pains the user kept at Pain points. */
function lettersOf(input: ProviderInput): string[] {
  return input.previous.flatMap((p) => (p.step === PAINS_STEP && p.kind === "proposal" && p.meta?.letter ? [p.meta.letter] : []));
}

/** CHG-031: the claim of an Evidence today question: a short label, required. */
function checkClaim(value: unknown): string {
  const claim = textOf((value as { claim?: unknown } | null)?.claim);
  if (!claim) invalid("An Evidence today question has no claim label.");
  if (claim.length > MAX_CLAIM_LENGTH) invalid(`A claim label is longer than ${MAX_CLAIM_LENGTH} characters.`);
  return claim;
}

/** CHG-029: the structured part of a proposal, by step. */
function checkMeta(input: ProviderInput, value: unknown): OptionMeta | undefined {
  const m = (value ?? {}) as Record<string, unknown>;
  const step = input.step.id;
  if (step === ECOSYSTEM_STEP) return checkPickMeta(m);
  if (step === PERSONA_STEP) return { parts: checkStoryParts(m.parts) };
  if (step === TARGET_STEP) {
    const c = (m.cell ?? {}) as { primary?: { dimension?: unknown; segment?: unknown }; secondary?: { dimension?: unknown; segment?: unknown } };
    const side = (x: { dimension?: unknown; segment?: unknown } | undefined) => {
      const dimension = textOf(x?.dimension);
      const segment = textOf(x?.segment);
      if (!dimension || !segment) invalid("A cell does not name its two dimensions and segments.");
      return { dimension, segment };
    };
    return { cell: { primary: side(c.primary), secondary: side(c.secondary) }, ...checkPickMeta(m) };
  }
  if (step === PAINS_STEP) {
    const stage = textOf(m.stage);
    const stages = stagesOf(input);
    const known = stages.find((s) => s.toLowerCase() === stage.toLowerCase());
    if (!known) invalid(`A pain is not tied to one of the user's stages (${stage || "none"}).`);
    return { stage: known };
  }
  if (step === PRIORITIZE_STEP) {
    const letter = textOf(m.letter).toUpperCase();
    const letters = lettersOf(input);
    if (!letters.includes(letter)) invalid(`A row names a pain letter the user did not keep (${letter || "none"}).`);
    if (m.top === true) {
      const covers = Array.isArray(m.covers) ? [...new Set(m.covers.map((l) => textOf(l).toUpperCase()).filter((l) => l && l !== letter))] : [];
      if (covers.some((l) => !letters.includes(l))) invalid("The top pain covers a pain letter the user did not keep.");
      return { top: true, letter, covers };
    }
    const frequency = textOf(m.frequency);
    const severity = textOf(m.severity);
    if (!frequency || !severity) invalid("A row has no frequency or severity.");
    return { letter, frequency, severity };
  }
  return undefined;
}

/**
 * CHG-029: rows for the user's pains, each pain at most once (a pain the user rejected may be left
 * out), and one top pain among them.
 */
function checkPrioritize(options: GuideOption[]): void {
  const shape = prioritizeShape(options);
  if (!shape) invalid("Prioritize must give one row per pain (letter, frequency, severity), then the top pain, then one question, last.");
  const rows = shape.rows.map((r) => r.meta!.letter!);
  if (new Set(rows).size !== rows.length) invalid("Prioritize gives a pain more than one row.");
  if (!rows.includes(shape.top.meta!.letter!)) invalid("The top pain is not one of the rows.");
}

export const MIN_OPPORTUNITIES = 2;
export const MAX_OPPORTUNITIES = 5;

/** Surrounding whitespace and quote marks are trimmed; nothing else is normalised. */
export function trimQuote(quote: string): string {
  return quote.trim().replace(/^["'\u201C\u201D\u2018\u2019]+|["'\u201C\u201D\u2018\u2019]+$/g, "").trim();
}

/**
 * CHG-007: a step 12 proposal needs a tag, a quote and at least one source (1-based positions
 * in the input's card list). Quote check: the quote must be an exact substring of the answer of
 * one of its source cards ("no invented quotes").
 */
function checkOpportunity(item: { tag?: unknown; quote?: unknown; sources?: unknown }, input: ProviderInput): { tag: CardTag; quote: string; sources: number[] } {
  const tag = CARD_TAGS.includes(item.tag as CardTag) ? (item.tag as CardTag) : invalid("An opportunity has no valid tag.");
  const quote = typeof item.quote === "string" ? trimQuote(item.quote) : "";
  if (!quote) invalid("An opportunity has no quote.");
  const sources = Array.isArray(item.sources) ? item.sources : [];
  if (sources.length === 0) invalid("An opportunity names no source card.");
  for (const n of sources) {
    if (!Number.isInteger(n) || n < 1 || n > input.previous.length) invalid("An opportunity names a source card that does not exist.");
  }
  const positions = [...new Set(sources as number[])];
  if (!positions.some((n) => input.previous[n - 1]!.answer.includes(quote))) invalid(`The quote is not in the user's answers: "${quote}".`);
  return { tag, quote, sources: positions };
}

export const MAX_STORY_LENGTH = 200;
export const MAX_SUMMARY_LENGTH = 800;

function saidIn(input: ProviderInput): string {
  return [input.trigger, ...input.previous.flatMap((p) => [p.asked, p.answer])].join("\n");
}

function guardNumbers(text: string, input: ProviderInput, what: string): void {
  const unsaid = unsaidNumbers(text, saidIn(input));
  if (unsaid.length > 0) invalid(`The ${what} states a number that was never said (${unsaid.join(", ")}).`);
}

/** CHG-006b: one non-empty line of at most 200 characters, with no number that was never said. */
/**
 * CHG-020: one thesis line of at most 400 characters, with no number that was never said.
 * CHG-036: said in one breath, at most 30 words.
 */
export const MAX_THESIS_LENGTH = 400;
export const MAX_THESIS_WORDS = 30;
export function checkThesis(value: unknown, input: ProviderInput): string {
  const thesis = typeof value === "string" ? value.trim() : "";
  if (!thesis) invalid("The provider returned no thesis.");
  if (thesis.length > MAX_THESIS_LENGTH) invalid(`The thesis is longer than ${MAX_THESIS_LENGTH} characters.`);
  if (wordCount(thesis) > MAX_THESIS_WORDS) invalid(`The thesis is longer than ${MAX_THESIS_WORDS} words.`);
  if (/[\r\n]/.test(thesis)) invalid("The thesis has a line break.");
  guardNumbers(thesis, input, "thesis");
  return thesis;
}

export function checkStory(value: unknown, input: ProviderInput): string {
  const story = typeof value === "string" ? value.trim() : "";
  if (!story) invalid("The provider returned no story line.");
  if (story.length > MAX_STORY_LENGTH) invalid(`The story line is longer than ${MAX_STORY_LENGTH} characters.`);
  if (/[\r\n]/.test(story)) invalid("The story line has a line break.");
  guardNumbers(story, input, "story line");
  return story;
}

/** CHG-006b: a non-empty paragraph of at most 800 characters, with no number that was never said. */
export function checkSummary(value: unknown, input: ProviderInput): string {
  const summary = typeof value === "string" ? value.trim() : "";
  if (!summary) invalid("The provider returned no summary.");
  if (summary.length > MAX_SUMMARY_LENGTH) invalid(`The summary is longer than ${MAX_SUMMARY_LENGTH} characters.`);
  guardNumbers(summary, input, "summary");
  return summary;
}

/** CHG-036: the number of words in a text. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const FUNCTION_WORDS = new Set(
  "the and for but not you your yours our ours its it's this that these those with without from into onto about what which who whom whose when where why how are was were has have had does did doing can could would should will shall may might must mean means meant any all both either neither each other some just only also very more most such than then there their them they one two own".split(" "),
);

/** CHG-036: the content words of a question, leaving out function words and the trigger's own words. */
function contentWords(text: string, trigger: string): Set<string> {
  const words = (t: string) => t.toLowerCase().replace(/['’]s\b/g, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !FUNCTION_WORDS.has(w));
  const triggerWords = new Set(words(trigger));
  return new Set(words(text).filter((w) => !triggerWords.has(w)));
}

/** CHG-036: share of content words above which two Clarify questions count as the same question. */
export const CLARIFY_OVERLAP = 0.5;

/**
 * CHG-036: true when two Clarify questions share at least two content words and at least half of
 * the shorter one's. A safety net for near-repeats; the prompt keeps the axes apart.
 */
export function clarifyQuestionsOverlap(a: string, b: string, trigger: string): boolean {
  const wa = contentWords(a, trigger);
  const wb = contentWords(b, trigger);
  const shared = [...wa].filter((w) => wb.has(w)).length;
  const smaller = Math.min(wa.size, wb.size);
  return shared >= 2 && smaller > 0 && shared / smaller >= CLARIFY_OVERLAP;
}
