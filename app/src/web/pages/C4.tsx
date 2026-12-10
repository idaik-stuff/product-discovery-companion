import { useCallback, useEffect, useRef, useState } from "react";
import { CATEGORIES, CATEGORY_QUESTION, LEVELS, type AssumptionCategory, type C4Board, type C4Experiment, type EvidenceLevel, type Importance, type Level, type Met } from "../../shared/types.ts";
import { api } from "../api.ts";
import { BlockCBar, GoBackButton } from "../block-c.tsx";
import { FrameworkLine } from "../framework.tsx";

type View = "table" | "matrix" | "experiments";
const STRIPES = ["#0f6e56", "#993c1d", "#534ab7"];
const CATEGORY_LABEL: Record<AssumptionCategory, string> = { desirability: "Desirability", usability: "Usability", feasibility: "Feasibility", viability: "Viability", ethics: "Ethics" };
/** CHG-053: each row's question, short. */
const CATEGORY_SHORT: Record<AssumptionCategory, string> = { desirability: "Do they want it?", usability: "Can they use it?", feasibility: "Can we build it?", viability: "Does it pay?", ethics: "Is it safe and respectful?" };

/** CHG-053: a solution's column shows its first words; the full text on hover and on its page. */
function shortName(text: string): string {
  const words = text.split(/\s+/);
  return words.length <= 6 ? text : `${words.slice(0, 6).join(" ").replace(/[,.;:]$/, "")}…`;
}
const MET_LABEL: Record<Met, string> = { yes: "Yes", no: "No", unclear: "Unclear" };

const LEGEND: Record<View, [string, string][]> = {
  table: [
    ...CATEGORIES.map((c): [string, string] => [CATEGORY_LABEL[c], CATEGORY_QUESTION[c]]),
    ["Dashed", "The model's suggestion for that cell. It is not an assumption until you click \"+ add\"."],
    ["riskiest", "What the model thought riskiest when it proposed the solution in C3. Choose its kind and add it."],
    ["What could make it fail?", "Imagine the solution failed. Write one reason; then the model adds its own as suggestions."],
  ],
  matrix: [
    ["Importance", "How much the solution depends on it: if it were wrong, would the solution fail?"],
    ["Evidence", "How much the tree already backs it: little or some."],
    ["Test first", "Important, with little evidence: the only quadrant where you tick, 1 or 2 per solution."],
    ["Stripe", "The colour at a card's left edge says which solution it belongs to."],
    ["Model's pick", "The ones the model would test first; they come ticked. Tick others if they do not fit."],
  ],
  experiments: [
    ["What happened", "What the trio saw when the experiment ran, in a line. Optional."],
    ["Met?", "Whether it met its \"success if\": Yes, No or Unclear, set by the trio. The assumption's card shows it; it moves on the map only on the trio's click."],
    ["Impact · Effort", "How much the solution changes things for the user, and how hard it is to build (High, Medium, Low). Suggested by the model until the trio sets them. They break a tie."],
  ],
};

/**
 * CHG-043: C4, the assumptions and experiments for the three options, in three views: the table
 * (write only), the importance × evidence matrix (choose one or two per option), and the
 * experiments with their results, impact and effort; then one solution goes forward as the MVP.
 */
