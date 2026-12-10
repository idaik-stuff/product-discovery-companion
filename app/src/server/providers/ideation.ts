import { CRITIC_FLAG_KINDS, IDEA_TYPES, LENSES, LEVELS, LEVERS, type CriticFlagKind, type Lever, type DescribeInput, type DraftMvpInput, type ExploreInput, type ExplorerIdea, type IdeaType, type Lens, type Level, type MvpDraft, type Rated, type SolutionDraft } from "../../shared/types.ts";
import { unsaidNumbers } from "./number-guard.ts";
import { ProviderError } from "./types.ts";

export const MIN_EXPLORER_IDEAS = 3;
export const MAX_EXPLORER_IDEAS = 5;
export const MAX_HMW_WORDS = 30;
export const PICKED_IDEAS = 3;
export const MIN_STEPS = 4;
export const MAX_STEPS = 7;
export const MAX_HOW_LENGTH = 800;

function invalid(message: string): never {
  throw new ProviderError("invalid-output", message);
}

/**
 * The prompt numbers the quotes and the ideas, so "idea 2" or "quote 1" was said too (owner's test,
 * 2026-11-17: the critic's "differs" named an idea by its number and was refused).
 */
function numbered(xs: string[]): string[] {
  return xs.map((x, i) => `${i + 1}. ${x}`);
}

function guard(texts: string[], said: string, what: string): void {
  const unsaid = texts.flatMap((t) => unsaidNumbers(t, said));
  if (unsaid.length > 0) invalid(`The ${what} states a number that was never said (${unsaid.join(", ")}).`);
}

/**
 * CHG-010: three to five distinct ideas, each with a known type and lens, and no unsaid number.
 * CHG-042a: each also has its lever, the quote it answers (by number, when there are quotes), its
 * core mechanism, how it differs from the others and its riskiest assumption; no two share both
 * lever and mechanism.
 */
export function checkExplorerIdeas(value: unknown, input: ExploreInput): ExplorerIdea[] {
  if (!Array.isArray(value) || value.length < MIN_EXPLORER_IDEAS || value.length > MAX_EXPLORER_IDEAS) {
    invalid(`The Explorer did not return ${MIN_EXPLORER_IDEAS} to ${MAX_EXPLORER_IDEAS} ideas.`);
  }
  const ideas = value.map((raw: unknown) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const text = str(item.text);
    if (!text) invalid("The Explorer returned an empty idea.");
    if (!IDEA_TYPES.includes(item.type as IdeaType)) invalid("An Explorer idea has no valid type.");
    if (!LENSES.includes(item.lens as Lens)) invalid("An Explorer idea has no valid lens.");
    if (!LEVERS.includes(item.lever as Lever)) invalid("An Explorer idea has no valid lever.");
    const answers = item.answers;
    if (input.quotes.length > 0) {
      if (typeof answers !== "number" || !Number.isInteger(answers) || answers < 1 || answers > input.quotes.length) invalid("An Explorer idea answers a quote that does not exist.");
    }
    const mechanism = str(item.mechanism);
    const differs = str(item.differs);
    const riskiest = str(item.riskiest);
    if (!mechanism || !differs || !riskiest) invalid("An Explorer idea has no mechanism, no 'differs' or no riskiest assumption.");
    return { text, type: item.type as IdeaType, lens: item.lens as Lens, lever: item.lever as Lever, answers: input.quotes.length > 0 ? (answers as number) : null, mechanism, differs, riskiest };
  });
  if (new Set(ideas.map((i) => i.text.toLowerCase())).size !== ideas.length) invalid("The Explorer returned repeated ideas.");
  if (new Set(ideas.map((i) => `${i.lever}|${i.mechanism.toLowerCase()}`)).size !== ideas.length) invalid("Two Explorer ideas share both lever and mechanism.");
  guard(
    ideas.flatMap((i) => [i.text, i.mechanism, i.differs, i.riskiest]),
    [input.opportunity, ...input.quotes, ...input.goals, ...input.guardrails].join("\n"),
    "Explorer",
  );
  return ideas;
}

/**
 * CHG-010: a paragraph, four to seven steps, and a guardrail warning that can only point at a
 * guardrail given (its index); anything else is invalid or dropped.
 */
