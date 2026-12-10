import { useCallback, useEffect, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import { SpellingFixed } from "../spelling.tsx";
import type { Solution, StoryStep } from "../../shared/types.ts";
import { api } from "../api.ts";
import { BlockCBar, RatingPicker } from "../block-c.tsx";

/**
 * CHG-010: one chosen solution: how it solves the target, its story map, and a guardrails check.
 * Drafts are tagged "suggested" until the PM edits them; Draft again replaces only those.
 */
export function SolutionPage({ solutionId }: { solutionId: string }) {
  const [solution, setSolution] = useState<Solution | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingHow, setEditingHow] = useState(false);
  const [how, setHow] = useState("");
  const [newStep, setNewStep] = useState("");

  useEffect(() => {
    api.solution(solutionId).then(setSolution, (e: Error) => setError(e.message));
  }, [solutionId]);

  const act = useCallback(async (action: () => Promise<Solution>) => {
    setBusy(true);
    try {
      setSolution(await action());
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  if (!solution) return error ? <p className="error">{error}</p> : <p>Drafting the solution…</p>;

  const steps = solution.steps;
  const move = (i: number, by: number) => {
    const ids = steps.map((s) => s.id);
    const [id] = ids.splice(i, 1);
    ids.splice(i + by, 0, id!);
    void act(() => api.reorderSteps(solution.id, ids));
  };

  return (
    <section className="page solution">
      <BlockCBar productId={solution.productId} current="options" />
      <p>
        <a href={`#/products/${solution.productId}/ideate`}>← C3 Solutions</a>
      </p>
      <h1>{solution.idea.text}</h1>
      <FrameworkLine screen="solution" />
      {solution.target && <p className="hint">For the target opportunity: “{solution.target.text}”</p>}
      {/* Owner 2026-11-17: how it differs from the other ideas (the critic's, else the Explorer's), moved here from C3's table. */}
      {(solution.idea.critic?.differs || solution.idea.differs) && (
        <p aria-label="How it differs">
          <strong>How it differs:</strong> {solution.idea.critic?.differs || solution.idea.differs}
        </p>
      )}
      {/* CHG-030: user impact and effort, compared with the other options in Ideation. */}
      <p className="solution-ratings" aria-label="Impact and effort">
        User impact: <RatingPicker label="User impact" rating={solution.impact} busy={busy} onChange={(l, w) => void act(() => api.rateSolution(solution.id, "impact", l, w))} /> · Effort:{" "}
        <RatingPicker label="Effort" rating={solution.effort} busy={busy} onChange={(l, w) => void act(() => api.rateSolution(solution.id, "effort", l, w))} />
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {solution.draftError && (
        <div className="error" role="alert">
          <p>The draft could not be written: {solution.draftError}</p>
          <p>You can still fill the fields yourself.</p>
        </div>
      )}
      {solution.guardrailWarning && (
        <p className="notice warn" role="status" aria-label="Guardrails check">
          {solution.guardrailWarning}
        </p>
      )}

      <div className="tree-group" aria-label="How it solves">
        <h2>
          How it solves the opportunity {solution.howSuggested && <span className="tag tag-proposal">suggested</span>}
        </h2>
        {editingHow ? (
          <div className="stack-form">
            <textarea spellCheck value={how} onChange={(e) => setHow(e.target.value)} rows={4} aria-label="How it solves" />
            <div className="row">
              <button type="button" className="primary" disabled={busy} onClick={async () => (await act(() => api.editHow(solution.id, how))) && setEditingHow(false)}>
                Save
              </button>
              <button type="button" onClick={() => setEditingHow(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <p>
              {solution.howItSolves || <span className="hint">Not written yet.</span>} <SpellingFixed k="solution.how" id={solution.id} />
            </p>
            <button
              type="button"
              className="link"
              onClick={() => {
                setHow(solution.howItSolves);
                setEditingHow(true);
              }}
            >
              Edit
            </button>
          </>
        )}
      </div>

      <div className="tree-group" aria-label="Story map">
        <h2>Story map</h2>
        <ol className="story-map">
          {steps.map((s, i) => (
            <StepItem
              key={s.id}
              step={s}
              first={i === 0}
              last={i === steps.length - 1}
              busy={busy}
              onSave={(t) => act(() => api.editStep(s.id, t))}
              onDelete={() => void act(() => api.deleteStep(s.id))}
              onUp={() => move(i, -1)}
              onDown={() => move(i, 1)}
            />
          ))}
        </ol>
        <div className="row">
          <input spellCheck value={newStep} onChange={(e) => setNewStep(e.target.value)} aria-label="New step" placeholder="Add a step" />
          <button type="button" disabled={busy || !newStep.trim()} onClick={async () => (await act(() => api.addStep(solution.id, newStep))) && setNewStep("")}>
            Add step
          </button>
        </div>
      </div>

      <button type="button" disabled={busy} onClick={() => void act(() => api.draftAgain(solution.id))}>
        Draft again (replaces only what is still suggested)
      </button>
    </section>
  );
}

interface StepItemProps {
  step: StoryStep;
  first: boolean;
  last: boolean;
  busy: boolean;
  onSave(text: string): Promise<boolean>;
  onDelete(): void;
  onUp(): void;
  onDown(): void;
}

function StepItem({ step, first, last, busy, onSave, onDelete, onUp, onDown }: StepItemProps) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(step.text);
  return (
    <li aria-label={step.text}>
      {editing ? (
        <span className="row">
          <input spellCheck value={text} onChange={(e) => setText(e.target.value)} aria-label="Step text" />
          <button type="button" disabled={busy || !text.trim()} onClick={async () => (await onSave(text)) && setEditing(false)}>
            Save
          </button>
        </span>
      ) : (
        <>
          {step.text} {step.suggested && <span className="tag tag-proposal">suggested</span>} <SpellingFixed k="step.text" id={step.id} />{" "}
          <button type="button" className="link" onClick={() => (setText(step.text), setEditing(true))}>
            Edit
          </button>{" "}
          <button type="button" className="link" disabled={busy || first} onClick={onUp} aria-label={`Move up: ${step.text}`}>
            ↑
          </button>{" "}
          <button type="button" className="link" disabled={busy || last} onClick={onDown} aria-label={`Move down: ${step.text}`}>
            ↓
          </button>{" "}
          <button type="button" className="link danger" disabled={busy} onClick={onDelete} aria-label={`Delete step: ${step.text}`}>
            Delete
          </button>
        </>
      )}
    </li>
  );
}
