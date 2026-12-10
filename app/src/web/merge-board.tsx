import { ProductBar } from "./block-c.tsx";
import { useState } from "react";
import { FACTORS, type Factor, type FactorLevel, type MergeBoardView, type MergedOpp, type SuggestedLevel, type TargetRow } from "../shared/board.ts";
import type { MergeReview } from "../shared/types.ts";

export interface MergeBoardProps {
  review: MergeReview & { board: MergeBoardView };
  busy: boolean;
  error: string | null;
  /** CHG-049: a merged session's merge, shown as it was finished; nothing can change. */
  readOnly?: boolean;
  onMoment(key: string): void;
  onTarget(key: string): void;
  onReason(reason: string): void;
  onFactor(key: string, factor: Factor, level: FactorLevel | null): void;
  onRetryPick(): void;
  /** Saves the reason if it changed, then finishes. */
  onFinish(reason: string): void;
}

type Tab = "lanes" | "merged" | "target";

const FACTOR_LABEL: Record<Factor, string> = { size: "Size", customer: "Customer", market: "Market", company: "Company" };
const SEVERITY_DEF = "How badly it blocks what they were doing, how poorly today's ways solve it, and what it costs them emotionally: High, Medium, Low.";

/** CHG-041: each tab's own fixed legend, with only what that tab shows. */
const LEGEND: Record<Tab, [string, string][]> = {
  lanes: [
    ["Said", "What each user said in that stage, in their words."],
    ["Opps", "The opportunities the trio ticked on that interview's board."],
    ["★ top", "The one the trio chose as top in that interview."],
    ["Left out", "Heard but not kept by the trio; “2×” when two interviews left it out."],
    ["New", "A stage only the interview being merged has."],
  ],
  merged: [
    ["Users", "How many of the segment's interviews told it: “2 of 3 users”."],
    ["Top for", "In how many interviews the trio chose it as the ★ top."],
    ["Frequency", "How often it happens: Daily, Most days, Weekly, Monthly, Rarely."],
    ["Severity", `${SEVERITY_DEF} Each interview gives its own; the post-it shows the one most users gave.`],
    ["Left out", "The trio heard it but did not keep it: “left out by 2 of 3”."],
    ["Moment", "The stage as a whole: its opportunities, the users with at least one there, and how many chose one of them as top. Tick one to compare its opportunities in the Target tab."],
    ["Worst severity", "The highest severity among the moment's opportunities (one High is enough for the moment to be High)."],
  ],
  target: [
    ["Top for", "In how many interviews the trio chose it as the ★ top."],
    ["Severity", `${SEVERITY_DEF} Shown per user, never combined.`],
    ["Size", "How many it touches: users, top for, how often."],
    ["Customer", "How much it matters to each user: their severity and what they said."],
    ["Market", "What they use today instead."],
    ["Company", "How it fits the product goal, the guardrails and why us."],
  ],
};

/**
 * CHG-040b, CHG-041: the merge board of a session with an interview board. Three tabs: "By
 * interview" (the segment's interviews, one lane each), "Merged board" (as it will be; one moment
 * ticked, the model's pick until the PM ticks another) and "Target" (the ticked moment's
 * opportunities on Torres' four factors; the one ticked is the target). Finish merge sets the
 * target and opens the search for solutions.
 */