export function checkSolutionDraft(value: unknown, input: DescribeInput): SolutionDraft {
  const raw = (value ?? {}) as { howItSolves?: unknown; steps?: unknown; guardrail?: unknown; impact?: unknown; effort?: unknown };
  const howItSolves = typeof raw.howItSolves === "string" ? raw.howItSolves.trim() : "";
  if (!howItSolves) invalid("The draft has no 'how it solves'.");
  if (howItSolves.length > MAX_HOW_LENGTH) invalid(`'How it solves' is longer than ${MAX_HOW_LENGTH} characters.`);
  if (!Array.isArray(raw.steps) || raw.steps.length < MIN_STEPS || raw.steps.length > MAX_STEPS) invalid(`The story map does not have ${MIN_STEPS} to ${MAX_STEPS} steps.`);
  const steps = raw.steps.map((s: unknown) => (typeof s === "string" ? s.trim() : ""));
  if (steps.some((s) => !s)) invalid("The story map has an empty step.");
  let guardrail: SolutionDraft["guardrail"] = null;
  const g = raw.guardrail as { index?: unknown; why?: unknown } | null | undefined;
  if (g && typeof g === "object") {
    const index = g.index;
    const why = typeof g.why === "string" ? g.why.trim() : "";
    // AC-10: a warning must name a guardrail given; otherwise it is dropped, never invented.
    if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index < input.guardrails.length && why) guardrail = { index, why };
  }
  // CHG-030: user impact and effort, High, Medium or Low with why.
  const impact = checkRated(raw.impact, "user impact");
  const effort = checkRated(raw.effort, "effort");
  guard([howItSolves, ...steps, guardrail?.why ?? "", impact.why, effort.why], [input.solution.text, input.opportunity, ...input.quotes, ...input.guardrails].join("\n"), "draft");
  return { howItSolves, steps, guardrail, impact, effort };
}

/** CHG-030: a level (High, Medium or Low) with a non-empty why. */
export function checkRated(value: unknown, what: string): Rated {
  const v = (value ?? {}) as { level?: unknown; why?: unknown };
  const level = typeof v.level === "string" ? LEVELS.find((l) => l.toLowerCase() === (v.level as string).trim().toLowerCase()) : undefined;
  if (!level) invalid(`The ${what} is not High, Medium or Low.`);
  const why = typeof v.why === "string" ? v.why.trim() : "";
  if (!why) invalid(`The ${what} has no why.`);
  return { level: level as Level, why };
}

export const MAX_CORE_FEATURES = 3;
export const MIN_EXCLUSIONS = 1;
export const MAX_EXCLUSIONS = 2;
export const MIN_RISKS = 2;
export const MAX_RISKS = 3;

/**
 * CHG-030: the MVP draft (the skill's Step 6): one to three core features, one or two v1
 * exclusions, two or three risks each with a specific mitigation, and no unsaid number.
 */
export function checkMvpDraft(value: unknown, input: DraftMvpInput): MvpDraft {
  const raw = (value ?? {}) as { coreFeatures?: unknown; exclusions?: unknown; risks?: unknown };
  const texts = (v: unknown, what: string, min: number, max: number): string[] => {
    if (!Array.isArray(v) || v.length < min || v.length > max) invalid(`The MVP draft does not have ${min} to ${max} ${what}.`);
    const out = v.map((x: unknown) => (typeof x === "string" ? x.trim() : ""));
    if (out.some((x) => !x)) invalid(`The MVP draft has an empty ${what.replace(/s$/, "")}.`);
    if (new Set(out.map((x) => x.toLowerCase())).size !== out.length) invalid(`The MVP draft repeats ${what}.`);
    return out;
  };
  const coreFeatures = texts(raw.coreFeatures, "core features", 1, MAX_CORE_FEATURES);
  const exclusions = texts(raw.exclusions, "v1 exclusions", MIN_EXCLUSIONS, MAX_EXCLUSIONS);
  if (!Array.isArray(raw.risks) || raw.risks.length < MIN_RISKS || raw.risks.length > MAX_RISKS) invalid(`The MVP draft does not have ${MIN_RISKS} to ${MAX_RISKS} risks.`);
  const risks = raw.risks.map((r: unknown) => {
    const item = (r ?? {}) as { risk?: unknown; mitigation?: unknown };
    const risk = typeof item.risk === "string" ? item.risk.trim() : "";
    const mitigation = typeof item.mitigation === "string" ? item.mitigation.trim() : "";
    if (!risk || !mitigation) invalid("A risk has no text or no mitigation.");
    return { risk, mitigation };
  });
  guard(
    [...coreFeatures, ...exclusions, ...risks.flatMap((r) => [r.risk, r.mitigation])],
    // "v1" is the skill's own word for the first version, not a number anyone has to have said.
    [input.solution.text, ...input.steps, input.opportunity, ...input.quotes, ...input.goals, ...input.guardrails, ...(input.experiments ?? []).flatMap((e) => [e.assumption, e.criterion, e.outcome ?? ""]), "v1"].join("\n"),
    "MVP draft",
  );
  return { coreFeatures, exclusions, risks };
}

/** The warning shown: the guardrail in its own words, then the model's reason. */
export function guardrailWarning(draft: SolutionDraft, input: DescribeInput): string | null {
  if (!draft.guardrail) return null;
  return `May break the guardrail “${input.guardrails[draft.guardrail.index]}”: ${draft.guardrail.why}`;
}

/** CHG-042a: what the How-might-we line is written from: the target, what its users said, the product goal. */
export interface HmwInput {
  opportunity: string;
  quotes: string[];
  productGoal: string | null;
}

/** CHG-042a: one question starting "How might we", at most 30 words, no number never said. */
export function checkHmw(value: unknown, input: HmwInput): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^how might we\b/i.test(text)) invalid('The line does not start with "How might we".');
  if (!text.endsWith("?")) invalid("The line is not a question.");
  if (text.split(/\s+/).length > MAX_HMW_WORDS) invalid(`The line is longer than ${MAX_HMW_WORDS} words.`);
  guard([text], [input.opportunity, ...input.quotes, input.productGoal ?? ""].join("\n"), "How-might-we line");
  return text;
}

