import { stepDef } from "./steps.ts";

/**
 * CHG-048: a card added on a step whose later steps already have answers (the PM came back):
 * the PM chooses first to regenerate them or keep them. What counts: this session's own cards of
 * later steps (never a card copied from an earlier round, a retired step's card or a note) and an
 * interview board that was started.
 */
export type LaterChoice = "regenerate" | "keep";

export interface LaterAnswers {
  /** Stored ids of the later steps that have cards this session can remove, in order. */
  steps: number[];
  /** How many such cards. */
  answers: number;
  /** The interview board has something in it (stages, facts or opportunities). */
  board: boolean;
}

type CardLike = { step: number; copiedFrom?: string | null };
type BoardLike = { stages: unknown[]; facts: unknown[]; opps: unknown[] } | null | undefined;

/** A card "Regenerate the later steps" may remove: this session's own, of a step still in use. */
export function regenerable(card: CardLike): boolean {
  const def = stepDef(card.step);
  return !card.copiedFrom && !def.retired && def.mode !== "note";
}

export function laterAnswers(cards: readonly CardLike[], step: number, board: BoardLike): LaterAnswers {
  const later = cards.filter((c) => c.step > step && regenerable(c));
  return {
    steps: [...new Set(later.map((c) => c.step))].sort((a, b) => a - b),
    answers: later.length,
    board: !!board && board.stages.length + board.facts.length + board.opps.length > 0,
  };
}

export function hasLaterAnswers(later: LaterAnswers): boolean {
  return later.answers > 0 || later.board;
}
