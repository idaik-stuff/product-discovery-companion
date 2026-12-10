import type { Card, OptionMeta } from "../shared/types.ts";
import { BUSINESS_GOAL_STEP, PART_LABEL, isGuardrail } from "../shared/steps.ts";

/**
 * What a card says, as shown in the session tree and the merge review. CHG-018: a card made from a
 * fallback shows its group's question as asked, then the fallback ("Proposed") and the answer.
 */
export function CardQuestionLine({ card }: { card: Card }) {
  if (card.question) return <p className="asked">Asked: {card.question}</p>;
  return (
    <p className="asked">
      {card.kind === "proposal" ? "Said" : "Asked"}: {card.asked}
    </p>
  );
}

export function CardAnswerLines({ card }: { card: Card }) {
  if (card.question) {
    return (
      <>
        <p className="asked">Proposed: {card.asked}</p>
        {card.answer && <p className="verbatim">{card.answer}</p>}
      </>
    );
  }
  return card.answer ? <p className="verbatim">{card.answer}</p> : null;
}

/**
 * CHG-019: in Business goal, the guardrail and the money or timing question are limits, not goals;
 * their cards say so. A guardrail is recognised by its prefix, the limit by being the suggested question.
 */
export function LimitTag({ card }: { card: Card }) {
  // CHG-020: a Rationale card says which part it covers, or that it is the thesis.
  if (card.part) return <span className={`tag tag-part tag-part-${card.part}`}>{PART_LABEL[card.part]}</span>;
  if (card.step !== BUSINESS_GOAL_STEP) return null;
  if (isGuardrail(card.asked)) return <span className="tag tag-guardrail">guardrail</span>;
  if (card.kind === "question" && card.source === "suggestion") return <span className="tag tag-limit">limit</span>;
  return null;
}

/**
 * CHG-029: what a card of the skill's steps carries: a segment's two dimensions (CHG-033), a pain's
 * letter and stage, a Prioritize row's frequency and severity, or the top pain and the pains it covers.
 */
export function CardMetaLine({ meta }: { meta: OptionMeta | null | undefined }) {
  if (!meta) return null;
  if (meta.top) {
    return (
      <p className="meta-line">
        <span className="tag tag-top">top pain {meta.letter}</span>
        {meta.covers && meta.covers.length > 0 && <span className="hint small"> also improves {meta.covers.join(", ")}</span>}
      </p>
    );
  }
  return (
    <p className="meta-line">
      {meta.letter && <span className="tag tag-letter">{meta.letter}</span>}
      {meta.stage && <span className="tag tag-stage">{meta.stage}</span>}
      {meta.frequency && <span className="tag">Frequency: {meta.frequency}</span>}
      {meta.severity && <span className="tag">Severity: {meta.severity}</span>}
      {meta.cell && (
        <span className="hint small" aria-label="Segment">
          {meta.cell.primary.dimension}: {meta.cell.primary.segment} · {meta.cell.secondary.dimension}: {meta.cell.secondary.segment}
        </span>
      )}
    </p>
  );
}
