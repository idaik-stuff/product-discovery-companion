import {
  CATEGORIES,
  TEST_TYPES,
  type AssumptionCategory,
  type FindEvidenceInput,
  type FindEvidenceResult,
  type PreMortemInput,
  type SuggestAssumptionsInput,
  type SuggestAssumptionsResult,
  type TestIdea,
  type TestType,
} from "../../shared/types.ts";
import { unsaidNumbers } from "./number-guard.ts";
import { ProviderError } from "./types.ts";

export const MIN_REASONS = 3;
export const MAX_REASONS = 6;
export const LINE_CHECKS = 2;

function invalid(message: string): never {
  throw new ProviderError("invalid-output", message);
}

function item(raw: unknown, what: string): { text: string; category: AssumptionCategory } {
  const i = (raw ?? {}) as { text?: unknown; category?: unknown };
  const text = typeof i.text === "string" ? i.text.trim() : "";
  if (!text) invalid(`An empty ${what}.`);
  if (!CATEGORIES.includes(i.category as AssumptionCategory)) invalid(`A ${what} has no valid category.`);
  return { text, category: i.category as AssumptionCategory };
}

function guard(texts: string[], said: string, what: string): void {
  const unsaid = texts.flatMap((t) => unsaidNumbers(t, said));
  if (unsaid.length > 0) invalid(`The ${what} states a number that was never said (${unsaid.join(", ")}).`);
}

/**
 * CHG-011: every story map step appears once (by its 1-based position), with at least one
 * suggestion or a reason for none; exactly two line checks; valid categories; no unsaid number.
 */
export function checkSuggestions(value: unknown, input: SuggestAssumptionsInput): SuggestAssumptionsResult {
  const raw = (value ?? {}) as { steps?: unknown; checks?: unknown };
  if (!Array.isArray(raw.steps)) invalid("The Guide returned no steps.");
  const byPosition = new Map<number, { suggestions: { text: string; category: AssumptionCategory }[]; none: string | null }>();
  for (const s of raw.steps as unknown[]) {
    const step = (s ?? {}) as { position?: unknown; suggestions?: unknown; none?: unknown };
    const position = step.position;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > input.steps.length || byPosition.has(position)) {
      invalid("The Guide returned a step that does not exist, or one twice.");
    }
    const suggestions = Array.isArray(step.suggestions) ? step.suggestions.map((x) => item(x, "suggestion")) : [];
    const none = typeof step.none === "string" && step.none.trim() ? step.none.trim() : null;
    if (suggestions.length === 0 && !none) invalid(`Step ${position} has no suggestion and no reason.`);
    byPosition.set(position, { suggestions, none: suggestions.length > 0 ? null : none });
  }
  if (byPosition.size !== input.steps.length) invalid("The Guide skipped a story map step.");
  if (!Array.isArray(raw.checks) || raw.checks.length !== LINE_CHECKS) invalid(`The Guide did not return the ${LINE_CHECKS} line checks.`);
  const checks = (raw.checks as unknown[]).map((c) => item(c, "line check"));
  const steps = input.steps.map((_, i) => byPosition.get(i + 1)!);
  guard(
    [...steps.flatMap((s) => [...s.suggestions.map((x) => x.text), s.none ?? ""]), ...checks.map((c) => c.text)],
    [input.solution, input.howItSolves, ...input.steps, input.opportunity, ...input.goals].join("\n"),
    "Guide",
  );
  return { steps, checks };
}

/** CHG-011: three to six distinct pre-mortem reasons with valid categories and no unsaid number. */
/**
 * CHG-012: every picked row number exists and appears once, with a valid relation. Quotes are
 * never taken from the model; the engine shows the stored row by its number.
 */
export function checkFindEvidence(value: unknown, input: FindEvidenceInput): FindEvidenceResult {
  if (!Array.isArray(value)) invalid("The Guide returned no evidence list.");
  const seen = new Set<number>();
  return value.map((raw) => {
    const r = (raw ?? {}) as { position?: unknown; relation?: unknown };
    const position = r.position;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > input.rows.length) invalid("The Guide named an evidence row that does not exist.");
    if (seen.has(position)) invalid("The Guide named the same evidence row twice.");
    seen.add(position);
    if (r.relation !== "supports" && r.relation !== "contradicts") invalid("An evidence row has no valid relation.");
    return { position, relation: r.relation };
  });
}

export const MIN_TEST_IDEAS = 1;
export const MAX_TEST_IDEAS = 3;

/**
 * CHG-013b: one to three test ideas, each with a valid type, a plan, who takes part, and a
 * criterion "at least n of m" with whole numbers 0 < n <= m.
 */
export function checkSuggestTests(value: unknown): TestIdea[] {
  if (!Array.isArray(value) || value.length < MIN_TEST_IDEAS || value.length > MAX_TEST_IDEAS) invalid(`The Guide did not return ${MIN_TEST_IDEAS} to ${MAX_TEST_IDEAS} test ideas.`);
  return value.map((raw) => {
    const i = (raw ?? {}) as { type?: unknown; plan?: unknown; participants?: unknown; criterion?: unknown; n?: unknown; m?: unknown };
    if (!TEST_TYPES.includes(i.type as TestType)) invalid("A test idea has no valid type.");
    const text = (v: unknown, what: string) => {
      const t = typeof v === "string" ? v.trim() : "";
      if (!t) invalid(`A test idea has no ${what}.`);
      return t;
    };
    const plan = text(i.plan, "plan");
    const participants = text(i.participants, "participants");
    const criterion = text(i.criterion, "success criterion");
    const { n, m } = i;
    if (typeof n !== "number" || typeof m !== "number" || !Number.isInteger(n) || !Number.isInteger(m) || n < 1 || n > m) invalid("A test idea's criterion needs whole numbers with 0 < N ≤ M.");
    return { type: i.type as TestType, plan, participants, criterion: { text: criterion, n, m } };
  });
}

export function checkPreMortem(value: unknown, input: PreMortemInput): { text: string; category: AssumptionCategory }[] {
  if (!Array.isArray(value) || value.length < MIN_REASONS || value.length > MAX_REASONS) invalid(`The Devil's Advocate did not return ${MIN_REASONS} to ${MAX_REASONS} reasons.`);
  const reasons = value.map((r) => item(r, "reason"));
  if (new Set(reasons.map((r) => r.text.toLowerCase())).size !== reasons.length) invalid("The Devil's Advocate repeated a reason.");
  guard(
    reasons.map((r) => r.text),
    [input.solution, ...input.steps, ...input.evidence.map((e) => e.quote)].join("\n"),
    "Devil's Advocate",
  );
  return reasons;
}