export function C4Page({ productId }: { productId: string }) {
  const [board, setBoard] = useState<C4Board | null>(null);
  const [view, setView] = useState<View>("table");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);

  const act = useCallback(async (action: () => Promise<C4Board>) => {
    setBusy(true);
    try {
      setBoard(await action());
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    api.c4(productId).then(setBoard, (e: Error) => setError(e.message));
  }, [productId]);

  // CHG-053: step 1 asks the Guide once for each solution that has no suggestions yet.
  const needsGuide = !!board && view === "table" && board.solutions.some((s) => !board.help[s.id]?.asked && !board.help[s.id]?.error);
  const guideAsked = useRef(false);
  useEffect(() => {
    if (!needsGuide || guideAsked.current) return;
    guideAsked.current = true;
    setPreparing(true);
    api
      .suggestC4(productId)
      .then(setBoard, (e: Error) => setError(e.message))
      .finally(() => setPreparing(false));
  }, [needsGuide, productId]);

  // The model's pick and the experiments' suggestions are made once, when the trio opens their view.
  const needs =
    !!board &&
    view !== "table" &&
    ((board.pickPending && !board.pickError) || board.experiments.some((e) => !e.test && !e.error));
  const asked = useRef(false);
  useEffect(() => {
    if (!needs || asked.current) return;
    asked.current = true;
    setPreparing(true);
    api
      .prepareC4(productId)
      .then(setBoard, (e: Error) => setError(e.message))
      .finally(() => {
        setPreparing(false);
        asked.current = false;
      });
  }, [needs, productId]);

  if (!board) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  // CHG-053: the three steps, said plainly.
  const views: [View, string][] = [
    ["table", "1 · What must be true"],
    ["matrix", "2 · Which are risky"],
    ["experiments", "3 · Test them"],
  ];
  const color = (solutionId: string) => STRIPES[board.solutions.findIndex((s) => s.id === solutionId) % STRIPES.length] ?? "#888";

  return (
    <section className="page c4">
      <BlockCBar productId={productId} current="assumptions" />
      <h1>C4 Assumptions and experiments</h1>
      <FrameworkLine screen="assumptions" />
      {board.target && (
        <p className="hint">
          Target: <strong>{board.target}</strong>
          {board.productGoal && <> · Product goal: {board.productGoal}</>}
        </p>
      )}
      {/* CHG-050: what goes forward, and going back to choose again. */}
      {board.mvpSolutionId && (
        <div className="go-back-line">
          Going forward: <strong>{board.solutions.find((s) => s.id === board.mvpSolutionId)?.text ?? ""}</strong>{" "}
          <GoBackButton productId={productId} phase="forward" onDone={() => window.location.reload()} />
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {board.solutions.length === 0 ? (
        <p className="notice">
          Tick the solutions in C3 first. <a href={`#/products/${productId}/ideate`}>Go to C3 Solutions →</a>
        </p>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="C4 views">
            {views.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "on" : ""} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="tab-panel" role="tabpanel" aria-label={views.find(([id]) => id === view)![1]}>
            {preparing && <p className="hint">The model is preparing…</p>}
            {view === "table" && (
              <TableView
                board={board}
                busy={busy || preparing}
                color={color}
                onAdd={(solutionId, category, text) => act(() => api.addC4Assumption(productId, solutionId, category, text))}
                onAddSuggestion={(solutionId, category) => void act(() => api.addC4Suggestion(productId, solutionId, category))}
                onPreMortem={(solutionId, text, category) => act(() => api.preMortemC4(productId, solutionId, text, category))}
                onRetry={(solutionId) => void act(() => api.suggestC4(productId, solutionId))}
              />
            )}
            {view === "matrix" && (
              <MatrixView
                board={board}
                busy={busy || preparing}
                color={color}
                onPlace={(id, importance, evidence) => void act(() => api.placeC4(productId, id, importance, evidence))}
                onTick={(id, ticked) => void act(() => api.tickC4(productId, id, ticked))}
                onPickAgain={() => void act(() => api.pickCriticalAgain(productId))}
              />
            )}
            {view === "experiments" && (
              <ExperimentsView
                board={board}
                busy={busy || preparing}
                color={color}
                act={act}
                productId={productId}
              />
            )}
            {/* CHG-053: each step leads to the next. */}
            {view !== "experiments" && (
              <nav className="step-nav">
                <span />
                <button type="button" className="primary" onClick={() => setView(view === "table" ? "matrix" : "experiments")}>
                  {view === "table" ? "Next: which are risky →" : "Next: test them →"}
                </button>
              </nav>
            )}
            <div className="legend" aria-label="What you see here">
              <strong>What you see here</strong>
              <table className="legend-table">
                <tbody>
                  {LEGEND[view].map(([term, meaning]) => (
                    <tr key={term}>
                      <th scope="row">{term}</th>
                      <td>{meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}


/**
 * CHG-053: step 1, the table. Columns are the solutions (short names), rows the five kinds of risk.
 * Each cell lists the trio's assumptions (green) and one dashed suggestion of the model's to add;
 * the Explorer's riskiest sits at the top of its column with its kind to choose; "What could make
 * it fail?" asks the trio's reason first, then shows the model's reasons as suggestions.
 */
function TableView({
  board,
  busy,
  color,
  onAdd,
  onAddSuggestion,
  onPreMortem,
  onRetry,
}: {
  board: C4Board;
  busy: boolean;
  color(id: string): string;
  onAdd(solutionId: string, category: AssumptionCategory, text: string): Promise<boolean>;
  onAddSuggestion(solutionId: string, category: AssumptionCategory): void;
  onPreMortem(solutionId: string, text: string, category: AssumptionCategory): Promise<boolean>;
  onRetry(solutionId: string): void;
}) {
  return (
    <>
      <p className="hint">For each solution, what must be true for it to work? Add the model's suggestions you agree with, or write your own.</p>
      <div className="board-scroll">
        <table className="factor-matrix c4-table" aria-label="Assumptions">
          <thead>
            <tr>
              <th />
              {board.solutions.map((s) => (
                <th key={s.id}>
                  <span className="stripe" style={{ borderLeftColor: color(s.id) }} title={s.text}>
                    {shortName(s.text)}
                  </span>
                  <PreMortem busy={busy} name={shortName(s.text)} onSave={(text, category) => onPreMortem(s.id, text, category)} />
                  {board.help[s.id]?.error && (
                    <p className="error small">
                      The model could not suggest: {board.help[s.id]!.error}{" "}
                      <button type="button" className="link" disabled={busy} onClick={() => onRetry(s.id)}>
                        Retry
                      </button>
                    </p>
                  )}
                  {s.riskiest && (
                    <div className="suggested-cell riskiest" aria-label={`Riskiest for ${shortName(s.text)}`}>
                      <span className="chip pick">riskiest</span> {s.riskiest} <SuggestionAdd onAdd={(category) => onAdd(s.id, category, s.riskiest!)} busy={busy} />
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {board.table.map((row) => (
              <tr key={row.category}>
                <th scope="row">
                  {CATEGORY_LABEL[row.category]}
                  <div className="hint small">{CATEGORY_SHORT[row.category]}</div>
                </th>
                {board.solutions.map((s) => {
                  const sug = board.suggestions[s.id]?.[row.category];
                  return (
                    <td key={s.id}>
                      {(row.cells[s.id] ?? []).length > 0 && (
                        <ul className="cell-list mine">
                          {row.cells[s.id]!.map((a) => (
                            <li key={a.id}>{a.text}</li>
                          ))}
                        </ul>
                      )}
                      {sug && (
                        <div className="suggested-cell" aria-label={`Suggestion: ${sug.text}`}>
                          {sug.text}{" "}
                          <button type="button" className="link small" disabled={busy} onClick={() => onAddSuggestion(s.id, row.category)}>
                            + add
                          </button>
                        </div>
                      )}
                      <AddInCell busy={busy} onAdd={(text) => onAdd(s.id, row.category, text)} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** CHG-053: "What could make it fail?": the trio's reason and its kind; then the model adds its own. */
function PreMortem({ busy, name, onSave }: { busy: boolean; name: string; onSave(text: string, category: AssumptionCategory): Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [category, setCategory] = useState<AssumptionCategory>("desirability");
  if (!open) {
    return (
      <button type="button" className="mini premortem" disabled={busy} onClick={() => setOpen(true)}>
        What could make it fail?
      </button>
    );
  }
  return (
    <form
      className="add-postit-form premortem-form"
      aria-label={`What could make ${name} fail`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (text.trim() && (await onSave(text.trim(), category))) {
          setText("");
          setOpen(false);
        }
      }}
    >
      <input aria-label="Why it failed" placeholder="Imagine it failed. Why?" value={text} onChange={(e) => setText(e.target.value)} />
      <select aria-label="Kind" value={category} onChange={(e) => setCategory(e.target.value as AssumptionCategory)}>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </select>
      <button type="submit" className="mini" disabled={busy || !text.trim()}>
        Add
      </button>
    </form>
  );
}

function SuggestionAdd({ busy, onAdd }: { busy: boolean; onAdd(category: AssumptionCategory): Promise<boolean> }) {
  const [category, setCategory] = useState<AssumptionCategory>("desirability");
  return (
    <span>
      <select aria-label="Kind" value={category} onChange={(e) => setCategory(e.target.value as AssumptionCategory)}>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </select>{" "}
      <button type="button" disabled={busy} onClick={() => void onAdd(category)}>
        Add
      </button>
    </span>
  );
}

function AddInCell({ busy, onAdd }: { busy: boolean; onAdd(text: string): Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open) {
    return (
      <button type="button" className="link small write-own" disabled={busy} onClick={() => setOpen(true)}>
        write your own
      </button>
    );
  }
  return (
    <form
      className="add-postit-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (text.trim() && (await onAdd(text.trim()))) {
          setText("");
          setOpen(false);
        }
      }}
    >
      <input aria-label="New assumption" placeholder="As a question: Will she…?" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="mini" disabled={busy || !text.trim()}>
        Add
      </button>
    </form>
  );
}

const QUADRANTS: { importance: Importance; evidence: EvidenceLevel; label: string }[] = [
  { importance: "high", evidence: "little", label: "Test first · important, little evidence" },
  { importance: "high", evidence: "some", label: "Important, some evidence" },
  { importance: "low", evidence: "little", label: "Less important, little evidence" },
  { importance: "low", evidence: "some", label: "Less important, some evidence" },
];

function MatrixView({ board, busy, color, onPlace, onTick, onPickAgain }: { board: C4Board; busy: boolean; color(id: string): string; onPlace(id: string, i: Importance | null, e: EvidenceLevel | null): void; onTick(id: string, t: boolean): void; onPickAgain(): void }) {
  const unplaced = board.map.filter((a) => !a.importance);
  const picked = new Set(Object.values(board.pick?.bySolution ?? {}).flat());
  const card = (a: C4Board["map"][number]) => (
    <div key={a.id} className="c4-card" style={{ borderLeftColor: color(a.solutionIds[0] ?? "") }} aria-label={`Assumption: ${a.text}`}>
      {a.importance === "high" && a.evidence === "little" && (
        <input type="checkbox" aria-label={`Test first: ${a.text}`} checked={a.testFirst} disabled={busy} onChange={(e) => onTick(a.id, e.target.checked)} />
      )}{" "}
      {a.text}
      <div className="hint small">{a.solutionIds.map((id) => board.solutions.find((s) => s.id === id)?.text).join(", ")}</div>
      <div className="postit-row">
        {picked.has(a.id) && <span className="chip pick">Model's pick</span>}
        {a.met && <span className={`chip ${a.met === "yes" ? "ok" : "warn"}`}>Tested: {a.met === "yes" ? "met" : a.met === "no" ? "not met" : "unclear"}</span>}
        <select
          aria-label={`Place “${a.text}”`}
          value={a.importance ? `${a.importance}|${a.evidence}` : ""}
          disabled={busy}
          onChange={(e) => {
            const [i, ev] = e.target.value ? e.target.value.split("|") : [null, null];
            onPlace(a.id, (i as Importance) ?? null, (ev as EvidenceLevel) ?? null);
          }}
        >
          <option value="">not placed</option>
          {QUADRANTS.map((q) => (
            <option key={q.label} value={`${q.importance}|${q.evidence}`}>
              {q.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
  return (
    <>
      <div className="c4-legend-top">
        {board.solutions.map((s) => {
          const n = board.map.filter((a) => a.testFirst && a.solutionIds.includes(s.id)).length;
          return (
            <span key={s.id} className="stripe" style={{ borderLeftColor: color(s.id) }}>
              {s.text} · {n} of 2
            </span>
          );
        })}
        <button type="button" disabled={busy} onClick={onPickAgain}>
          Pick again
        </button>
      </div>
      {unplaced.length > 0 && (
        <div className="unplaced" aria-label="Not placed yet">
          <strong>Not placed yet</strong> <span className="hint small">· the trio places each one</span>
          <div className="unplaced-list">{unplaced.map(card)}</div>
        </div>
      )}
      <div className="c4-matrix" role="table" aria-label="Importance × Evidence">
        {QUADRANTS.map((q) => (
          <div key={q.label} className={`c4-quadrant${q.importance === "high" && q.evidence === "little" ? " test-first" : ""}`} role="cell" aria-label={q.label}>
            <p className="lever-title">
              <strong>{q.label}</strong>
            </p>
            {board.map.filter((a) => a.importance === q.importance && a.evidence === q.evidence).map(card)}
          </div>
        ))}
      </div>
      {board.pick ? (
        <div className="board-box advice" aria-label="The model's pick">
          <strong>Why the model picks</strong>
          <ul>
            {board.solutions.map((s) =>
              board.pick!.why[s.id] ? (
                <li key={s.id}>
                  <span className="stripe" style={{ borderLeftColor: color(s.id) }}>
                    {s.text}
                  </span>
                  : {board.pick!.why[s.id]}
                </li>
              ) : null,
            )}
          </ul>
        </div>
      ) : board.pickError ? (
        <p className="error">
          No pick from the model: {board.pickError}{" "}
          <button type="button" disabled={busy} onClick={onPickAgain}>
            Retry
          </button>
        </p>
      ) : (
        <p className="hint">The model picks once assumptions are placed in "test first".</p>
      )}
    </>
  );
}

function ExperimentsView({ board, busy, color, act, productId }: { board: C4Board; busy: boolean; color(id: string): string; act(a: () => Promise<C4Board>): Promise<boolean>; productId: string }) {
  const [choice, setChoice] = useState(board.mvpSolutionId ?? "");
  const [reason, setReason] = useState("");
  const rowsOf = (solutionId: string) => board.experiments.filter((e) => e.solutionIds[0] === solutionId);
  return (
    <>
      <p className="hint">No code, 48–72 hours, on real behaviour. Write what happened; then choose the one solution that goes forward.</p>
      <div className="board-scroll">
        <table className="factor-matrix experiments-table" aria-label="Experiments">
          <thead>
            <tr>
              <th />
              <th>Solution</th>
              <th>Critical assumption</th>
              <th>Quick experiment (no code)</th>
              <th>Success if…</th>
              <th>What happened</th>
              <th>Met?</th>
              <th>Impact · Effort</th>
            </tr>
          </thead>
          <tbody>
            {board.solutions.flatMap((s) => {
              const rows = rowsOf(s.id);
              const span = Math.max(rows.length, 1);
              const head = (
                <>
                  <td rowSpan={span}>
                    <input type="radio" name="go-forward" aria-label={`Go forward with ${s.text}`} checked={choice === s.id} onChange={() => setChoice(s.id)} />
                  </td>
                  <td rowSpan={span}>
                    <span className="stripe" style={{ borderLeftColor: color(s.id) }}>
                      {s.text}
                    </span>
                  </td>
                </>
              );
              const tail = (
                <td rowSpan={span}>
                  <Rating label={`Impact of ${s.text}`} value={s.impact} busy={busy} onChange={(l) => void act(async () => (await api.rateSolution(s.id, "impact", l, s.impact?.why ?? ""), api.c4(productId)))} />
                  <Rating label={`Effort of ${s.text}`} value={s.effort} busy={busy} onChange={(l) => void act(async () => (await api.rateSolution(s.id, "effort", l, s.effort?.why ?? ""), api.c4(productId)))} />
                </td>
              );
              if (rows.length === 0) {
                return [
                  <tr key={s.id}>
                    {head}
                    <td colSpan={5} className="hint">
                      Tick a critical assumption for this option on the matrix.
                    </td>
                    {tail}
                  </tr>,
                ];
              }
              return rows.map((e, i) => (
                <tr key={e.assumptionId}>
                  {i === 0 && head}
                  <ExperimentCells e={e} busy={busy} act={act} productId={productId} />
                  {i === 0 && tail}
                </tr>
              ));
            })}
          </tbody>
        </table>
      </div>
      <div className="board-box">
        <label>
          <strong>Why this one</strong> <span className="hint small">(the MVP's reason)</span>
          <input aria-label="Why this one" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </div>
      <nav className="step-nav">
        <span className="hint">{board.mvpSolutionId ? `MVP: “${board.solutions.find((s) => s.id === board.mvpSolutionId)?.text ?? ""}”` : "Choose one solution."}</span>
        <button
          type="button"
          className="primary"
          disabled={busy || !choice || !reason.trim()}
          onClick={async () => {
            if (await act(() => api.goForward(productId, choice, reason))) window.location.hash = `#/products/${productId}/mvp`;
          }}
        >
          Go forward with this solution → MVP
        </button>
      </nav>
    </>
  );
}

function Rating({ label, value, busy, onChange }: { label: string; value: { level: Level; suggested: boolean } | null; busy: boolean; onChange(l: Level): void }) {
  return (
    <div className="rating-line">
      {label.split(" of ")[0]}{" "}
      <select aria-label={label} value={value?.level ?? ""} disabled={busy} onChange={(e) => e.target.value && onChange(e.target.value as Level)}>
        {!value && <option value="">?</option>}
        {LEVELS.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </select>
      {value?.suggested && <span className="tag tag-suggested">suggested</span>}
    </div>
  );
}

function ExperimentCells({ e, busy, act, productId }: { e: C4Experiment; busy: boolean; act(a: () => Promise<C4Board>): Promise<boolean>; productId: string }) {
  const t = e.test;
  const [plan, setPlan] = useState(t?.plan ?? "");
  const [criterion, setCriterion] = useState(t?.criterion.text ?? "");
  const [outcome, setOutcome] = useState(t?.outcome ?? "");
  useEffect(() => {
    setPlan(t?.plan ?? "");
    setCriterion(t?.criterion.text ?? "");
    setOutcome(t?.outcome ?? "");
  }, [t?.plan, t?.criterion.text, t?.outcome]);
  if (!t) {
    return (
      <>
        <td>{e.text}</td>
        <td colSpan={4} className="hint">
          {e.error ? <span className="error">{e.error}</span> : "The model is proposing an experiment…"}
        </td>
      </>
    );
  }
  const saveCard = () => {
    if (plan.trim() === t.plan && criterion.trim() === t.criterion.text) return;
    void act(() => api.setExperiment(productId, t.id, plan.trim(), { text: criterion.trim(), n: t.criterion.n, m: t.criterion.m }));
  };
  return (
    <>
      <td>{e.text}</td>
      <td>
        <textarea aria-label={`Experiment for “${e.text}”`} rows={3} value={plan} disabled={busy} onChange={(x) => setPlan(x.target.value)} onBlur={saveCard} />
        {t.suggested && <span className="tag tag-suggested">suggested · edit</span>}
      </td>
      <td>
        <textarea aria-label={`Success if, for “${e.text}”`} rows={2} value={criterion} disabled={busy} onChange={(x) => setCriterion(x.target.value)} onBlur={saveCard} />
        {t.originalCriterion && <div className="hint small">Agreed before: “{t.originalCriterion.text}”</div>}
      </td>
      <td>
        <textarea aria-label={`What happened, for “${e.text}”`} rows={2} value={outcome} disabled={busy} onChange={(x) => setOutcome(x.target.value)} onBlur={() => outcome.trim() !== (t.outcome ?? "") && void act(() => api.setOutcome(productId, t.id, outcome.trim() || null, t.met))} />
      </td>
      <td>
        <select aria-label={`Met, for “${e.text}”`} value={t.met ?? ""} disabled={busy} onChange={(x) => void act(() => api.setOutcome(productId, t.id, t.outcome, (x.target.value || null) as Met | null))}>
          <option value="">—</option>
          {(["yes", "no", "unclear"] as Met[]).map((m) => (
            <option key={m} value={m}>
              {MET_LABEL[m]}
            </option>
          ))}
        </select>
      </td>
    </>
  );
}
