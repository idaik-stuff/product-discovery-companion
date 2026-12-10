import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import { SpellingFixed } from "../spelling.tsx";
import { LEVERS, type CriticFlag, type Idea, type IdeationBoard, type Lever } from "../../shared/types.ts";
import { api } from "../api.ts";
import { NoteBox, useProductNotes } from "../stakeholder-notes.tsx";
import { BlockCBar } from "../block-c.tsx";
import { PersonIcon } from "../person-icon.tsx";

/** CHG-052: the wall's columns in plain words (stored as information, decision, before). */
const LEVER_LABEL: Record<Lever, string> = {
  information: "Knowing what they have",
  decision: "In the moment",
  before: "Before it happens",
};
const AUTHORS = ["PM", "Design", "Development"];

/** CHG-042a, CHG-052: C3's fixed legend. */
const LEGEND: [string, string][] = [
  ["Ideas", "Possible solutions for the target, sorted by where they act on the problem: knowing what they have, in the moment, or before it happens. Choose three different ones, not three features of one idea."],
  ["Colours", "Green: written by the trio (PM, design, development). Purple: proposed by the model. Orange: said by a user in an interview."],
  ["quote", "What a user said that this idea responds to, with who said it."],
  ["⚠ flags", "The critic's warnings: not the target's moment, doesn't answer the target, a feature of another idea, the same as another. They never block."],
  ["Model's pick", "The three the model would compare: different approaches with the best chance to solve the target. They come ticked; tick others if they do not fit."],
  ["The three solutions", "The ticked ideas. Open one to see how it solves the target, how it differs from the others and its story map."],
];

/** CHG-042b: the critic's warning, worded in code. */
function flagText(f: CriticFlag, ideas: Idea[]): string {
  const other = f.of ? ideas.find((x) => x.id === f.of)?.text : undefined;
  if (f.kind === "not-the-moment") return "not the target's moment";
  if (f.kind === "doesnt-answer") return "doesn't answer the target";
  if (f.kind === "feature-of") return `a feature of “${other ?? "another idea"}”`;
  return `the same as “${other ?? "another idea"}”`;
}

function originClass(i: Idea): string {
  return i.origin === "explorer" ? "by-explorer" : i.origin === "team" ? "by-team" : "by-interview";
}

function originLabel(i: Idea): string {
  if (i.origin === "explorer") return "Explorer";
  if (i.origin === "team") return i.author ?? "The trio";
  return i.origin === "user" ? "Said in an interview" : "Said by the stakeholder";
}

/**
 * CHG-010, CHG-042a, CHG-052: C3 Solutions. The product goal and the target on top, the model's
 * How-might-we line, the lever wall (the trio's, the Explorer's and the interviews' ideas in
 * three columns), the model's three ticked, and the three options in a table; then Assumptions.
 */
