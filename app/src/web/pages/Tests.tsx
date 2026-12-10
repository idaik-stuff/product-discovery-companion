import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import { SpellingFixed } from "../spelling.tsx";
import { DECISION_LABEL, TEST_TYPE_HINT, TEST_TYPE_LABEL, VERDICT_LABEL, criterionMet, expectedDecision, expectedVerdict } from "../../shared/testing.ts";
import { LEARNING_DECISIONS, TEST_TYPES, VERDICTS, type AssumptionTest, type LearningDecision, type TestingItem, type TestingPage, type TestingState, type Verdict } from "../../shared/types.ts";
import { type TestCard, api } from "../api.ts";
import { BlockCBar } from "../block-c.tsx";

type Act = (action: () => Promise<TestingPage>) => Promise<boolean>;

const STATE_LABEL: Record<TestingState, string> = { none: "No test yet", planned: "Planned", running: "Running", learned: "Learned" };

/** CHG-013b: test and learning cards for the test-first assumptions, Compare, and the solution that goes forward. */
export function TestsPage({ productId, initialSolutionId = null }: { productId: string; initialSolutionId?: string | null }) {
  const [solutionId, setSolutionId] = useState<string | null>(initialSolutionId);
  const [page, setPage] = useState<TestingPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.testing(productId, solutionId).then(setPage, (e: Error) => setError(e.message));
  }, [productId, solutionId]);

  const act: Act = useCallback(async (action) => {
    setBusy(true);
    try {
      setPage(await action());
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  if (!page) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  if (page.solutions.length === 0) {
    return (
      <section className="page">
        <h1>Assumption tests</h1>
        <FrameworkLine screen="tests" />
        <p className="notice" role="status">
          Choose a solution and map its assumptions first. <a href={`#/products/${productId}/ideate`}>Go to ideation →</a>
        </p>
      </section>
    );
  }

  return (
    <section className="page tests-page">
      <BlockCBar productId={productId} current={"assumptions"} />
      <p>
        <a href={`#/products/${productId}/map`}>← Map</a>
      </p>
      <h1>Assumption tests</h1>
      <FrameworkLine screen="tests" />
      <p className="hint">Tests run outside the tool. Write the result that would prove you right before you start, then record what happened.</p>
      <div className="row" role="tablist" aria-label="Solutions">
        <button type="button" role="tab" aria-selected={solutionId === null} className={solutionId === null ? "primary" : ""} onClick={() => setSolutionId(null)}>
          All
        </button>
        {page.solutions.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === solutionId} className={s.id === solutionId ? "primary" : ""} onClick={() => setSolutionId(s.id)}>
            {s.text}
          </button>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {page.items.length === 0 ? (
        <p className="notice" role="status">
          No test-first assumption here yet. <a href={`#/products/${productId}/map`}>Mark two or three on the map →</a>
        </p>
      ) : (
        page.items.map((item) => <AssumptionTests key={item.assumption.id} item={item} solutionId={solutionId} busy={busy} act={act} />)
      )}

      <Compare page={page} busy={busy} act={act} />
    </section>
  );
}

function AssumptionTests({ item, solutionId, busy, act }: { item: TestingItem; solutionId: string | null; busy: boolean; act: Act }) {
  const [guide, setGuide] = useState(false);
  const [adding, setAdding] = useState(item.tests.length === 0);
  const a = item.assumption;
  const openGuide = () => {
    setGuide(true);
    if (!item.ideas && !item.ideasError) void act(() => api.suggestTests(a.id, solutionId));
  };
  return (
    <section className="test-assumption" aria-label={a.text}>
      <h2>
        {a.text} <span className="tag">{a.category}</span>
        {a.solutionIds.length >= 2 && <span className="tag tag-target">test once</span>}
        <span className={`tag state-${item.state}`}>
          {STATE_LABEL[item.state]}
          {item.verdict ? `: ${VERDICT_LABEL[item.verdict].toLowerCase()}` : ""}
        </span>
      </h2>
      {item.tests.map((t) => (
        <TestCardView key={t.id} test={t} item={item} solutionId={solutionId} busy={busy} act={act} />
      ))}

      <p>
        {!guide ? (
          <button type="button" className="link" onClick={openGuide}>
            Show the Guide's test ideas
          </button>
        ) : (
          <button type="button" className="link" onClick={() => setGuide(false)}>
            Hide the Guide
          </button>
        )}
      </p>
      {guide && (
        <aside className="guide-panel" aria-label="Guide test ideas">
          {item.ideasError && (
            <p className="error">
              {item.ideasError}{" "}
              <button type="button" className="link" disabled={busy} onClick={() => void act(() => api.suggestTests(a.id, solutionId))}>
                Retry
              </button>
            </p>
          )}
          {!item.ideas && !item.ideasError && <p className="hint">Thinking of tests…</p>}
          {item.ideas && (
            <ul className="ideas">
              {item.ideas.map((idea, i) => (
                <li key={i} aria-label={`Idea ${i + 1}`}>
                  <strong>{TEST_TYPE_LABEL[idea.type]}:</strong> {idea.plan} <span className="hint small">({idea.participants})</span>
                  <br />
                  <span className="criterion">
                    {idea.criterion.text} <span className="hint small">(at least {idea.criterion.n} of {idea.criterion.m})</span>
                  </span>{" "}
                  <button type="button" disabled={busy} onClick={() => void act(() => api.useTestIdea(a.id, i, solutionId))}>
                    Use
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}

      {adding ? (
        <TestForm
          label={`New test for “${a.text}”`}
          submitLabel="Save test"
          busy={busy}
          onSubmit={async (card) => {
            const ok = await act(() => api.addTest(a.id, card, solutionId));
            if (ok) setAdding(false);
            return ok;
          }}
          onCancel={item.tests.length > 0 ? () => setAdding(false) : undefined}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)}>
          Add a test
        </button>
      )}
    </section>
  );
}

function TestCardView({ test: t, item, solutionId, busy, act }: { test: AssumptionTest; item: TestingItem; solutionId: string | null; busy: boolean; act: Act }) {
  const [editing, setEditing] = useState<"none" | "fields" | "criterion">("none");
  return (
    <article className={`test-card test-${t.state}`} aria-label={`${TEST_TYPE_LABEL[t.type]} test`}>
      <div className="node-head">
        <strong>{TEST_TYPE_LABEL[t.type]}</strong>
        <span className="tag">{STATE_LABEL[t.state]}</span>
        {t.origin === "guide" && !t.edited && <span className="tag tag-proposal">suggested</span>}
        {t.originalCriterion && <span className="tag tag-conflict">criterion changed after start</span>}
      </div>
      {editing === "none" ? (
        <>
          <p>
            {t.plan} <SpellingFixed k="test.plan" id={t.id} />
          </p>
          <p className="hint small">With: {t.participants}</p>
          <p className="criterion" aria-label="Success criterion">
            {t.criterion.text} <span className="hint small">(at least {t.criterion.n} of {t.criterion.m})</span> <SpellingFixed k="test.criterion" id={t.id} />
          </p>
          {t.originalCriterion && (
            <p className="hint small">
              Agreed before the start: {t.originalCriterion.text} (at least {t.originalCriterion.n} of {t.originalCriterion.m})
            </p>
          )}
          <div className="row">
            {t.state !== "learned" && (
              <button type="button" className="link" onClick={() => setEditing("fields")}>
                Edit
              </button>
            )}
            {t.state === "running" && (
              <button type="button" className="link" onClick={() => setEditing("criterion")}>
                Change criterion
              </button>
            )}
            {t.state === "planned" && (
              <button type="button" className="primary" disabled={busy} onClick={() => void act(() => api.startTest(t.id, solutionId))}>
                Start test
              </button>
            )}
          </div>
        </>
      ) : (
        <TestForm
          label="Edit test"
          initial={t}
          lockCriterion={t.state !== "planned" && editing !== "criterion"}
          submitLabel={editing === "criterion" ? "Change criterion" : "Save"}
          busy={busy}
          onSubmit={async (card) => {
            const ok = await act(() => api.updateTest(t.id, card, editing === "criterion", solutionId));
            if (ok) setEditing("none");
            return ok;
          }}
          onCancel={() => setEditing("none")}
        />
      )}
      {t.state === "running" && editing === "none" && <LearningForm test={t} solutionId={solutionId} busy={busy} act={act} />}
      {t.state === "learned" && <Learned test={t} item={item} solutionId={solutionId} busy={busy} act={act} />}
    </article>
  );
}

function TestForm({
  label,
  initial,
  lockCriterion = false,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  label: string;
  initial?: AssumptionTest;
  lockCriterion?: boolean;
  submitLabel: string;
  busy: boolean;
  onSubmit(card: TestCard): Promise<boolean>;
  onCancel?: () => void;
}) {
  const [type, setType] = useState(initial?.type ?? "prototype");
  const [plan, setPlan] = useState(initial?.plan ?? "");
  const [participants, setParticipants] = useState(initial?.participants ?? "");
  const [text, setText] = useState(initial?.criterion.text ?? "");
  const [n, setN] = useState(initial ? String(initial.criterion.n) : "");
  const [m, setM] = useState(initial ? String(initial.criterion.m) : "");
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void onSubmit({ type, plan, participants, criterion: { text, n: num(n), m: num(m) } });
  };
  return (
    <form className="test-form" aria-label={label} onSubmit={submit}>
      <label>
        Type{" "}
        <select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
          {TEST_TYPES.map((x) => (
            <option key={x} value={x}>
              {TEST_TYPE_LABEL[x]}
            </option>
          ))}
        </select>
      </label>
      <p className="hint small">{TEST_TYPE_HINT[type]}</p>
      <label>
        What we will do
        <textarea spellCheck value={plan} onChange={(e) => setPlan(e.target.value)} rows={2} />
      </label>
      <label>
        With whom (who and how many)
        <input spellCheck value={participants} onChange={(e) => setParticipants(e.target.value)} />
      </label>
      <fieldset disabled={lockCriterion}>
        <legend>Success criterion{lockCriterion ? " (fixed since the test started)" : ""}</legend>
        <label>
          We are right if…
          <input spellCheck value={text} onChange={(e) => setText(e.target.value)} placeholder="At least … of … drivers …" />
        </label>
        <label className="inline">
          At least N <input type="number" min={1} value={n} onChange={(e) => setN(e.target.value)} aria-label="N" />
        </label>{" "}
        <label className="inline">
          of M <input type="number" min={1} value={m} onChange={(e) => setM(e.target.value)} aria-label="M" />
        </label>
      </fieldset>
      <div className="row">
        <button type="submit" className="primary" disabled={busy}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function LearningForm({ test: t, solutionId, busy, act }: { test: AssumptionTest; solutionId: string | null; busy: boolean; act: Act }) {
  const [n, setN] = useState("");
  const [m, setM] = useState("");
  const [learning, setLearning] = useState("");
  const [picked, setPicked] = useState<Verdict | null>(null);
  const [pickedDecision, setPickedDecision] = useState<LearningDecision | null>(null);
  const [questions, setQuestions] = useState(false);
  const [why, setWhy] = useState("");
  const numbers = n.trim() !== "" && m.trim() !== "" && Number(m) > 0 ? criterionMet(t.criterion, Number(n), Number(m)) : null;
  const expected = numbers ? expectedVerdict(numbers.met) : null;
  const verdict = picked ?? expected;
  // CHG-015a, AC-02: the decision the verdict points to is preselected; the PM chooses.
  const decision = pickedDecision ?? (verdict ? expectedDecision(verdict) : null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!verdict) return;
    void act(() => api.learnTest(t.id, { n: Number(n), m: Number(m), learning, verdict, decision, questionsReason: questions ? why : null }, solutionId));
  };
  return (
    <form className="learning-form" aria-label="What we learned" onSubmit={submit}>
      <h4>What happened</h4>
      <label className="inline">
        Result <input type="number" min={0} value={n} onChange={(e) => setN(e.target.value)} aria-label="Result N" />
      </label>{" "}
      <label className="inline">
        of <input type="number" min={1} value={m} onChange={(e) => setM(e.target.value)} aria-label="Result M" />
      </label>
      {numbers && (
        <p role="status" className={numbers.met ? "met" : "not-met"}>
          {numbers.fewerThanPlanned ? "Fewer than planned: " : ""}
          {numbers.met ? "criterion met" : "criterion not met"}
        </p>
      )}
      <label>
        What we learned
        <textarea spellCheck value={learning} onChange={(e) => setLearning(e.target.value)} rows={2} />
      </label>
      <fieldset>
        <legend>Verdict (yours)</legend>
        {VERDICTS.map((v) => (
          <label key={v}>
            <input type="radio" name={`verdict-${t.id}`} checked={verdict === v} onChange={() => setPicked(v)} /> {VERDICT_LABEL[v]}
          </label>
        ))}
      </fieldset>
      {expected && verdict && verdict !== expected && <p className="notice">Verdict differs from the criterion.</p>}
      <fieldset>
        <legend>What will you do?</legend>
        {LEARNING_DECISIONS.map((d) => (
          <label key={d}>
            <input type="radio" name={`decision-${t.id}`} checked={decision === d} onChange={() => setPickedDecision(d)} /> {DECISION_LABEL[d]}
          </label>
        ))}
      </fieldset>
      <label>
        <input type="checkbox" checked={questions} onChange={(e) => setQuestions(e.target.checked)} /> This result questions the opportunity itself
      </label>
      {questions && (
        <label>
          Why
          <input spellCheck value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Why it questions the opportunity" />
        </label>
      )}
      <button type="submit" className="primary" disabled={busy || !verdict}>
        Save what we learned
      </button>
    </form>
  );
}

function Learned({ test: t, item, solutionId, busy, act }: { test: AssumptionTest; item: TestingItem; solutionId: string | null; busy: boolean; act: Act }) {
  const [why, setWhy] = useState(t.questionsReason ?? "");
  const [asking, setAsking] = useState(false);
  const adjustTo = solutionId ?? item.assumption.solutionIds[0];
  const latest = t.id === item.tests.filter((x) => x.state === "learned").at(-1)?.id;
  return (
    <div className="learned" aria-label="Learned">
      <p>
        Result: {t.resultN} of {t.resultM} · {t.fewerThanPlanned ? "fewer than planned, " : ""}
        {t.criterionMet ? "criterion met" : "criterion not met"}
      </p>
      <p>
        {t.learning} <SpellingFixed k="test.learning" id={t.id} />
      </p>
      <label>
        Verdict{" "}
        <select value={t.verdict ?? ""} disabled={busy} onChange={(e) => void act(() => api.setVerdict(t.id, e.target.value as Verdict, solutionId))}>
          {VERDICTS.map((v) => (
            <option key={v} value={v}>
              {VERDICT_LABEL[v]}
            </option>
          ))}
        </select>
      </label>
      {t.verdictDiffers && <span className="tag tag-conflict">verdict differs from the criterion</span>}
      <p>
        <label>
          What we will do{" "}
          <select aria-label="Decision" value={t.decision ?? ""} disabled={busy} onChange={(e) => void act(() => api.setDecision(t.id, e.target.value as LearningDecision, solutionId))}>
            {!t.decision && <option value="">no decision yet</option>}
            {LEARNING_DECISIONS.map((d) => (
              <option key={d} value={d}>
                {DECISION_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
      </p>
      {t.decision === "adjust" && adjustTo && (
        <p>
          <a href={`#/solutions/${adjustTo}`}>Adjust the solution →</a> <span className="hint small">Then add a new test for this assumption.</span>
        </p>
      )}
      {latest && t.verdict === "supported" && t.decision === "continue" && item.evidence === "little" && (
        <p>
          <button type="button" disabled={busy} onClick={() => void act(() => api.moveToSomeEvidence(t.id, solutionId))}>
            Move to Some evidence
          </button>{" "}
          <span className="hint small">on the map; nothing moves until you click.</span>
        </p>
      )}
      {latest && t.verdict === "refuted" && t.decision !== "drop" && <p className="hint small">It stays on the map, marked tested and refuted.</p>}
      {t.questionsOpportunity ? (
        <p className="notice">
          Questions the opportunity: {t.questionsReason} <SpellingFixed k="test.questions" id={t.id} />{" "}
          <button type="button" className="link" disabled={busy} onClick={() => void act(() => api.setQuestions(t.id, null, solutionId))}>
            No longer
          </button>
        </p>
      ) : asking ? (
        <p>
          <input spellCheck value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Why it questions the opportunity" />{" "}
          <button type="button" disabled={busy} onClick={() => void act(() => api.setQuestions(t.id, why, solutionId))}>
            Save
          </button>
        </p>
      ) : (
        <button type="button" className="link" onClick={() => setAsking(true)}>
          This result questions the opportunity itself
        </button>
      )}
      <ToTree test={t} />
      {t.verdictHistory.length > 1 && (
        <ul className="hint small" aria-label="Verdict history">
          {t.verdictHistory.map((h) => (
            <li key={h.at}>
              {VERDICT_LABEL[h.verdict]} · {new Date(h.at).toLocaleString()}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Compare({ page, busy, act }: { page: TestingPage; busy: boolean; act: Act }) {
  const [choice, setChoice] = useState<string>(page.current ? (page.current.solutionId ?? "none") : "");
  const [reason, setReason] = useState("");
  const choose = async (e: FormEvent) => {
    e.preventDefault();
    if (await act(() => api.chooseSolution(page.productId, choice === "none" ? null : choice, reason))) setReason("");
  };
  return (
    <section className="compare" aria-label="Compare">
      <hr />
      <h2>Compare</h2>
      <div className="compare-grid">
        {page.compare.map((c) => (
          <div key={c.solutionId} className={c.dropped ? "compare-column dropped" : "compare-column"} aria-label={`Compare ${c.text}`}>
            <h3>
              {c.text} {c.dropped && <span className="tag tag-conflict">Dropped</span>}
            </h3>
            {c.dropped && (
              <button type="button" className="link" disabled={busy} onClick={() => void act(() => api.restoreSolution(page.productId, c.solutionId))}>
                Restore
              </button>
            )}
            <p className="compare-line">
              {c.assumptions.length > 0 && c.supported === c.assumptions.length ? "all supported" : [c.refuted ? `refuted: ${c.refuted}` : "", c.open ? `open: ${c.open}` : ""].filter(Boolean).join(" · ") || "no test-first assumptions"}
            </p>
            <ul>
              {c.assumptions.map((a) => (
                <li key={a.id}>
                  {a.text} <span className={`tag state-${a.state}`}>{a.verdict ? VERDICT_LABEL[a.verdict] : STATE_LABEL[a.state]}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {page.allDropped && (
        <p className="notice" role="status" aria-label="None survived">
          None of the solutions survived its tests. <a href={`#/products/${page.productId}/ideate`}>Back to ideation, same opportunity →</a>
        </p>
      )}
      {page.questioning.length > 0 && (
        <div className="notice" role="status" aria-label="Opportunity questioned">
          <p>Test results question the opportunity itself:</p>
          <ul>
            {page.questioning.map((q) => (
              <li key={q.testId}>
                “{q.assumption}”: {q.reason}
              </li>
            ))}
          </ul>
          <a href={`#/products/${page.productId}/prioritize`}>Back to prioritization →</a>
        </div>
      )}
      {page.warning && (
        <p className="notice" role="status">
          {page.warning}
        </p>
      )}
      {page.current && (
        <p aria-label="Going forward">
          Going forward: <strong>{page.current.solutionText ?? "none of them"}</strong> — {page.current.reason}
        </p>
      )}
      {page.current?.solutionId && (
        <p>
          <a className="button primary" href={`#/products/${page.productId}/mvp`}>
            Ready to build →
          </a>
        </p>
      )}
      <form onSubmit={choose} aria-label="Choose the solution that goes forward">
        <fieldset>
          <legend>Which solution goes forward?</legend>
          {page.compare.map((c) => (
            <label key={c.solutionId}>
              <input type="radio" name="going-forward" checked={choice === c.solutionId} disabled={c.dropped} onChange={() => setChoice(c.solutionId)} /> {c.text}
              {c.dropped && <span className="hint small"> (dropped)</span>}
            </label>
          ))}
          <label>
            <input type="radio" name="going-forward" checked={choice === "none"} onChange={() => setChoice("none")} /> None of them
          </label>
        </fieldset>
        <label>
          Why
          <textarea spellCheck value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
        </label>
        <button type="submit" className="primary" disabled={busy || !choice}>
          Choose
        </button>
      </form>
      {page.current && page.current.solutionId === null && (
        <p>
          <a href={`#/products/${page.productId}/ideate`}>Back to ideation →</a>
        </p>
      )}
      {page.decisions.length > 1 && (
        <ul className="decision-log" aria-label="Earlier choices">
          {page.decisions
            .filter((d) => d.supersededBy)
            .map((d) => (
              <li key={d.id} className="superseded">
                {d.solutionText ?? "None of them"} — {d.reason} <SpellingFixed k="decision.reason" id={d.id} /> ({new Date(d.createdAt).toLocaleDateString()})
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}

/**
 * CHG-015b: what one person said during the test, as a test session that goes through the merge
 * review like an interview. Nothing reaches the tree before the PM decides there.
 */
function ToTree({ test: t }: { test: AssumptionTest }) {
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState("");
  const [rows, setRows] = useState([{ statement: "", quote: "" }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <p>
        <button type="button" className="link" onClick={() => setOpen(true)}>
          Add what people said to the tree
        </button>
      </p>
    );
  }
  const set = (i: number, key: "statement" | "quote", value: string) => setRows(rows.map((r, n) => (n === i ? { ...r, [key]: value } : r)));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { sessionId } = await api.addTestToTree(t.id, person, rows);
      window.location.hash = `#/sessions/${sessionId}/merge`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="to-tree" aria-label="Add what people said to the tree" onSubmit={submit}>
      <p className="hint small">New pains or needs someone mentioned during the test. They go through the merge review, like an interview.</p>
      <label>
        Who said it
        <input spellCheck value={person} onChange={(e) => setPerson(e.target.value)} placeholder="e.g. Driver 3" />
      </label>
      {rows.map((r, i) => (
        <fieldset key={i}>
          <legend>Said {i + 1}</legend>
          <label>
            Their exact words
            <input spellCheck value={r.quote} onChange={(e) => set(i, "quote", e.target.value)} aria-label={`Their exact words ${i + 1}`} />
          </label>
          <label>
            What it means for them (the opportunity)
            <input spellCheck value={r.statement} onChange={(e) => set(i, "statement", e.target.value)} aria-label={`Opportunity ${i + 1}`} />
          </label>
        </fieldset>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="button" className="link" onClick={() => setRows([...rows, { statement: "", quote: "" }])}>
          Add another
        </button>
        <button type="submit" className="primary" disabled={busy}>
          Add and review the merge
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
