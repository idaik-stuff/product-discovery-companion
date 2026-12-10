import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import { SpellingFixed } from "../spelling.tsx";
import {
  CATEGORIES,
  type Assumption,
  type AssumptionCategory,
  type AssumptionsBoard,
} from "../../shared/types.ts";
import { ApiError, api } from "../api.ts";
import { BlockCBar } from "../block-c.tsx";

const CATEGORY_LABEL: Record<AssumptionCategory, string> = {
  desirability: "Desirability",
  usability: "Usability",
  feasibility: "Feasibility",
  viability: "Viability",
  ethics: "Ethics",
};
const ORIGIN_LABEL: Record<Assumption["origin"], string> = {
  team: "Team",
  guide: "Guide",
  devil: "Devil's Advocate",
  strategy: "Strategy",
};

type AddBody = {
  text: string;
  category: AssumptionCategory;
  origin: "team" | "guide" | "devil";
  exercise: "walk" | "premortem" | "check";
  stepId?: string | null;
};

/**
 * CHG-011: assumption ideation for the chosen solutions: a story map walk, a pre-mortem, and a
 * converge view. Panels add nothing until the PM clicks Add.
 */
export function AssumptionsPage({ productId, initialSolutionId = null }: { productId: string; initialSolutionId?: string | null }) {
  const [solutionId, setSolutionId] = useState<string | null>(initialSolutionId);
  const [board, setBoard] = useState<AssumptionsBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [showPrompts, setShowPrompts] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showDevil, setShowDevil] = useState(false);

  useEffect(() => {
    api
      .assumptionsBoard(productId, solutionId)
      .then(setBoard, (e: Error) => setError(e.message));
  }, [productId, solutionId]);

  const act = useCallback(async (action: () => Promise<AssumptionsBoard>) => {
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

  if (!board) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  if (!board.current) {
    return (
      <section className="page">
        <h1>Assumptions</h1>
        <FrameworkLine screen="assumptions" />
        <p className="notice" role="status">
          Choose at least one solution first.{" "}
          <a href={`#/products/${productId}/ideate`}>Go to ideation →</a>
        </p>
      </section>
    );
  }

  const current = board.current;
  const add = async (body: AddBody) => {
    setBusy(true);
    try {
      const { board: next, addedId } = await api.addSolutionAssumption(
        productId,
        { solutionId: current.id, ...body },
      );
      setBoard(next);
      setJustAdded(addedId);
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const mine = board.assumptions;
  // An item the PM already added is no longer offered (it could be added twice otherwise).
  const taken = new Set(mine.map((a) => a.text.trim().toLowerCase()));
  const fresh = <T extends { text: string }>(items: T[]) =>
    items.filter((i) => !taken.has(i.text.trim().toLowerCase()));
  const revealGuide = async () => {
    setShowGuide(true);
    if (!board.suggestions)
      await act(() => api.suggestAssumptions(productId, current.id));
  };
  const revealDevil = async () => {
    setShowDevil(true);
    if (!board.devilReasons)
      await act(() => api.preMortem(productId, current.id));
  };
  const missing =
    board.coverage.find((c) => c.solutionId === current.id)?.missing ?? [];

  return (
    <section className="page assumptions">
      <BlockCBar productId={productId} current={"assumptions"} />
      <p>
        <a href={`#/products/${productId}/ideate`}>← Ideation</a>
      </p>
      <h1>Assumptions</h1>
      <FrameworkLine screen="assumptions" />
      <p>
        <a href={`#/products/${productId}/map`}>Map them →</a>
      </p>
      <div className="row" role="tablist" aria-label="Solutions">
        {board.solutions.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={s.id === current.id}
            className={s.id === current.id ? "primary" : ""}
            onClick={() => setSolutionId(s.id)}
          >
            {s.text}
          </button>
        ))}
      </div>
      <article className="pinned-card" aria-label="Solution">
        <h2>{current.text}</h2>
        <p>
          {current.howItSolves || (
            <span className="hint">“How it solves” is not written yet.</span>
          )}
        </p>
      </article>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {board.panelError && <p className="error">{board.panelError}</p>}

      {board.strategyOffers.length > 0 && (
        <div className="notice" aria-label="Unconfirmed strategy">
          <strong>Beliefs with no data yet, from the stakeholder meeting.</strong>{" "}
          Add the ones this solution depends on:
          <ul>
            {board.strategyOffers.map((o) => (
              <li key={o.nodeId}>
                {o.text} <span className="tag">{o.kind.replace("_", " ")}</span>{" "}
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      api.addStrategyAssumption(
                        productId,
                        current.id,
                        o.nodeId,
                      ),
                    )
                  }
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="row">
        <button
          type="button"
          onClick={() => setShowPrompts((v) => !v)}
          aria-expanded={showPrompts}
        >
          {showPrompts ? "Hide thinking prompts" : "Show thinking prompts"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => (showGuide ? setShowGuide(false) : void revealGuide())}
          aria-expanded={showGuide}
        >
          {showGuide ? "Hide Guide suggestions" : "Show Guide suggestions"}
        </button>
      </div>
      {showPrompts && (
        <ul className="prompts" aria-label="Thinking prompts">
          {board.thinkingPrompts.map((p) => (
            <li key={p.category}>
              <strong>{CATEGORY_LABEL[p.category]}:</strong> {p.question}
            </li>
          ))}
        </ul>
      )}

      <h2>Exercise 1 · Story map walk</h2>
      {current.steps.length === 0 && (
        <p className="hint">
          This solution has no story map yet.{" "}
          <a href={`#/solutions/${current.id}`}>Write it →</a>
        </p>
      )}
      <ol className="walk">
        {current.steps.map((step, i) => {
          const suggested = board.suggestions?.steps[i];
          return (
            <li key={step.id} aria-label={`Step: ${step.text}`}>
              <p className="step-text">{step.text}</p>
              <AssumptionList
                items={mine.filter((a) => a.storyStepId === step.id)}
                justAdded={justAdded}
              />
              <AddForm
                busy={busy}
                label={`Assumption for “${step.text}”`}
                placeholder="What must be true?"
                onAdd={(text, category) =>
                  add({
                    text,
                    category,
                    origin: "team",
                    exercise: "walk",
                    stepId: step.id,
                  })
                }
              />
              {showGuide && suggested && (
                <div
                  className="guide-box"
                  aria-label={`Guide for “${step.text}”`}
                >
                  {suggested.none ? (
                    <p className="hint">
                      Guide sees none here: {suggested.none}
                    </p>
                  ) : fresh(suggested.suggestions).length === 0 ? (
                    <p className="hint small">All added.</p>
                  ) : (
                    fresh(suggested.suggestions).map((s) => (
                      <p key={s.text}>
                        <span className="tag">
                          {CATEGORY_LABEL[s.category]}
                        </span>{" "}
                        {s.text}{" "}
                        <button
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() =>
                            void add({
                              ...s,
                              origin: "guide",
                              exercise: "walk",
                              stepId: step.id,
                            })
                          }
                        >
                          Add
                        </button>
                      </p>
                    ))
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <h3>Line checks</h3>
      <AssumptionList
        items={mine.filter((a) => a.exercise === "check")}
        justAdded={justAdded}
      />
      {showGuide && board.suggestions && (
        <div className="guide-box" aria-label="Guide line checks">
          {fresh(board.suggestions.checks).length === 0 && (
            <p className="hint small">All added.</p>
          )}
          {fresh(board.suggestions.checks).map((c) => (
            <p key={c.text}>
              <span className="tag">{CATEGORY_LABEL[c.category]}</span> {c.text}{" "}
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() =>
                  void add({ ...c, origin: "guide", exercise: "check" })
                }
              >
                Add
              </button>
            </p>
          ))}
        </div>
      )}
      <h3>From the stakeholder meeting</h3>
      <AssumptionList
        items={mine.filter((a) => a.exercise === "strategy")}
        justAdded={justAdded}
      />

      <hr />
      <h2>Exercise 2 · Pre-mortem</h2>
      <p className="hint">
        It is six months later and this solution failed. Why? Write the team's
        reasons first.
      </p>
      <AssumptionList
        items={mine.filter((a) => a.exercise === "premortem")}
        justAdded={justAdded}
      />
      <AddForm
        busy={busy}
        label="A reason it failed"
        placeholder="Why did it fail?"
        onAdd={(text, category) =>
          add({ text, category, origin: "team", exercise: "premortem" })
        }
      />
      <button
        type="button"
        disabled={busy || !board.devilAvailable}
        onClick={() => (showDevil ? setShowDevil(false) : void revealDevil())}
        aria-expanded={showDevil}
      >
        {showDevil ? "Hide the Devil's Advocate" : "Show the Devil's Advocate"}
      </button>
      {!board.devilAvailable && (
        <p className="hint small">
          Available once the team has written at least one reason.
        </p>
      )}
      {showDevil && board.devilReasons && (
        <div className="guide-box" aria-label="Devil's Advocate">
          {fresh(board.devilReasons).length === 0 && (
            <p className="hint small">All added.</p>
          )}
          {fresh(board.devilReasons).map((r) => (
            <p key={r.text}>
              <span className="tag">{CATEGORY_LABEL[r.category]}</span> {r.text}{" "}
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() =>
                  void add({ ...r, origin: "devil", exercise: "premortem" })
                }
              >
                Add
              </button>
            </p>
          ))}
        </div>
      )}

      <hr />
      <section aria-label="Converge">
        <h2>Converge</h2>
        <p aria-label="Coverage">
          {missing.length === 0
            ? "Every category is covered for this solution."
            : `Missing categories: ${missing.map((c) => CATEGORY_LABEL[c]).join(", ")}.`}
        </p>
        <ul className="converge">
          {mine.map((a) => (
            <ConvergeItem
              key={a.id}
              a={a}
              board={board}
              busy={busy}
              act={act}
            />
          ))}
        </ul>
      </section>
    </section>
  );
}

function AssumptionList({
  items,
  justAdded,
}: {
  items: Assumption[];
  justAdded: string | null;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="assumption-list">
      {items.map((a) => (
        <li
          key={a.id}
          className={a.id === justAdded ? "just-added" : undefined}
        >
          <span className="tag">{CATEGORY_LABEL[a.category]}</span> {a.text} <SpellingFixed k="assumption.text" id={a.id} />{" "}
          <span className="hint small">({ORIGIN_LABEL[a.origin]})</span>
          {a.id === justAdded && (
            <span className="tag tag-proposal">just added</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function AddForm({
  busy,
  label,
  placeholder,
  onAdd,
}: {
  busy: boolean;
  label: string;
  placeholder: string;
  onAdd(text: string, category: AssumptionCategory): Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState<AssumptionCategory>("desirability");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onAdd(text, category)) setText("");
  };
  return (
    <form className="row add-assumption" onSubmit={submit}>
      <input spellCheck
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={label}
        placeholder={placeholder}
      />
      <select
        value={category}
        onChange={(e) => setCategory(e.target.value as AssumptionCategory)}
        aria-label={`Category for: ${label}`}
      >
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </select>
      <button type="submit" disabled={busy || !text.trim()}>
        Add
      </button>
    </form>
  );
}

function ConvergeItem({
  a,
  board,
  busy,
  act,
}: {
  a: Assumption;
  board: AssumptionsBoard;
  busy: boolean;
  act(x: () => Promise<AssumptionsBoard>): Promise<boolean>;
}) {
  const current = board.current!;
  const others = board.solutions.filter((s) => s.id !== current.id);
  return (
    <li aria-label={a.text}>
      <span className="converge-text">
        <span className="tag">{CATEGORY_LABEL[a.category]}</span> {a.text} <SpellingFixed k="assumption.text" id={a.id} />{" "}
        <span className="tag">{ORIGIN_LABEL[a.origin]}</span>
        {a.solutionIds.length >= 2 && (
          <span className="tag tag-target">test once</span>
        )}
      </span>
      <span className="converge-actions">
        {others.map((s) => (
          <label key={s.id} className="small">
            <input
              type="checkbox"
              checked={a.solutionIds.includes(s.id)}
              disabled={busy}
              onChange={(e) =>
                void act(() =>
                  api.linkAssumption(a.id, s.id, e.target.checked, current.id),
                )
              }
            />{" "}
            also for “{s.text}”
          </label>
        ))}
        <select
          aria-label={`Merge “${a.text}” into`}
          value=""
          disabled={busy}
          onChange={(e) =>
            e.target.value &&
            void act(() =>
              api.mergeAssumption(a.id, e.target.value, current.id),
            )
          }
        >
          <option value="">merge into…</option>
          {board.assumptions
            .filter((x) => x.id !== a.id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.text}
              </option>
            ))}
        </select>
        <button
          type="button"
          className="link danger"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              try {
                return await api.deleteAssumption(a.id, current.id);
              } catch (e) {
                // CHG-013b: an assumption with tests asks first, naming how many.
                if (!(e instanceof ApiError && e.status === 409)) throw e;
                return window.confirm(e.message) ? api.deleteAssumption(a.id, current.id, true) : board;
              }
            })
          }
          aria-label={`Delete “${a.text}”`}
        >
          Delete
        </button>
      </span>
    </li>
  );
}