export function IdeatePage({ productId }: { productId: string }) {
  const [board, setBoard] = useState<IdeationBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  // CHG-026: the solution the stakeholder had in mind, as context only: never an idea, never pre-selected, never sent to the Solution Explorer.
  const notes = useProductNotes(productId).filter((n) => n.text.trim() !== "");

  const act = useCallback(async (action: () => Promise<IdeationBoard>) => {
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
    api.ideation(productId).then(setBoard, (e: Error) => setError(e.message));
  }, [productId]);

  // CHG-042a: what C3 still needs is made once, in order (the line, the Explorer, the pick, the drafts).
  const needs =
    !!board?.target &&
    ((!board.hmw && !board.hmwError) ||
      (!board.explored && !board.explorerError) ||
      (!board.pick && !board.pickError && board.ideas.some((i) => i.origin === "team" || i.origin === "explorer")) ||
      board.options.some((o) => !o.howItSolves && !o.draftError) ||
      // CHG-042b: an idea the critic has not checked yet.
      (!board.criticError && board.ideas.some((i) => !i.critic)));
  const asked = useRef(false);
  useEffect(() => {
    if (!needs || asked.current) return;
    asked.current = true;
    setPreparing(true);
    api
      .prepareIdeation(productId)
      .then(setBoard, (e: Error) => setError(e.message))
      .finally(() => {
        setPreparing(false);
        asked.current = false;
      });
  }, [needs, productId]);

  if (!board) return error ? <p className="error">{error}</p> : <p>Loading…</p>;

  if (!board.target) {
    return (
      <section className="page">
        <p>
          <a href={`#/products/${productId}/tree`}>← Product tree</a>
        </p>
        <h1>Solution ideation</h1>
        <FrameworkLine screen="ideate" />
        <p className="notice" role="status">
          Choose a target opportunity first. <a href={`#/products/${productId}/prioritize`}>Go to prioritization →</a>
        </p>
      </section>
    );
  }

  const unplaced = board.ideas.filter((i) => !i.lever);
  const busyAll = busy || preparing;

  return (
    <section className="page ideate">
      <BlockCBar productId={productId} current="options" />
      <p>
        <a href={`#/products/${productId}/tree`}>← Product tree</a> · <a href={`#/products/${productId}/prioritize`}>Prioritization</a>
      </p>
      <h1>C3 Solutions</h1>
      <FrameworkLine screen="ideate" />

      <div className="goal-box" aria-label="Product goal">
        <span className="hint">Product goal</span> <strong>{board.goals.length > 0 ? board.goals.join(" · ") : "?"}</strong>
      </div>
      <article className="pinned-card" aria-label="Target opportunity">
        <p className="hint small">Target opportunity</p>
        <h2>{board.target.text}</h2>
        {board.target.counter && (
          <span className="tag counter">
            {board.target.counter.users} of {board.target.counter.of} users
          </span>
        )}
        {board.evidence.length > 0 && (
          <ul className="evidence">
            {board.evidence.map((q) => (
              <li key={q.text}>
                “{q.text}”{q.person && <span className="hint"> — {q.person}</span>}
              </li>
            ))}
          </ul>
        )}
        {board.guardrails.length > 0 && (
          <p className="hint" aria-label="Guardrails">
            Guardrails: {board.guardrails.join(" · ")}
          </p>
        )}
      </article>
      <HmwLine board={board} busy={busyAll} onSave={(text) => void act(() => api.setHmw(productId, text))} onRewrite={() => void act(() => api.rewriteHmw(productId))} />

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notes.length > 0 && (
        <section className="stakeholder-beliefs" aria-label="The stakeholder had in mind">
          <h3>The stakeholder had in mind</h3>
          <p className="hint small">Context, not an idea: if you want it compared with the others, write it on the board yourself.</p>
          {notes.map((n) => (
            <NoteBox key={n.roundSessionId} note={n} heading={`On “${n.userType}”: a belief, not evidence`} />
          ))}
        </section>
      )}

      <PickLine board={board} busy={busyAll} onRetry={() => void act(() => api.pickIdeasAgain(productId))} />
      <div className="wall-head">
        <h2>Ideas</h2>
        <span className="wall-actions">
          <button type="button" disabled={busyAll} onClick={() => void act(() => api.explore(productId))}>
            Ask the Explorer
          </button>{" "}
          <button type="button" disabled={busyAll || board.ideas.length === 0} onClick={() => void act(() => api.pickIdeasAgain(productId))}>
            Pick again
          </button>
        </span>
      </div>
      {preparing && <p className="hint">The Explorer and the model are working…</p>}
      {board.criticError && (
        <p className="error">
          Critic: {board.criticError}{" "}
          <button type="button" disabled={busyAll} onClick={() => void act(() => api.recritique(productId))}>
            Retry
          </button>
        </p>
      )}
      {board.explorerError && (
        <p className="error">
          Explorer: {board.explorerError}{" "}
          <button type="button" disabled={busyAll} onClick={() => void act(() => api.explore(productId))}>
            Retry
          </button>
        </p>
      )}
      {unplaced.length > 0 && (
        <div className="unplaced" aria-label="From the interviews · place them">
          <strong>From the interviews · place them</strong>
          <div className="unplaced-list">
            {unplaced.map((i) => (
              <IdeaPostit key={i.id} i={i} board={board} busy={busyAll} act={act} />
            ))}
          </div>
        </div>
      )}
      <div className="lever-wall" role="table" aria-label="Ideas">
        {LEVERS.map((lever) => (
          <div key={lever} className="lever-col" role="cell" aria-label={LEVER_LABEL[lever]}>
            <p className="lever-title">
              <strong>{LEVER_LABEL[lever]}</strong>
            </p>
            {board.ideas
              .filter((i) => i.lever === lever)
              .map((i) => (
                <IdeaPostit key={i.id} i={i} board={board} busy={busyAll} act={act} />
              ))}
            <AddIdea lever={lever} board={board} busy={busyAll} onAdd={(text, author, answers) => act(() => api.addIdea(productId, text, null, author, lever, answers))} />
          </div>
        ))}
      </div>

      <h2>The three solutions</h2>
      {board.typeWarning && (
        <p className="notice" role="status" aria-label="Type warning">
          {board.typeWarning}
        </p>
      )}
      {board.options.length === 0 ? (
        <p className="hint">Tick up to three ideas on the wall.</p>
      ) : (
        // Owner 2026-11-17: each solution has its own page (how it solves, how it differs, story map); here only the list.
        <ol className="solutions-list" aria-label="The three solutions">
          {board.options.map((o) => (
            <li key={o.ideaId}>
              <a href={`#/solutions/${o.solutionId}`}>{o.text}</a> <a className="small" href={`#/solutions/${o.solutionId}`}>Open →</a>
              {!o.howItSolves && (o.draftError ? <span className="error small"> {o.draftError}</span> : <span className="hint small"> · drafting…</span>)}
              {o.guardrailWarning && <p className="chip warn">⚠ {o.guardrailWarning}</p>}
            </li>
          ))}
        </ol>
      )}
      {board.independence && (
        <p className={`chip ${board.independence.ok ? "ok" : "warn"} independence`} role="status" aria-label="Independence">
          {board.independence.ok ? "✓ Each one can be built without the others" : `⚠ “${board.independence.pair[0]}” cannot be built without “${board.independence.pair[1]}”`}
        </p>
      )}
      <nav className="step-nav">
        <span className="hint">{board.options.length} of 3 solutions</span>
        <a className={`button primary${board.options.length === 0 ? " disabled" : ""}`} href={`#/products/${productId}/c4`} aria-disabled={board.options.length === 0}>
          Next: Assumptions →
        </a>
      </nav>

      <div className="legend" aria-label="What you see here">
        <strong>What you see here</strong>
        <table className="legend-table">
          <tbody>
            {LEGEND.map(([term, meaning]) => (
              <tr key={term}>
                <th scope="row">{term}</th>
                <td>{meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </section>
  );
}

/**
 * CHG-052: the model's pick, once, above the wall: how many are chosen, that its pick comes ticked,
 * and its reason on request (as step 10).
 */
function PickLine({ board, busy, onRetry }: { board: IdeationBoard; busy: boolean; onRetry(): void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pick-line" id="model-pick" aria-label="The model's pick">
      <strong>Chosen: {board.options.length} of 3</strong>{" "}
      {board.pick ? (
        <>
          <span className="hint">· the model's pick comes ticked ·</span>{" "}
          <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
            Why?
          </button>
          {open && (
            <p className="hint">
              {board.pick.why} Could be wrong if: {board.pick.wrongIf}
            </p>
          )}
        </>
      ) : board.pickError ? (
        <>
          <span className="hint">· no pick from the model: {board.pickError} Tick three yourself.</span>{" "}
          <button type="button" disabled={busy} onClick={onRetry}>
            Retry
          </button>
        </>
      ) : (
        <span className="hint">· the model picks three once there are ideas.</span>
      )}
    </div>
  );
}

function HmwLine({ board, busy, onSave, onRewrite }: { board: IdeationBoard; busy: boolean; onSave(text: string): void; onRewrite(): void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(board.hmw?.text ?? "");
  if (board.hmwError && !board.hmw) {
    return (
      <div className="board-box hmw" aria-label="How might we">
        <span className="hint">No How-might-we line: {board.hmwError}</span>{" "}
        <button type="button" disabled={busy} onClick={onRewrite}>
          Retry
        </button>
      </div>
    );
  }
  if (!board.hmw) return null;
  return (
    <div className="board-box hmw" aria-label="How might we">
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onSave(text.trim());
            setEditing(false);
          }}
        >
          <input aria-label="How might we line" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" disabled={busy}>
            Save
          </button>
        </form>
      ) : (
        <>
          {board.hmw.text}{" "}
          {board.hmw.by === "team" ? <PersonIcon /> : <span className="chip sug">written by the model</span>}{" "}
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => {
              setText(board.hmw!.text);
              setEditing(true);
            }}
          >
            edit
          </button>
        </>
      )}
    </div>
  );
}

