import { useCallback, useEffect, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import { SpellingFixed } from "../spelling.tsx";
import { CRITERIA, type Criterion, type DecisionLog, type PrioritizationLevel, type PriorityRow, type RatingValue } from "../../shared/types.ts";
import { api } from "../api.ts";
import { BlockCBar, GoBackButton } from "../block-c.tsx";
import { NoteBox, useProductNotes } from "../stakeholder-notes.tsx";

const CRITERION_LABEL: Record<Criterion, { name: string; question: string }> = {
  size: { name: "Size", question: "How many people does it affect, and how often?" },
  market: { name: "Market", question: "Is it expected by everyone, or a way to stand out?" },
  company: { name: "Company", question: "Does it fit the mission, the goal and the thesis?" },
  customer: { name: "Customer", question: "How important is it, and how unhappy are they today?" },
};
const TAG_LABEL: Record<string, string> = { pain: "pain", need: "need", desire: "desire", idea: "user idea" };

/**
 * CHG-009: compare sibling opportunities one level at a time, rate them (no score), and
 * choose one target with a reason. The log keeps every decision; nothing changes by itself.
 */
export function PrioritizePage({ productId, focusNodeId = null }: { productId: string; focusNodeId?: string | null }) {
  // CHG-030 AC-02: "Choose as target" on the wall opens the level of that pain, with it selected.
  // Until that level is known (undefined), nothing loads, so an earlier level never overwrites it.
  const [parentId, setParentId] = useState<string | null | undefined>(focusNodeId ? undefined : null);
  useEffect(() => {
    if (!focusNodeId) return;
    api.productTree(productId).then(
      (t) => setParentId(t.nodes.find((n) => n.id === focusNodeId)?.parentId ?? null),
      () => setParentId(null),
    );
  }, [productId, focusNodeId]);
  const [level, setLevel] = useState<PrioritizationLevel | null>(null);
  const [log, setLog] = useState<DecisionLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  // CHG-026: what the stakeholder believed, to compare by eye; nothing is matched or marked confirmed.
  const notes = useProductNotes(productId).filter((n) => n.text.trim() !== "");

  const load = useCallback(() => {
    if (parentId === undefined) return;
    api.prioritization(productId, parentId).then(setLevel, (e: Error) => setError(e.message));
    api.decisions(productId).then(setLog, (e: Error) => setError(e.message));
  }, [productId, parentId]);
  useEffect(load, [load]);

  if (!level) return error ? <p className="error">{error}</p> : <p>Loading…</p>;

  const rate = async (row: PriorityRow, criterion: Criterion, value: RatingValue | null) => {
    try {
      await api.rate(row.nodeId, criterion, value);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const choose = async (row: PriorityRow, reason: string): Promise<boolean> => {
    try {
      setLog(await api.choose(productId, row.nodeId, reason));
      load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  return (
    <section className="page prioritize">
      <BlockCBar productId={productId} current="target" />
      <p>
        <a href={`#/products/${productId}/tree`}>← Product tree</a>
      </p>
      <h1>Prioritize opportunities</h1>
      <FrameworkLine screen="prioritize" />
      {log?.target && (
        <div className="go-back-line">
          Target: “{log.target.nodeText}” · <a href={`#/products/${productId}/ideate`}>Ideate solutions →</a>{" "}
          <GoBackButton productId={productId} phase="target" onDone={() => window.location.reload()} />
        </div>
      )}
      {level.goals.length > 0 && <p className="hint">Product goal: {level.goals.join(" · ")}</p>}
      {level.notice && (
        <div className="notice" role="status" aria-label="Review the decision">
          <p>
            <strong>The evidence changed since this decision. Review it?</strong> “{level.notice.text}”: {level.notice.changes.join(" ")}
          </p>
          <button type="button" className="link" onClick={() => setParentId(level.notice!.parentId)}>
            Open its level
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <nav className="breadcrumb" aria-label="Path">
        <button type="button" className="link" onClick={() => setParentId(null)}>
          All moments
        </button>
        {level.path.map((p) => (
          <span key={p.nodeId}>
            {" › "}
            <button type="button" className="link" onClick={() => setParentId(p.nodeId)}>
              {p.text}
            </button>
          </span>
        ))}
      </nav>

      {level.moments.length > 0 && (
        <div className="tree-group">
          <h2>Moments</h2>
          <ul className="node-list" aria-label="Moments">
            {level.moments.map((m) => (
              <li key={m.nodeId}>
                <button type="button" className="link" onClick={() => setParentId(m.nodeId)}>
                  {m.text}
                </button>{" "}
                <span className="hint small">
                  {m.opportunities === 1 ? "1 opportunity" : `${m.opportunities} opportunities`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {notes.length > 0 && (
        <details className="stakeholder-beliefs" aria-label="What the stakeholder believed">
          <summary>What the stakeholder believed ({notes.length === 1 ? "1 user type" : `${notes.length} user types`})</summary>
          <p className="hint small">Compare it with what users told you. It is not evidence and is not rated.</p>
          {notes.map((n) => (
            <NoteBox key={n.roundSessionId} note={n} heading={`On “${n.userType}”: a belief, not evidence`} />
          ))}
        </details>
      )}

      <h2>{level.path.length === 0 ? "Opportunities with no moment" : `Opportunities under “${level.path.at(-1)!.text}”`}</h2>
      {level.rows.length === 0 ? (
        <p className="hint">No opportunities at this level.</p>
      ) : (
        <div className="matrix-wrap">
          <table className="matrix" aria-label="Opportunities to compare">
            <thead>
              <tr>
                <th>Opportunity</th>
                {CRITERIA.map((c) => (
                  <th key={c} title={CRITERION_LABEL[c].question}>
                    {CRITERION_LABEL[c].name}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {level.rows.map((row) => (
                <MatrixRow key={`${row.nodeId}-${row.nodeId === focusNodeId}`} row={row} selected={row.nodeId === focusNodeId} onRate={rate} onChoose={choose} onDrill={() => setParentId(row.nodeId)} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {level.interviewNext.length > 0 && (
        <div className="tree-group" aria-label="Who to interview next">
          <h2>Who to interview next</h2>
          <ul>
            {level.interviewNext.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="tree-group" aria-label="Decision log">
        <h2>Decision log</h2>
        {!log || log.log.length === 0 ? (
          <p className="hint">No decision yet.</p>
        ) : (
          <ul className="decision-log">
            {log.log.map((d) => (
              <li key={d.id} className={d.supersededBy ? "superseded" : "current"}>
                <strong>{new Date(d.createdAt).toLocaleString()}</strong> · target: “{d.nodeText}” — {d.reason} <SpellingFixed k="decision.reason" id={d.id} />{" "}
                <span className="hint small">
                  ({d.snapshot.users} of {d.snapshot.of} users{d.snapshot.openConflicts > 0 ? `, ${d.snapshot.openConflicts} open contradiction` : ""} when chosen)
                </span>
                {d.supersededBy && <span className="tag">superseded</span>}
                {d.supersededAt && <span className="hint small"> {d.supersededAt.slice(0, 10)}{d.supersededBy === "go-back" ? ", went back to C2" : ""}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

interface MatrixRowProps {
  row: PriorityRow;
  /** CHG-030: opened from the wall: the row is selected and its Choose form open. */
  selected?: boolean;
  onRate(row: PriorityRow, criterion: Criterion, value: RatingValue | null): void;
  onChoose(row: PriorityRow, reason: string): Promise<boolean>;
  onDrill(): void;
}

function MatrixRow({ row, selected = false, onRate, onChoose, onDrill }: MatrixRowProps) {
  const [choosing, setChoosing] = useState(selected && !row.isTarget);
  const [reason, setReason] = useState("");
  return (
    <tr className={[row.isTarget ? "is-target" : "", selected ? "selected" : ""].join(" ").trim() || undefined} aria-label={row.text} aria-selected={selected || undefined}>
      <td>
        <div className="node-text">{row.text}</div>
        <div className="row">
          {row.tag && <span className={`tag tag-type tag-${row.tag}`}>{TAG_LABEL[row.tag]}</span>}
          {row.counter && (
            <span className="tag counter">
              {row.counter.users} of {row.counter.of} users
            </span>
          )}
          {row.thin && <span className="tag">thin evidence</span>}
          {row.isTarget && <span className="tag tag-target">target</span>}
        </div>
        {row.hasChildren && (
          <button type="button" className="link" onClick={onDrill}>
            Compare its children →
          </button>
        )}
      </td>
      {CRITERIA.map((c) => (
        <td key={c} className="cell">
          {row.hints[c].length === 0 ? (
            <p className="hint-text unknown" title="No evidence in the tree for this yet">
              ?
            </p>
          ) : (
            <ul className="hint-text">
              {row.hints[c].map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
          <select aria-label={`${CRITERION_LABEL[c].name} for ${row.text}`} value={row.ratings[c] ?? ""} onChange={(e) => onRate(row, c, (e.target.value || null) as RatingValue | null)}>
            <option value="">–</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </td>
      ))}
      <td>
        {choosing ? (
          <div className="stack-form">
            <label>
              Why this one? (one sentence)
              <input spellCheck value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={!reason.trim()}
                onClick={async () => {
                  if (await onChoose(row, reason)) setChoosing(false);
                }}
              >
                Save choice
              </button>
              <button type="button" onClick={() => setChoosing(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <button type="button" disabled={!row.choosable} onClick={() => setChoosing(true)}>
              Choose
            </button>
            {!row.choosable && <p className="hint small">{row.notChoosableReason}</p>}
          </>
        )}
      </td>
    </tr>
  );
}