/** CHG-042a: what the pick receives: the ideas on the wall with their levers, the target and the product goal. */
export interface PickIdeasInput {
  opportunity: string;
  quotes: string[];
  productGoal: string | null;
  /** CHG-042b: with the critic's warnings (kinds only), when checked. */
  ideas: { text: string; lever: Lever | null; flags?: string[] }[];
}

export interface IdeasPick {
  /** 1-based positions in the input's ideas: three distinct (fewer when there are fewer). */
  ideas: number[];
  why: string;
  wrongIf: string;
}

/** CHG-042a: three distinct existing ideas (or all when fewer), a reason and a could-be-wrong-if, no number never said. */
export function checkIdeasPick(value: unknown, input: PickIdeasInput): IdeasPick {
  const raw = (value ?? {}) as { ideas?: unknown; why?: unknown; wrongIf?: unknown };
  const want = Math.min(PICKED_IDEAS, input.ideas.length);
  const ideas = Array.isArray(raw.ideas) ? [...new Set(raw.ideas as unknown[])] : [];
  if (ideas.length !== want || !ideas.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= input.ideas.length)) invalid(`The pick must name ${want} different ideas on the wall.`);
  const why = typeof raw.why === "string" ? raw.why.trim() : "";
  const wrongIf = typeof raw.wrongIf === "string" ? raw.wrongIf.trim() : "";
  if (!why || !wrongIf) invalid("The pick has no reason or no 'could be wrong if'.");
  guard([why, wrongIf], [input.opportunity, ...numbered(input.quotes), input.productGoal ?? "", ...numbered(input.ideas.map((i) => i.text))].join("\n"), "pick's reason");
  return { ideas: ideas as number[], why, wrongIf };
}

/** CHG-042b: what the critic receives: the target, what its users said, and the ideas on the wall. */
export interface CritiqueInput {
  opportunity: string;
  quotes: string[];
  ideas: { text: string; lever: Lever | null }[];
}

/** CHG-042b: one row per idea, in order; `of`, `dependsOn` and `answers` are 1-based positions. */
export interface Critique {
  ideas: { flags: { kind: CriticFlagKind; of: number | null }[]; differs: string; dependsOn: number[]; lever: Lever | null; answers: number | null }[];
}

/**
 * CHG-042b: one row per idea; known flag kinds, "feature-of" and "same-as" naming another idea,
 * a "differs" line, dependencies on other ideas, a lever and a quote when given; no number never said.
 */
export function checkCritique(value: unknown, input: CritiqueInput): Critique {
  const raw = (value ?? {}) as { ideas?: unknown };
  const n = input.ideas.length;
  if (!Array.isArray(raw.ideas) || raw.ideas.length !== n) invalid(`The critic must return one row per idea (${n}).`);
  const other = (v: unknown, self: number) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= n && v !== self;
  const ideas = (raw.ideas as unknown[]).map((r, i) => {
    const item = (r ?? {}) as { flags?: unknown; differs?: unknown; dependsOn?: unknown; lever?: unknown; answers?: unknown };
    const flags = (Array.isArray(item.flags) ? item.flags : []).map((f: unknown) => {
      const flag = (f ?? {}) as { kind?: unknown; of?: unknown };
      if (!CRITIC_FLAG_KINDS.includes(flag.kind as CriticFlagKind)) invalid("A critic flag has an unknown kind.");
      const needsOther = flag.kind === "feature-of" || flag.kind === "same-as";
      if (needsOther && !other(flag.of, i + 1)) invalid("A critic flag names an idea that does not exist.");
      return { kind: flag.kind as CriticFlagKind, of: needsOther ? (flag.of as number) : null };
    });
    const differs = typeof item.differs === "string" ? item.differs.trim() : "";
    if (!differs) invalid("A critic row has no 'differs'.");
    const dependsOn = Array.isArray(item.dependsOn) ? [...new Set(item.dependsOn as unknown[])] : [];
    if (!dependsOn.every((d) => other(d, i + 1))) invalid("A critic row depends on an idea that does not exist.");
    const lever = item.lever === null || item.lever === undefined ? null : (item.lever as Lever);
    if (lever !== null && !LEVERS.includes(lever)) invalid("A critic row has an unknown lever.");
    const answers = item.answers === null || item.answers === undefined ? null : item.answers;
    if (answers !== null && !(typeof answers === "number" && Number.isInteger(answers) && answers >= 1 && answers <= input.quotes.length)) invalid("A critic row answers a quote that does not exist.");
    return { flags, differs, dependsOn: dependsOn as number[], lever, answers: answers as number | null };
  });
  guard(ideas.map((i) => i.differs), [input.opportunity, ...numbered(input.quotes), ...numbered(input.ideas.map((i) => i.text))].join("\n"), "critic");
  return { ideas };
}