function IdeaPostit({ i, board, busy, act }: { i: Idea; board: IdeationBoard; busy: boolean; act(a: () => Promise<IdeationBoard>): Promise<boolean> }) {
  const isPick = !!board.pick?.ideaIds.includes(i.id);
  const [quote, setQuote] = useState(false);
  return (
    <div className={`idea-postit ${originClass(i)}${i.chosen ? " chosen" : ""}`} aria-label={`Idea: ${i.text}`}>
      <label className="opp-text">
        <input type="checkbox" aria-label={`Tick “${i.text}”`} checked={i.chosen} disabled={busy} onChange={() => void act(() => api.updateIdea(i.id, { chosen: !i.chosen }))} /> <span>{i.text}</span>
        <SpellingFixed k="idea.text" id={i.id} />
      </label>
      {/* CHG-052: the colour says it came from the model; the trio's author and an interview still show. */}
      {i.origin !== "explorer" && <div className="hint small">{originLabel(i)}</div>}
      {quote && i.answer && (
        <div className="answers">
          “{i.answer.text}”{i.answer.person && ` — ${i.answer.person}`}
        </div>
      )}
      {i.critic?.flags.map((f, n) => (
        <span key={n} className="chip warn critic-flag">
          ⚠ {flagText(f, board.ideas)}
        </span>
      ))}
      {i.dropped && <span className="tag tag-conflict">dropped after a test</span>}
      <div className="postit-row">
        {isPick && (
          <span>
            <span className="chip pick">Model's pick</span>{" "}
            <a
              className="small"
              href="#model-pick"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById("model-pick")?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              Why?
            </a>
          </span>
        )}
        <select aria-label={`Column of “${i.text}”`} value={i.lever ?? ""} disabled={busy} onChange={(e) => void act(() => api.placeIdea(i.id, { lever: (e.target.value || null) as Lever | null }))}>
          {!i.lever && <option value="">place it…</option>}
          {LEVERS.map((l) => (
            <option key={l} value={l}>
              {LEVER_LABEL[l]}
            </option>
          ))}
        </select>
        {i.answer && (
          <button type="button" className="link small" aria-expanded={quote} onClick={() => setQuote(!quote)}>
            quote
          </button>
        )}
        {(i.origin === "team" || i.origin === "explorer") && (
          <button type="button" className="link danger" disabled={busy} onClick={() => void act(() => api.deleteIdea(i.id))} aria-label={`Delete ${i.text}`}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

function AddIdea({ lever, board, busy, onAdd }: { lever: Lever; board: IdeationBoard; busy: boolean; onAdd(text: string, author: string | undefined, answers: number | null): Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("");
  const [answers, setAnswers] = useState("");
  if (!open) {
    return (
      <button type="button" className="add-postit add-idea" disabled={busy} onClick={() => setOpen(true)}>
        + Add an idea
      </button>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await onAdd(text.trim(), author || undefined, answers ? Number(answers) : null)) {
      setText("");
      setAnswers("");
      setOpen(false);
    }
  };
  return (
    <form className="stack-form add-idea-form" onSubmit={submit} aria-label={`Add an idea to ${LEVER_LABEL[lever]}`}>
      <input spellCheck aria-label="New idea" value={text} onChange={(e) => setText(e.target.value)} placeholder="One sentence: what it is and how it works" />
      <select aria-label="Who wrote it" value={author} onChange={(e) => setAuthor(e.target.value)}>
        <option value="">Who?</option>
        {AUTHORS.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      {board.evidence.length > 0 && (
        <select aria-label="It answers" value={answers} onChange={(e) => setAnswers(e.target.value)}>
          <option value="">It answers… (optional)</option>
          {board.evidence.map((q, n) => (
            <option key={q.text} value={n + 1}>
              “{q.text}”{q.person ? ` — ${q.person}` : ""}
            </option>
          ))}
        </select>
      )}
      <div className="row">
        <button type="submit" disabled={busy || !text.trim()}>
          Add
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
