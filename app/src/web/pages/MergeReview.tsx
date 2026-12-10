import { useCallback, useEffect, useState } from "react";
import { CardAnswerLines, CardMetaLine, CardQuestionLine, LimitTag } from "../card-text.tsx";
import type { MergeItem, MergePlacement, MergeReview, NodeKind, TreeNode } from "../../shared/types.ts";
import { stepDef } from "../../shared/steps.ts";
import { api } from "../api.ts";
import { MergeBoard, MergedLine } from "../merge-board.tsx";

/** CHG-008a: labels for node kinds, in the PM's words. */
export const KIND_LABEL: Record<NodeKind, string> = {
  context: "context",
  mission: "mission",
  goal: "goal",
  rationale: "rationale",
  outcome: "product goal",
  user_type: "user type",
  suspected: "suspected pain",
  idea: "idea",
  moment: "moment",
  alternative: "alternative",
  opportunity: "opportunity",
};

function withArticle(word: string): string {
  return `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;
}

const DECISION_LABEL: Record<MergeItem["decision"], string> = { pending: "to decide", accepted: "accepted", moved: "moved", rejected: "rejected" };

/**
 * CHG-008a: the merge review. Each card with the Scribe's proposal and reason; the PM accepts,
 * moves or rejects it. Decisions are saved as they are made; Finish applies them all at once.
 */
export function MergeReviewPage({ sessionId }: { sessionId: string }) {
  const [review, setReview] = useState<MergeReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    // CHG-049: a merged session's merge is only shown (View merge); a pending one is started.
    api
      .getSession(sessionId)
      .then((v) => (v.session.mergeState === "merged" ? api.getMerge(sessionId) : api.startMerge(sessionId)))
      .then(setReview, (e: Error) => setError(e.message));
  }, [sessionId]);

  const act = useCallback(
    async (action: () => Promise<MergeReview>) => {
      setBusy(true);
      try {
        setReview(await action());
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  if (!review) return error ? <p className="error">{error}</p> : <p>Asking the Scribe where each card goes…</p>;

  // CHG-040b: a session with an interview board is merged on the merge board.
  const readOnly = review.session.mergeState === "merged";
  if (review.board) {
    const b = review.board;
    return (
      <MergeBoard
        readOnly={readOnly}
        review={{ ...review, board: b }}
        busy={busy}
        error={error}
        onMoment={(key) => void act(() => api.setMergeMoment(sessionId, key))}
        onTarget={(key) => void act(() => api.setMergeTarget(sessionId, key))}
        // Saved quietly (no busy state), so a click on Finish right after typing is not lost.
        onReason={(reason) => b.target?.choice && void api.setMergeTarget(sessionId, b.target.choice.key, reason).then(setReview, (e: Error) => setError(e.message))}
        onFactor={(key, factor, level) => void act(() => api.setMergeFactor(sessionId, key, factor, level))}
        onRetryPick={() => void act(() => api.retryMergePick(sessionId))}
        onFinish={async (reason) => {
          setBusy(true);
          try {
            const choice = b.target?.choice;
            if (choice && reason !== choice.reason) await api.setMergeTarget(sessionId, choice.key, reason);
            const done = await api.finishMergeBoard(sessionId);
            window.location.hash = `#/products/${done.productId}/ideate`;
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      />
    );
  }

  const current = review.items.find((i) => i.cardId === selected) ?? review.items.find((i) => i.decision === "pending") ?? null;
  const left = review.items.filter((i) => i.decision === "pending").length;

  const finish = async () => {
    setBusy(true);
    try {
      await api.finishMerge(sessionId);
      window.location.hash = `#/products/${review.session.productId}/tree`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="page merge-review">
      <p>
        <a href={`#/products/${review.session.productId}`}>← Sessions</a> · Merge review · {review.session.person} · “{review.session.trigger}”
        {/* CHG-025: the user type of the session's round. */}
        {review.group && (
          <>
            {" "}
            · <span className="tag tag-group">user type: {review.group}</span>
          </>
        )}
      </p>
      <h1>Merge into the product tree</h1>
      <p className="hint">Nothing changes in the product tree until you finish. {left === 0 ? "Every card is decided." : `${left} of ${review.items.length} cards left.`}</p>
      {review.scribeFailed && (
        <p className="notice" role="status">
          The Scribe could not propose a place, so every card is offered as new. Move a card if it belongs elsewhere.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {readOnly && <MergedLine closedAt={review.session.closedAt} sessionId={review.session.id} />}
      <fieldset className="read-only-fieldset" disabled={readOnly}>
      <div className="merge-layout">
        <ol className="merge-list" aria-label="Cards to merge">
          {review.items.map((i) => (
            <li key={i.cardId} className={`merge-row decision-${i.decision}${current?.cardId === i.cardId ? " is-current" : ""}`}>
              <button type="button" className="link" onClick={() => setSelected(i.cardId)}>
                {i.position}. {i.card.kind === "proposal" || !i.card.answer ? i.card.asked : i.card.answer}
              </button>
              <span className="tag">{DECISION_LABEL[i.decision]}</span>
            </li>
          ))}
        </ol>
        {current ? (
          <ItemPanel
            key={current.cardId}
            item={current}
            review={review}
            busy={busy}
            onDecide={(decision, moved) =>
              act(async () => {
                const next = await api.decideMerge(sessionId, current.cardId, decision, moved);
                setSelected(null);
                return next;
              })
            }
          />
        ) : (
          <div className="merge-panel">
            <p>Every card is decided.</p>
          </div>
        )}
      </div>
      </fieldset>
      {!readOnly && (
        <nav className="step-nav">
          {/* Owner 2026-11-17: back to the session, to go back to a step there (CHG-050). */}
          <button type="button" disabled={busy} onClick={() => (window.location.hash = `#/sessions/${review.session.id}`)}>
            ← Back to the session
          </button>
          <button type="button" className="primary" disabled={busy || left > 0} onClick={() => void finish()}>
            Finish merge
          </button>
        </nav>
      )}
    </section>
  );
}


function placementText(p: MergePlacement, review: MergeReview, nodes: Map<string, TreeNode>): string {
  if (p.proposal === "same") return `Same as: “${nodes.get(p.targetNodeId ?? "")?.text ?? "?"}”`;
  if (p.proposal === "conflict") return `Contradicts: “${nodes.get(p.targetNodeId ?? "")?.text ?? "?"}”`;
  if (p.proposal === "child") {
    if (p.parentNodeId) return `Under: “${nodes.get(p.parentNodeId)?.text ?? "?"}”`;
    const parent = review.items.find((i) => i.cardId === p.parentCardId);
    return `Under card ${parent?.position ?? "?"} of this session`;
  }
  return "New, at the top";
}

interface ItemPanelProps {
  item: MergeItem;
  review: MergeReview;
  busy: boolean;
  onDecide(decision: "accepted" | "moved" | "rejected", moved?: MergePlacement): void;
}

function ItemPanel({ item, review, busy, onDecide }: ItemPanelProps) {
  const nodes = new Map(review.tree.nodes.map((n) => [n.id, n]));
  const [moving, setMoving] = useState(false);
  const [choice, setChoice] = useState("new");
  const placement = item.decision === "moved" && item.moved ? item.moved : item;
  const card = item.card;

  const moveTo = (): MergePlacement => {
    const [kind, id] = choice.split(":");
    if (kind === "same") return { proposal: "same", targetNodeId: id!, parentNodeId: null, parentCardId: null };
    if (kind === "conflict") return { proposal: "conflict", targetNodeId: id!, parentNodeId: null, parentCardId: null };
    if (kind === "under") return { proposal: "child", targetNodeId: null, parentNodeId: id!, parentCardId: null };
    if (kind === "card") return { proposal: "child", targetNodeId: null, parentNodeId: null, parentCardId: id! };
    return { proposal: "new", targetNodeId: null, parentNodeId: null, parentCardId: null };
  };

  return (
    <div className="merge-panel" aria-label="Card to decide">
      <p className="hint small">
        Card {item.position} · {stepDef(card.step).name} · becomes {withArticle(KIND_LABEL[item.nodeKind])}
      </p>
      <article className="card">
        <CardQuestionLine card={card} />
        <CardAnswerLines card={card} />
        {card.quote && <p className="quote">From their words: “{card.quote}”</p>}
        <CardMetaLine meta={card.meta} />
        {/* CHG-029: the interview's top pain comes first; the pains it covers are proposed under it. */}
        {review.topPainCardId === card.id && <span className="tag tag-top">top pain</span>}
        <LimitTag card={card} />
      </article>
      <div className="proposal-box">
        <p>
          <strong>{item.decision === "moved" ? "You moved it" : "The Scribe proposes"}:</strong> {placementText(placement, review, nodes)}
        </p>
        {item.decision !== "moved" && item.reason && <p className="why">{item.reason}</p>}
      </div>
      {moving ? (
        <div className="row">
          <label>
            Move to
            <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Move to">
              <option value="new">New, at the top</option>
              {review.tree.nodes.map((n) => (
                <option key={`same:${n.id}`} value={`same:${n.id}`}>
                  Same as {KIND_LABEL[n.kind]}: {n.text}
                </option>
              ))}
              {review.tree.nodes.map((n) => (
                <option key={`conflict:${n.id}`} value={`conflict:${n.id}`}>
                  Contradicts {KIND_LABEL[n.kind]}: {n.text}
                </option>
              ))}
              {review.tree.nodes.map((n) => (
                <option key={`under:${n.id}`} value={`under:${n.id}`}>
                  Under {KIND_LABEL[n.kind]}: {n.text}
                </option>
              ))}
              {review.items
                .filter((i) => i.cardId !== item.cardId && i.decision !== "rejected")
                .map((i) => (
                  <option key={`card:${i.cardId}`} value={`card:${i.cardId}`}>
                    Under card {i.position} of this session
                  </option>
                ))}
            </select>
          </label>
          <button type="button" className="primary" disabled={busy} onClick={() => onDecide("moved", moveTo())}>
            Save move
          </button>
          <button type="button" onClick={() => setMoving(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="primary" disabled={busy} onClick={() => onDecide("accepted")}>
            Accept
          </button>
          <button type="button" disabled={busy} onClick={() => setMoving(true)}>
            Move…
          </button>
          <button type="button" disabled={busy} onClick={() => onDecide("rejected")}>
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
