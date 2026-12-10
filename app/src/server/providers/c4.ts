import type { AssumptionCategory } from "../../shared/types.ts";
import { unsaidNumbers } from "./number-guard.ts";
import { ProviderError } from "./types.ts";

/** CHG-043: at most two critical assumptions per option; the model recommends at least one. */
export const MAX_CRITICAL = 2;

/** CHG-043: what the pick receives: the target and, per option, its test-first candidates. */
export interface CriticalPickInput {
  opportunity: string;
  solutions: { text: string; assumptions: { text: string; category: AssumptionCategory }[] }[];
}

/** One row per option, in order: 1-based positions in its candidates, and why. */
export interface CriticalPick {
  solutions: { assumptions: number[]; why: string }[];
}

function invalid(message: string): never {
  throw new ProviderError("invalid-output", message);
}

/**
 * CHG-043: one row per option; one or two of its own candidates (none only when it has none),
 * distinct, with a reason; no number never said.
 */
export function checkCriticalPick(value: unknown, input: CriticalPickInput): CriticalPick {
  const raw = (value ?? {}) as { solutions?: unknown };
  if (!Array.isArray(raw.solutions) || raw.solutions.length !== input.solutions.length) invalid("The pick must have one row per option.");
  const said = [input.opportunity, ...input.solutions.flatMap((s) => [s.text, ...s.assumptions.map((a) => a.text)])].join("\n");
  const solutions = (raw.solutions as unknown[]).map((r, i) => {
    const row = (r ?? {}) as { assumptions?: unknown; why?: unknown };
    const n = input.solutions[i]!.assumptions.length;
    const picked = Array.isArray(row.assumptions) ? [...new Set(row.assumptions as unknown[])] : [];
    const min = n > 0 ? 1 : 0;
    if (picked.length < min || picked.length > Math.min(MAX_CRITICAL, n)) invalid(`Option ${i + 1} needs ${min === 0 ? "no" : "one or two"} critical assumptions.`);
    if (!picked.every((p) => typeof p === "number" && Number.isInteger(p) && p >= 1 && p <= n)) invalid(`Option ${i + 1} names an assumption that is not among its candidates.`);
    const why = typeof row.why === "string" ? row.why.trim() : "";
    if (n > 0 && !why) invalid(`Option ${i + 1} has no reason.`);
    const unsaid = unsaidNumbers(why, said);
    if (unsaid.length > 0) invalid(`The reason states a number that was never said (${unsaid.join(", ")}).`);
    return { assumptions: picked as number[], why };
  });
  return { solutions };
}
