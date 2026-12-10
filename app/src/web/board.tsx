import { useState, type ReactNode } from "react";
import { type BoardOp, type BoardOpp, type BoardView, FREQUENCIES, SEVERITIES, TEAM_KINDS, finishBlocker, type OppKind } from "../shared/board.ts";
import { JOURNEY_STEP, PAINS_STEP } from "../shared/steps.ts";
import { FrameworkLine } from "./framework.tsx";
import { PersonIcon } from "./person-icon.tsx";

export interface InterviewBoardProps {
  board: BoardView;
  step: number;
  /** The user interviewed (whose words the facts are). */
  person: string;
  busy: boolean;
  drafting: boolean;
  onOp(op: BoardOp): void;
  onRetry(): void;
  onPrevious(): void;
  onNext(): void;
  onFinish(): void;
}

/**
 * CHG-040a: the trio's interview board, right after an interview: stages (blue), what the user
 * said in each (yellow) and, at step 10, the opportunities (red). Step 9 sets the stages and
 * facts; step 10 ticks the opportunities, their frequency and severity, and the ★ top.
 * CHG-047: step 10 opens with the model's ticks and ★ top pre-selected, said openly; one ★ is
 * active, every other ticked card shows a greyed ☆ that makes it the top.
 */
export function InterviewBoard(p: InterviewBoardProps) {
  const { board, step } = p;
  const atOpps = step === PAINS_STEP;
  const call = atOpps ? board.draft : board.journey;
  const anyTicked = board.opps.some((o) => o.ticked);
  const blocker = finishBlocker(board);
  const columns = { gridTemplateColumns: `76px repeat(${Math.max(board.stages.length, 1)}, minmax(150px, 1fr))${atOpps ? "" : " 110px"}` };
  return (
    <div className="board-step">
      <div className="step-header">
        <div className="board-bar">
          <span className="badge block-C">Block C · the trio</span>
          <span className="muted">
            Interview with <strong>{p.person}</strong>:
          </span>
          <span className={`board-chip${step === JOURNEY_STEP ? " now" : " done"}`}>{step === JOURNEY_STEP ? "9 Journey" : "✓ 9 Journey"}</span>
          <span className={`board-chip${atOpps ? " now" : ""}`}>10 Opportunities</span>
        </div>
        <h2>{atOpps ? "Step 10 · Opportunities" : "Step 9 · Journey"}</h2>
        <FrameworkLine step={step} />
      </div>
      {call.pending || p.drafting ? (
        <p className="muted" role="status">
          {atOpps ? "Proposing the opportunities…" : "Mapping the story into stages…"}
        </p>
      ) : call.error ? (
        <div className="error" role="alert">
          <p>{call.error}</p>
          <button type="button" onClick={p.onRetry} disabled={p.busy}>
            Retry
          </button>
        </div>
      ) : null}
      {atOpps && board.advice && <PickLine board={board} />}
      <div className="board-scroll">
        <div className="board-grid" style={columns} role="table" aria-label="Interview board">
          <div className="board-label" role="rowheader">
            Stage
          </div>
          {board.stages.map((st, i) => (
            <div key={st.id} className="postit stage" role="cell">
              <Editable
                text={st.name}
                label={`Stage ${i + 1}`}
                prefix={`${i + 1}. `}
                editable={!atOpps}
                busy={p.busy}
                onSave={(name) => p.onOp({ op: "renameStage", stageId: st.id, name })}
                marks={
                  <>
                    {!atOpps && (
                      <>
                        <button type="button" className="mini edit" aria-label={`Move ${st.name} left`} title="Move left" disabled={p.busy || i === 0} onClick={() => p.onOp({ op: "moveStage", stageId: st.id, by: -1 })}>
                          ‹
                        </button>
                        <button type="button" className="mini edit" aria-label={`Move ${st.name} right`} title="Move right" disabled={p.busy || i === board.stages.length - 1} onClick={() => p.onOp({ op: "moveStage", stageId: st.id, by: 1 })}>
                          ›
                        </button>
                        <button type="button" className="mini edit" aria-label={`Remove ${st.name}`} title="Remove stage" disabled={p.busy || board.stages.length === 1} onClick={() => p.onOp({ op: "removeStage", stageId: st.id })}>
                          ✕
                        </button>
                      </>
                    )}
                    {st.by === "team" && <PersonIcon />}
                  </>
                }
              />
            </div>
          ))}
          {!atOpps && <AddBox label="+ stage" placeholder="Stage name" busy={p.busy} onAdd={(name) => p.onOp({ op: "addStage", name })} />}

          <div className="board-label" role="rowheader">
            {p.person} said
          </div>
          {board.stages.map((st) => (
            <div key={st.id} className="board-cell" role="cell">
              {board.facts
                .filter((f) => f.stageId === st.id)
                .map((f) => (
                  <div key={f.id} className={`postit fact${f.inStory ? "" : " not-said"}`}>
                    <Editable
                      text={f.text}
                      label="What they said"
                      quote
                      editable={!atOpps}
                      busy={p.busy}
                      onSave={(text) => p.onOp({ op: "editFact", factId: f.id, text })}
                      marks={
                        <>
                          {!atOpps && (
                            <>
                              <select className="mini edit" aria-label="Move to stage" title="Move to stage" value={f.stageId} disabled={p.busy} onChange={(e) => p.onOp({ op: "moveFact", factId: f.id, stageId: e.target.value })}>
                                {board.stages.map((s, i) => (
                                  <option key={s.id} value={s.id}>
                                    {i + 1}
                                  </option>
                                ))}
                              </select>
                              <button type="button" className="mini edit" aria-label="Remove what they said" title="Remove" disabled={p.busy} onClick={() => p.onOp({ op: "removeFact", factId: f.id })}>
                                ✕
                              </button>
                            </>
                          )}
                          {f.by === "team" && <PersonIcon />}
                        </>
                      }
                    />
                    {!f.inStory && <span className="chip warn">⚠ Not in {p.person}'s words</span>}
                  </div>
                ))}
              {!atOpps && <AddBox label="+ fact" placeholder={`What ${p.person} said`} busy={p.busy} onAdd={(text) => p.onOp({ op: "addFact", stageId: st.id, text })} />}
            </div>
          ))}
          {!atOpps && <div />}

          {atOpps && (
            <>
              <div className="board-label" role="rowheader">
                Opps
              </div>
              {board.stages.map((st) => (
                <div key={st.id} className="board-cell" role="cell">
                  {board.opps
                    .filter((o) => o.stageId === st.id)
                    .map((o) => (
                      <OppPostit key={o.id} opp={o} board={board} out={anyTicked && !o.ticked} busy={p.busy} onOp={p.onOp} />
                    ))}
                  <AddBox label="+ opportunity" placeholder="An opportunity you heard" busy={p.busy} onAdd={(text) => p.onOp({ op: "addOpp", stageId: st.id, text })} />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      <nav className="step-nav">
        <button type="button" onClick={p.onPrevious} disabled={p.busy}>
          ← Previous step
        </button>
        {atOpps ? (
          <>
            {blocker && <span className="muted">{blocker}</span>}
            <button type="button" className="primary" onClick={p.onFinish} disabled={p.busy || !!blocker}>
              Finish this interview's board
            </button>
          </>
        ) : (
          <button type="button" className="primary" onClick={p.onNext} disabled={p.busy || board.stages.length === 0}>
            Go on to opportunities →
          </button>
        )}
      </nav>
    </div>
  );
}

function OppPostit({ opp, board, out, busy, onOp }: { opp: BoardOpp; board: BoardView; out: boolean; busy: boolean; onOp(op: BoardOp): void }) {
  const isTop = board.top?.oppId === opp.id;
  const classify = board.classify[opp.id];
  const solution = opp.kind === "solution";
  const canStar = opp.ticked && !solution && opp.kind !== null;
  return (
    <div className={`postit opp${out || solution ? " out" : ""}${isTop ? " top" : ""}`} aria-label={`Opportunity: ${opp.text}`}>
      <label className="opp-text">
        <input type="checkbox" aria-label={`Tick “${opp.text}”`} checked={opp.ticked} disabled={busy || solution} title={solution ? "A solution cannot be ticked" : undefined} onChange={(e) => onOp({ op: "tick", oppId: opp.id, ticked: e.target.checked })} />{" "}
        <Editable text={opp.text} label="Opportunity" editable busy={busy} onSave={(text) => onOp({ op: "editOpp", oppId: opp.id, text })} />
      </label>
      {solution && <p className="solution-alert">⚠ Sounds like a solution: {opp.kindWhy} What need is behind it? Reword it to tick it.</p>}
      {opp.ticked && !solution && (
        <div className="opp-levels">
          <select aria-label="How often" value={opp.frequency ?? ""} disabled={busy} title={opp.frequencyWhy ?? undefined} onChange={(e) => onOp({ op: "setFrequency", oppId: opp.id, value: e.target.value as (typeof FREQUENCIES)[number] })}>
            {!opp.frequency && <option value="">How often?</option>}
            {FREQUENCIES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          {opp.frequency && opp.frequencyBy === "team" && <PersonIcon label="Frequency set by the team" />}
          <select aria-label="How bad" value={opp.severity ?? ""} disabled={busy} title={opp.severityWhy ?? undefined} onChange={(e) => onOp({ op: "setSeverity", oppId: opp.id, value: e.target.value as (typeof SEVERITIES)[number] })}>
            {!opp.severity && <option value="">How bad?</option>}
            {SEVERITIES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {opp.severity && opp.severityBy === "team" && <PersonIcon label="Severity set by the team" />}
        </div>
      )}
      {!opp.ticked && !solution && opp.frequency && opp.severity && (
        <p className="opp-levels muted">
          {opp.frequency} · {opp.severity}
        </p>
      )}
      <Marks>
        {isTop && <span className="chip top-chip">★ top</span>}
        {canStar && !isTop && (
          <button type="button" className="mini edit star" aria-label={`Make “${opp.text}” the ★ top`} title="Make this the ★ top" disabled={busy} onClick={() => onOp({ op: "setTop", oppId: opp.id, covers: [] })}>
            ☆
          </button>
        )}
        {opp.by === "team" && <PersonIcon />}
        <KindChip opp={opp} classify={classify} busy={busy} onOp={onOp} />
        {opp.added && (
          <button type="button" className="mini" aria-label={`Remove “${opp.text}”`} disabled={busy} onClick={() => onOp({ op: "removeOpp", oppId: opp.id })}>
            ✕
          </button>
        )}
      </Marks>
    </div>
  );
}

/** The kind chip: the model's kind (need, pain or desire), which a click changes; a solution is fixed. */
function KindChip({ opp, classify, busy, onOp }: { opp: BoardOpp; classify: BoardView["classify"][string] | undefined; busy: boolean; onOp(op: BoardOp): void }) {
  if (classify?.pending || (opp.added && opp.kind === null && !classify?.error)) return <span className="kind-chip k-pending" aria-label="Classifying">…</span>;
  if (opp.kind === null) {
    return (
      <span className="kind-unknown">
        <span className="kind-chip k-pending" title={classify?.error ?? undefined}>
          ?
        </span>
        <button type="button" className="mini" disabled={busy} onClick={() => onOp({ op: "classify", oppId: opp.id })}>
          Retry
        </button>
        <KindSelect opp={opp} busy={busy} onOp={onOp} />
      </span>
    );
  }
  if (opp.kind === "solution") return <span className={`kind-chip k-${opp.kind}`}>{opp.kind}</span>;
  return <KindSelect opp={opp} busy={busy} onOp={onOp} />;
}

function KindSelect({ opp, busy, onOp }: { opp: BoardOpp; busy: boolean; onOp(op: BoardOp): void }) {
  return (
    <select
      className={`kind-chip kind-select k-${opp.kind ?? "pending"}`}
      aria-label="Kind"
      title={opp.kindBy === "model" ? "Classified by the model · change it if you need" : undefined}
      value={opp.kind ?? ""}
      disabled={busy}
      onChange={(e) => onOp({ op: "setKind", oppId: opp.id, kind: e.target.value as OppKind })}
    >
      {opp.kind === null && <option value="">kind?</option>}
      {TEAM_KINDS.map((k) => (
        <option key={k} value={k}>
          {k}
        </option>
      ))}
    </select>
  );
}

/**
 * CHG-047, owner 2026-11-17: the model's pick shows on the cards (its ticks, the ★); this line says
 * so once, with the reason for its ★ on request. Nothing repeats what the cards already show.
 */
function PickLine({ board }: { board: BoardView }) {
  const [open, setOpen] = useState(false);
  const advice = board.advice!;
  return (
    <div className="model-pick-line hint" role="note">
      The model's pick: ticked and ★ top. Change anything; only what is ticked when you finish counts.{" "}
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        Why the ★?
      </button>
      {open && (
        <p>
          {advice.why} <span className="muted">Could be wrong if: {advice.wrongIf}</span>
        </p>
      )}
    </div>
  );
}

/** Chips and small buttons at a post-it's bottom right. */
function Marks({ children }: { children: ReactNode }) {
  return <div className="postit-marks">{children}</div>;
}

/**
 * A post-it's text with its pencil. With `marks`, the pencil goes in the post-it's bottom row,
 * together with those marks and controls (stages and facts); otherwise it sits after the text.
 */
function Editable({ text, label, prefix = "", quote = false, editable, busy, onSave, marks }: { text: string; label: string; prefix?: string; quote?: boolean; editable: boolean; busy: boolean; onSave(text: string): void; marks?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text);
  const pencil = (
    <button
      type="button"
      className="mini edit"
      aria-label={`Edit ${label.toLowerCase()}`}
      title="Edit"
      disabled={busy}
      onClick={(e) => {
        e.preventDefault();
        setValue(text);
        setEditing(true);
      }}
    >
      ✎
    </button>
  );
  if (marks !== undefined) {
    return (
      <>
        {editing ? (
          <form
            className="postit-edit"
            onSubmit={(e) => {
              e.preventDefault();
              if (value.trim() && value.trim() !== text) onSave(value.trim());
              setEditing(false);
            }}
          >
            <input aria-label={label} value={value} autoFocus onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} />
            <button type="submit" className="mini" disabled={busy}>
              Save
            </button>
          </form>
        ) : (
          <span className="postit-text">
            {prefix}
            {quote ? `“${text}”` : text}
          </span>
        )}
        <Marks>
          {editable && !editing && pencil}
          {marks}
        </Marks>
      </>
    );
  }
  if (editing) {
    return (
      <form
        className="postit-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() && value.trim() !== text) onSave(value.trim());
          setEditing(false);
        }}
      >
        <input aria-label={label} value={value} autoFocus onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} />
        <button type="submit" className="mini" disabled={busy}>
          Save
        </button>
      </form>
    );
  }
  const shown = (
    <span className="postit-text">
      {prefix}
      {quote ? `“${text}”` : text}
    </span>
  );
  if (!editable) return shown;
  return (
    <span className="postit-editable">
      {shown} {pencil}
    </span>
  );
}

function AddBox({ label, placeholder, busy, onAdd }: { label: string; placeholder: string; busy: boolean; onAdd(text: string): void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  if (!open) {
    return (
      <button type="button" className="add-postit" disabled={busy} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <form
      className="add-postit-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        onAdd(value.trim());
        setValue("");
        setOpen(false);
      }}
    >
      <input aria-label={placeholder} placeholder={placeholder} value={value} autoFocus onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} />
      <button type="submit" className="mini" disabled={busy || !value.trim()}>
        Add
      </button>
    </form>
  );
}