export function MergeBoard({ review, busy, error, readOnly = false, onMoment, onTarget, onReason, onFactor, onRetryPick, onFinish }: MergeBoardProps) {
  const [tab, setTab] = useState<Tab>("lanes");
  const [confirming, setConfirming] = useState(false);
  const b = review.board;
  const t = b.target;
  const [reason, setReason] = useState(t?.choice?.reason ?? "");
  const shownFor = `${t?.stageKey}:${t?.choice?.key}:${t?.choice?.by}:${t?.choice?.reason}`;
  const [reasonFor, setReasonFor] = useState(shownFor);
  if (shownFor !== reasonFor) {
    // The target changed on the server (another tick, another moment, or a pick arrived): show its reason.
    setReasonFor(shownFor);
    setReason(t?.choice?.reason ?? "");
  }
  // Testing 2026-11-14: no horizontal scroll: the stage columns share the width (they wrap their text).
  const columns = { gridTemplateColumns: `76px repeat(${Math.max(b.stages.length, 1)}, minmax(0, 1fr))` };
  const chosen = t?.rows.find((r) => r.key === t.choice?.key) ?? null;
  const tabs: [Tab, string][] = [
    ["lanes", "By interview"],
    ["merged", "Merged board"],
    ["target", "Target"],
  ];
  return (
    <section className="page merge-board">
      <ProductBar productId={review.session.productId} current="sessions" />
      <p>
        <a href={`#/products/${review.session.productId}`}>← Sessions</a> · Merge · {review.session.userPerson ?? review.session.person} · “{review.session.trigger}”
        {review.group && (
          <>
            {" "}
            · <span className="tag tag-group">user type: {review.group}</span>
          </>
        )}
      </p>
      <h1>Merge into the segment's board</h1>
      <p className="hint">
        What the trio ticked on the interview board goes in as the merge fits it. {b.people.length > 1 ? `${b.people.length} interviews: ${b.people.join(", ")}.` : "The first interview of this segment."}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {readOnly && <MergedLine closedAt={review.session.closedAt} sessionId={review.session.id} />}
      <div className="tabs" role="tablist" aria-label="Merge views">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="tab-panel" role="tabpanel" aria-label={tabs.find(([id]) => id === tab)![1]}>
        <fieldset className="read-only-fieldset" disabled={readOnly}>
        {tab === "lanes" && (
          <div className="board-scroll">
            <div className="board-grid" style={columns} role="table" aria-label="By interview">
              <div className="board-label">Stage</div>
              {b.stages.map((st) => (
                <div key={st.key} className="postit stage" role="columnheader">
                  {st.text} {st.isNew && <span className="chip new-chip">new</span>}
                </div>
              ))}
              {b.lanes.map((lane) => (
                <LaneRows key={lane.sessionId} lane={lane} stages={b.stages} done={readOnly} />
              ))}
            </div>
          </div>
        )}
        {tab === "merged" && <MergedBoard b={b} busy={busy} columns={columns} onMoment={onMoment} onRetryPick={onRetryPick} />}
        {tab === "target" && <TargetTab b={b} busy={busy} reason={reason} onReasonChange={setReason} onReason={onReason} onTarget={onTarget} onFactor={onFactor} onRetryPick={onRetryPick} />}
        <Legend rows={LEGEND[tab]} note={tab === "target" ? "Size, Customer, Market and Company are Teresa Torres' four factors. The model suggests a level for each (“suggested”, with its why); change any. There is no score." : null} />
        </fieldset>
      </div>
      {!readOnly && (
      <nav className="step-nav">
        {/* Owner 2026-11-17: back to the session, to go back to a step there (CHG-050). */}
        <button type="button" disabled={busy} onClick={() => (window.location.hash = `#/sessions/${review.session.id}`)}>
          ← Back to the session
        </button>
        <span className="hint">{chosen ? (reason.trim() ? `Target: “${chosen.text}”` : `Target: “${chosen.text}”. Write why in the Target tab.`) : b.moment.choice ? "Tick the target in the Target tab." : "Tick a moment on the Merged board."}</span>
        {/* Testing 2026-11-14: Finish shows only once a target is ticked. */}
        {chosen && (
          <button type="button" className="primary" disabled={busy || !reason.trim()} onClick={() => setConfirming(true)}>
            Finish merge → find solutions
          </button>
        )}
      </nav>
      )}
      {confirming && chosen && (
        <FinishConfirm
          moment={b.stages.find((st) => st.key === b.moment.choice?.key)?.text ?? ""}
          target={chosen.text}
          reason={reason}
          busy={busy}
          onFinish={() => {
            setConfirming(false);
            onFinish(reason);
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  );
}

/** CHG-049: Finish merge says what gets fixed and where it leads, before it happens. */
function FinishConfirm({ moment, target, reason, busy, onFinish, onCancel }: { moment: string; target: string; reason: string; busy: boolean; onFinish(): void; onCancel(): void }) {
  return (
    <div className="modal-backdrop" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="modal notice" role="dialog" aria-modal="true" aria-label="Finish the merge">
        <p>
          <strong>Finish the merge?</strong> This merges the interview into the segment's board and sets the product's target. You then go on to C3 Solutions.
        </p>
        <ul>
          {moment && (
            <li>
              Moment: <strong>{moment}</strong>
            </li>
          )}
          <li>
            Target: <strong>{target}</strong>
          </li>
          <li>Why: {reason.trim()}</li>
        </ul>
        <p className="hint small">After this, the merge can be viewed but not changed here.</p>
        <div className="row">
          <button type="button" className="primary" autoFocus disabled={busy} onClick={onFinish}>
            Finish merge
          </button>
          <button type="button" className="link" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function Legend({ rows, note }: { rows: [string, string][]; note: string | null }) {
  return (
    <div className="legend" aria-label="What you see here">
      <strong>What you see here</strong>
      <table className="legend-table">
        <tbody>
          {rows.map(([term, meaning]) => (
            <tr key={term}>
              <th scope="row">{term}</th>
              <td>{meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className="hint small">{note}</p>}
    </div>
  );
}

function PickBox({ pick, text, state, busy, what, onRetry }: { pick: { why: string; wrongIf: string } | null; text: string | null; state: { pending: boolean; error: string | null }; busy: boolean; what: string; onRetry(): void }) {
  return (
    <div className="board-box advice" aria-label="The model's pick">
      {state.pending ? (
        <span className="hint">The model is picking {what}…</span>
      ) : pick ? (
        <>
          <strong>Why the model picks</strong> <span className="chip pick">Model's pick</span> <strong>{text}</strong> — {pick.why} <span className="hint">Could be wrong if: {pick.wrongIf}</span>
        </>
      ) : (
        <>
          <span className="hint">{state.error ? `No pick from the model: ${state.error}` : "No pick from the model."} Tick one yourself.</span>{" "}
          {state.error && (
            <button type="button" disabled={busy} onClick={onRetry}>
              Retry
            </button>
          )}
        </>
      )}
    </div>
  );
}

function scrollToPick(e: React.MouseEvent) {
  e.preventDefault();
  document.querySelector('[aria-label="The model\'s pick"]')?.scrollIntoView({ behavior: "smooth" });
}
function LaneRows({ lane, stages, done }: { lane: MergeBoardView["lanes"][number]; stages: MergeBoardView["stages"]; done: boolean }) {
  return (
    <>
      <div className="lane-sep" role="row">
        <strong>{lane.person}</strong> <span className="hint">· {lane.merging && !done ? "merging now" : "merged"}</span>
      </div>
      <div className="board-label">Said</div>
      {stages.map((st) => (
        <div key={st.key} className="board-cell" role="cell">
          {(lane.facts[st.key] ?? []).map((f, i) => (
            <div key={i} className="postit fact">
              “{f}”
            </div>
          ))}
        </div>
      ))}
      <div className="board-label">Opps</div>
      {stages.map((st) => (
        <div key={st.key} className="board-cell" role="cell">
          {(lane.opps[st.key] ?? []).map((o, i) => (
            <div key={i} className={`postit opp${o.top ? " top" : ""}`}>
              {o.text}
              {(o.frequency || o.severity) && (
                <p className="opp-levels muted">
                  {[o.frequency, o.severity].filter(Boolean).join(" · ")}
                </p>
              )}
              <div className="postit-marks">
                {o.top && <span className="chip top-chip">★ top</span>}
                {o.kind && <span className={`kind-chip k-${o.kind}`}>{o.kind}</span>}
              </div>
            </div>
          ))}
          {(lane.leftOut[st.key] ?? []).map((o, i) => (
            <div key={`out${i}`} className="postit opp out">
              {o.text}
              <div className="postit-marks">
                <span className="hint small">left out</span>
                {o.repeated > 1 && <span className="chip warn">{o.repeated}×</span>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}


function MergedBoard({ b, busy, columns, onMoment, onRetryPick }: { b: MergeBoardView; busy: boolean; columns: React.CSSProperties; onMoment(key: string): void; onRetryPick(): void }) {
  const who = (people: string[]) => (people.length === b.merged.of && b.merged.of > 2 ? `all ${b.merged.of}` : people.join(", "));
  const pickText = b.stages.find((s) => s.key === b.moment.pick?.key)?.text ?? null;
  return (
    <>
      <p className="merged-title">
        <strong>{b.group ?? "This segment"}</strong> · {b.merged.of === 1 ? "1 interview" : `${b.merged.of} interviews`}
      </p>
      {b.outcome && <p className="hint">Product goal: {b.outcome}</p>}
      <div className="board-scroll">
        <div className="board-grid merged" style={columns} role="table" aria-label="Merged board">
          <div className="board-label">Stage</div>
          {b.stages.map((st) => (
            <div key={st.key} className="postit stage" role="columnheader">
              {st.text} {st.isNew && <span className="chip new-chip">new</span>}
            </div>
          ))}
          <div className="board-label">They said</div>
          {b.stages.map((st) => (
            <div key={st.key} className="board-cell" role="cell">
              {b.merged.facts
                .filter((f) => f.stageKey === st.key)
                .map((f, i) => (
                  <div key={i} className="postit fact">
                    {f.text} <span className="who">— {who(f.people)}</span>
                  </div>
                ))}
            </div>
          ))}
          <div className="board-label">Opps</div>
          {b.stages.map((st) => (
            <div key={st.key} className="board-cell" role="cell">
              {b.merged.opps
                .filter((o) => o.stageKey === st.key)
                .map((o) => (
                  <MergedOppPostit key={o.key} o={o} of={b.merged.of} />
                ))}
              {b.merged.leftOut
                .filter((o) => o.stageKey === st.key)
                .map((o, i) => (
                  <div key={`out${i}`} className="postit opp out">
                    {o.text}
                    <p className="opp-levels muted">
                      left out by {o.count} of {b.merged.of}
                    </p>
                  </div>
                ))}
            </div>
          ))}
          <div className="board-label moment-label">Moment</div>
          {b.moments.map((m) => {
            const ticked = b.moment.choice?.key === m.stageKey;
            const isPick = b.moment.pick?.key === m.stageKey;
            return (
              <div key={m.stageKey} className={`moment-sum${ticked ? " ticked" : ""}`} role="cell" aria-label={`Moment: ${m.text}`}>
                <label>
                  <input type="checkbox" aria-label={`Work on “${m.text}”`} checked={ticked} disabled={busy || m.opps === 0} onChange={() => !ticked && onMoment(m.stageKey)} /> <strong>{m.text}</strong>
                </label>
                <div>{m.opps === 1 ? "1 opportunity" : `${m.opps} opportunities`}</div>
                <div>
                  Users with one here: <strong>{m.users} of {b.merged.of}</strong>
                </div>
                <div>
                  Top for: <strong>{m.topFor}</strong>
                </div>
                <div>
                  Worst severity: <strong>{m.worstSeverity ?? "?"}</strong>
                </div>
                {isPick && (
                  <div>
                    <span className="chip pick">Model's pick</span>{" "}
                    <a className="small" href="#model-pick" onClick={scrollToPick}>
                      Why?
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <p className="hint small">Tick the moment to work on: only one. The model's pick comes ticked; tick another if it does not fit. Its opportunities are compared in the Target tab.</p>
      <PickBox pick={b.moment.pick} text={pickText} state={b.moment.pickState} busy={busy} what="a moment" onRetry={onRetryPick} />
      <details className="merge-changes">
        <summary>
          <strong>What the merge changed</strong> · {b.changes.length} {b.changes.length === 1 ? "change" : "changes"}
        </summary>
        {b.changes.length === 0 ? (
          <p className="hint">Nothing joined: everything goes in as new.</p>
        ) : (
          <ul aria-label="What the merge changed">
            {b.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </details>
    </>
  );
}

function MergedOppPostit({ o, of }: { o: MergedOpp; of: number }) {
  return (
    <div className="postit opp" aria-label={`Merged opportunity: ${o.text}`}>
      {o.text}
      <p className="opp-levels muted">
        {o.users} of {of} users{o.topFor > 0 && ` · top for ${o.topFor}`}
        {o.frequency && ` · ${o.frequency}`}
        {o.severity && ` · ${o.severity}`}
      </p>
      <div className="postit-marks">{o.kind && <span className={`kind-chip k-${o.kind}`}>{o.kind}</span>}</div>
    </div>
  );
}

function TargetTab({ b, busy, reason, onReasonChange, onReason, onTarget, onFactor, onRetryPick }: { b: MergeBoardView; busy: boolean; reason: string; onReasonChange(r: string): void; onReason(r: string): void; onTarget(key: string): void; onFactor(key: string, factor: Factor, level: FactorLevel | null): void; onRetryPick(): void }) {
  const t = b.target;
  if (!t) return <p className="notice">Tick a moment on the Merged board first.</p>;
  const moment = b.stages.find((s) => s.key === t.stageKey)?.text ?? "";
  const chosen = t.rows.find((r) => r.key === t.choice?.key) ?? null;
  const pickText = t.rows.find((r) => r.key === t.pick?.key)?.text ?? null;
  return (
    <>
      <p className="hint">
        Inside <strong>{moment}</strong> (the moment ticked on the Merged board): its opportunities, compared only with each other. Tick one: it is the target. The model's pick comes ticked. “?” = no data in the tree.
      </p>
      <div className="board-scroll">
        <table className="factor-matrix" aria-label="Target">
          <thead>
            <tr>
              <th />
              <th>Opportunity</th>
              {FACTORS.map((f) => (
                <th key={f}>{FACTOR_LABEL[f]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <TargetRowView key={r.key} r={r} ticked={t.choice?.key === r.key} isPick={t.pick?.key === r.key} ratings={t.ratings[r.key] ?? {}} suggested={t.suggested?.[r.key] ?? {}} busy={busy} onTarget={onTarget} onFactor={onFactor} />
            ))}
          </tbody>
        </table>
      </div>
      <PickBox pick={t.pick} text={pickText} state={t.pickState} busy={busy} what="an opportunity" onRetry={onRetryPick} />
      {chosen && (
        <div className="board-box" aria-label="The target">
          <p>
            <strong>The target: {chosen.text}</strong>
          </p>
          <p className="hint">Evidence: what users said</p>
          {chosen.evidence.length === 0 ? (
            <p className="hint">Nothing said in this stage.</p>
          ) : (
            <ul className="evidence">
              {chosen.evidence.map((e, i) => (
                <li key={i}>
                  “{e.text}” <span className="hint">— {e.person}</span>
                </li>
              ))}
            </ul>
          )}
          <label>
            <span className="hint">Why the trio chose it {t.choice?.by === "model" ? "(the model's why; rewrite it if you need)" : ""}</span>
            <textarea aria-label="Why the trio chose it" rows={2} value={reason} disabled={busy} onChange={(e) => onReasonChange(e.target.value)} onBlur={() => reason !== (t.choice?.reason ?? "") && onReason(reason)} />
          </label>
        </div>
      )}
    </>
  );
}

function TargetRowView({ r, ticked, isPick, ratings, suggested, busy, onTarget, onFactor }: { r: TargetRow; ticked: boolean; isPick: boolean; ratings: Partial<Record<Factor, FactorLevel>>; suggested: Partial<Record<Factor, SuggestedLevel>>; busy: boolean; onTarget(key: string): void; onFactor(key: string, factor: Factor, level: FactorLevel | null): void }) {
  const hint: Record<Factor, React.ReactNode> = {
    size: r.size || "?",
    customer: (
      <>
        {r.customer.severities.length > 0 ? `Severity: ${r.customer.severities.map((s) => `${s.severity} — ${s.person}`).join(" · ")}` : "Severity: ?"}
        {r.customer.said && (
          <>
            <br />“{r.customer.said.text}” — {r.customer.said.person}
          </>
        )}
      </>
    ),
    market: `What they use today: ${r.market.length > 0 ? r.market.join("; ") : "?"}`,
    company: r.company.length > 0 ? r.company.join(" · ") : "?",
  };
  return (
    <tr className={ticked ? "ticked" : ""}>
      <td>
        <input type="checkbox" aria-label={`Target: “${r.text}”`} checked={ticked} disabled={busy} onChange={() => !ticked && onTarget(r.key)} />
      </td>
      <td>
        <div className="postit opp matrix-opp">{r.text}</div>
        {isPick && (
          <>
            <span className="chip pick">Model's pick</span>{" "}
            <a className="small" href="#model-pick" onClick={scrollToPick}>
              Why?
            </a>
          </>
        )}
      </td>
      {FACTORS.map((f) => (
        <td key={f}>
          <select aria-label={`${FACTOR_LABEL[f]} of “${r.text}”`} value={ratings[f] ?? ""} disabled={busy} onChange={(e) => onFactor(r.key, f, (e.target.value || null) as FactorLevel | null)}>
            <option value="">—</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          {/* CHG-051: the model's level until the trio changes it, with its why. */}
          {suggested[f] && <span className="tag tag-suggested">suggested</span>}
          <div className="factor-hint">{hint[f]}</div>
          {suggested[f] && <div className="factor-why hint small">{suggested[f]!.why}</div>}
        </td>
      ))}
    </tr>
  );
}

/** CHG-049: a merged session's merge, shown read-only. */
export function MergedLine({ closedAt, sessionId }: { closedAt: string | null; sessionId: string }) {
  return (
    <p className="notice" role="status">
      <strong>Merged{closedAt ? ` on ${new Date(closedAt).toLocaleDateString()}` : ""}.</strong> This is how the merge was finished; nothing here can be changed.{" "}
      {/* CHG-050: going back to a step undoes the merge, from the session's tree. */}
      <a href={`#/sessions/${sessionId}`}>To redo it, go back to a step in the session →</a>
    </p>
  );
}
