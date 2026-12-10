import { INTENT_SECTIONS, type DraftIntentMdInput, type IntentMdProse, type DraftIntentInput, type DraftIntentResult, type IntentSectionKey } from "../../shared/intent.ts";
import { unsaidNumbers } from "./number-guard.ts";
import { ProviderError } from "./types.ts";

function invalid(message: string): never {
  throw new ProviderError("invalid-output", message);
}

/** Phrases the draft puts in quotation marks (straight or curly). */
export function quotedPhrases(text: string): string[] {
  return [...text.matchAll(/[“"]([^”"]+)[”"]/g)].map((m) => m[1]!.trim()).filter(Boolean);
}

/**
 * CHG-014: the nine sections, each once and not empty, in any order; every cited fact number
 * exists (a section with no facts of its own may cite none); every quoted phrase is words from
 * the facts; no number that is not in the facts.
 */
export function checkDraftIntent(value: unknown, input: DraftIntentInput): DraftIntentResult {
  if (!Array.isArray(value)) invalid("The Guide returned no sections.");
  const numbers = new Set(input.facts.map((f) => f.n));
  const said = [input.solution, ...input.facts.map((f) => f.line)].join("\n");
  const saidLower = said.toLowerCase();
  const seen = new Map<IntentSectionKey, { text: string; facts: number[] }>();
  for (const raw of value) {
    const s = (raw ?? {}) as { key?: unknown; text?: unknown; facts?: unknown };
    const key = s.key as IntentSectionKey;
    if (!INTENT_SECTIONS.includes(key)) invalid("The Guide returned a section that does not exist.");
    if (seen.has(key)) invalid(`The Guide returned the ${key} section twice.`);
    const text = typeof s.text === "string" ? s.text.trim() : "";
    if (!text) invalid(`The ${key} section is empty.`);
    const facts = Array.isArray(s.facts) ? s.facts : [];
    for (const n of facts) if (typeof n !== "number" || !numbers.has(n)) invalid(`The ${key} section cites a fact that does not exist.`);
    const own = input.facts.some((f) => f.section === key);
    if (own && facts.length === 0) invalid(`The ${key} section cites no fact.`);
    for (const q of quotedPhrases(text)) if (!saidLower.includes(q.toLowerCase())) invalid(`The ${key} section quotes words that are not in the facts.`);
    const unsaid = unsaidNumbers(text, said);
    if (unsaid.length > 0) invalid(`The ${key} section states a number that is not in the facts (${unsaid.join(", ")}).`);
    seen.set(key, { text, facts: [...new Set(facts as number[])] });
  }
  for (const key of INTENT_SECTIONS) if (!seen.has(key)) invalid(`The Guide skipped the ${key} section.`);
  return INTENT_SECTIONS.map((key) => ({ key, ...seen.get(key)! }));
}

/** CHG-014, Start from the facts: each section is its own facts as a plain list, in code. */
export function factsAsSections(input: DraftIntentInput): DraftIntentResult {
  return INTENT_SECTIONS.map((key) => {
    const own = input.facts.filter((f) => f.section === key);
    return { key, text: own.length ? own.map((f) => `- ${f.line}`).join("\n") : "None recorded.", facts: own.map((f) => f.n) };
  });
}

/**
 * CHG-046: the two paragraphs of intent.md: both present and short; no number and no quoted phrase
 * that is not in the input.
 */
export function checkIntentMdProse(value: unknown, input: DraftIntentMdInput): IntentMdProse {
  const raw = (value ?? {}) as { howWeGotHere?: unknown; hypothesis?: unknown };
  const how = typeof raw.howWeGotHere === "string" ? raw.howWeGotHere.trim() : "";
  const hypothesis = typeof raw.hypothesis === "string" ? raw.hypothesis.trim() : "";
  if (!how || !hypothesis) invalid("A paragraph of the intent is empty.");
  if (how.length > 1200 || hypothesis.length > 400) invalid("A paragraph of the intent is too long.");
  const said = [
    ...input.context.map((c) => c.text),
    input.opportunity,
    ...input.quotes,
    input.solution,
    ...input.steps,
    ...input.experiments.flatMap((e) => [e.assumption, e.plan, e.criterion, e.originalCriterion ?? "", e.outcome ?? ""]),
  ].join("\n");
  const lower = said.toLowerCase();
  for (const t of [how, hypothesis]) {
    const unsaid = unsaidNumbers(t, said);
    if (unsaid.length > 0) invalid(`The intent states a number that was never said (${unsaid.join(", ")}).`);
    // A quote may carry its own closing punctuation ("…a takeaway.") that the words said did not.
    const invented = quotedPhrases(t).filter((q) => !lower.includes(q.toLowerCase().replace(/[.,;:!?…]+$/, "")));
    if (invented.length > 0) invalid(`The intent quotes words that were never said (${invented.join(", ")}).`);
  }
  return { howWeGotHere: how, hypothesis };
}
