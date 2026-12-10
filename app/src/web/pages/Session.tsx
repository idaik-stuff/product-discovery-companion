import { useCallback, useEffect, useRef, useState } from "react";
import { ProductBar } from "../block-c.tsx";
import { type LaterAnswers, type LaterChoice, laterAnswers } from "../../shared/regenerate.ts";
import { GrammarLine, type GrammarAction, SpellingFixed, grammarAction } from "../spelling.tsx";
import { CardAnswerLines, CardMetaLine, CardQuestionLine, LimitTag } from "../card-text.tsx";
import { FrameworkLine } from "../framework.tsx";
import { InterviewBoard } from "../board.tsx";
import { type Card, type UndoMergePreview, CARD_TAGS, CRITERIA_KEYS, CRITERIA_LABEL, type Criteria, type CardTag, LEVELS, type Level, type Notice, type OptionMeta, type OptionPart, type RoundInfo, type SessionView, type StakeholderNote, type StepState, type Suggestion } from "../../shared/types.ts";
import { BOARD_STEPS, closedGoBackTargets, goBackTargets, JOURNEY_STEP, BUSINESS_GOAL_STEP, CLARIFY_STEP, ECOSYSTEM_STEP, EVIDENCE_STEP, PAINS_STEP, PART_LABEL, PRIORITIZE_STEP, PRODUCT_GOAL_STEP, RATIONALE_STEP, FINISHED, NOTE_STEP, EARLIER_STEP_7_NAME, STEPS, TAGGED_STEPS, TARGET_STEP, USER_TYPES_STEP, displayNumber, ecosystemShape, evidenceShape, fallbackShape, noDataCardText, openClaims, goalShape, gridShape, isSharedStep, ownGroupChosen, chosenPlayerCard, previousActiveStep, PERSONA_STEP, STORY_PARTS, STORY_PART_LABEL, STORY_FALLBACK_FOLLOW_UP, type StoryPart, clarifyRounds, clarifyRound2Due, ownClarifyCard, prioritizeShape, rationaleShape, sameGroup, settledOptions, stepDef, userTypesShape } from "../../shared/steps.ts";
import { api } from "../api.ts";

/** CHG-005: what the stakeholder believes, kept apart from what users told. */
const CARD_TAG: Record<string, string> = {
  hypothesis: "stakeholder hypothesis · confirm with users",
  idea: "💡 stakeholder idea",
};

/** CHG-007: opportunity types, and a wish that names a solution. */
const TAG_LABEL: Record<CardTag, string> = { pain: "pain", need: "need", desire: "desire", idea: "user idea" };

/** CHG-025: a group's text as a label, without its closing full stop ("First-time visitors: 2 interviews"). */
function groupLabel(text: string): string {
  return text.trim().replace(/[.!]+$/, "");
}

const STATE_LABEL: Record<Suggestion["state"], string | null> = {
  idle: null,
  ticked: "next",
  asking: "asking now",
  answered: "answered",
};

export function SessionPage({ sessionId }: { sessionId: string }) {
  const [view, setView] = useState<SessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [ownQuestion, setOwnQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [closing, setClosing] = useState(false);
  // CHG-048: leaving a changed step while later steps have answers: what to do with them.
  // CHG-050 part 3: going back to a step of a closed session: what will happen, until Go back or Cancel.
  const [undoAsk, setUndoAsk] = useState<UndoMergePreview | null>(null);
  const [laterAsk, setLaterAsk] = useState<{ go(later: LaterChoice): Promise<void>; later: LaterAnswers } | null>(null);

  const apply = useCallback((v: SessionView) => {
    setView(v);
    setError(null);
    if (v.notice) setNotice(v.notice);
  }, []);

  // Actions run one after another, in click order, so quick clicks are never lost.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);

  const run = useCallback(
    (action: () => Promise<SessionView>): Promise<boolean> => {
      pending.current += 1;
      setBusy(true);
      const result = queue.current.then(async () => {
        try {
          apply(await action());
          return true;
        } catch (err) {
          setError((err as Error).message);
          return false;
        } finally {
          pending.current -= 1;
          if (pending.current === 0) setBusy(false);
        }
      });
      queue.current = result;
      return result;
    },
    [apply],
  );

  const generate = useCallback(async () => {
    setGenerating(true);
    try {
      apply(await api.suggestions(sessionId));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  }, [apply, sessionId]);

  useEffect(() => {
    api.getSession(sessionId).then(apply, (e: Error) => setError(e.message));
  }, [sessionId, apply]);

  const current = view && view.currentStep < FINISHED ? view.steps[view.currentStep] : undefined;

  // While spelling, the story or the summary is being written in the background, refresh the view now and then.
  const preparing =
    (view?.cards.some((c) => c.spelling === "pending") ||
      view?.story.updating ||
      view?.storyCheck?.pending ||
      Object.values(view?.board?.classify ?? {}).some((c) => c.pending) ||
      view?.summaryPending) ??
    false;
  useEffect(() => {
    if (!preparing) return;
    const timer = setTimeout(() => {
      if (pending.current > 0) return;
      api.getSession(sessionId).then(
        (v) => {
          if (pending.current === 0) apply(v);
        },
        () => undefined,
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, [preparing, view, sessionId, apply]);

  // CHG-040a: the trio's interview board replaces steps 9 and 10's suggestions.
  const onBoard = !!view?.board && !!current && BOARD_STEPS.includes(current.step);
  const boardDraftDue =
    onBoard &&
    !!view?.board &&
    !view.board.finished &&
    (current!.step === JOURNEY_STEP ? !view.board.journeyDrafted && !view.board.journey.pending && !view.board.journey.error : !view.board.oppsDrafted && !view.board.draft.pending && !view.board.draft.error);

  // Generate the current step's suggestions once, when missing and no error is shown.
  useEffect(() => {
    if (onBoard) {
      if (boardDraftDue && !generating) void generate();
      return;
    }
    if (current && current.suggestions === null && current.error === null && !generating) void generate();
  }, [current, generating, generate, onBoard, boardDraftDue]);

  // CHG-044: Clarify's second round, once the first answer is in (written once, like round 1).
  const round2Due = !!view && !!current?.suggestions && current.step === CLARIFY_STEP && clarifyRound2Due(current.suggestions, ownClarifyCard(view.cards), "hypothesis");
  useEffect(() => {
    if (round2Due && current?.error === null && !generating && pending.current === 0) void generate();
  }, [round2Due, current, generating, generate]);

  if (!view) return error ? <p className="error">{error}</p> : <p>Loading…</p>;

  /** CHG-008a: Merge now opens the review; Later leaves the session pending. */
  const close = async (mergeNow: boolean) => {
    const ok = await run(async () => {
      await api.closeSession(sessionId);
      return api.getSession(sessionId);
    });
    setClosing(false);
    if (ok && mergeNow) window.location.hash = `#/sessions/${sessionId}/merge`;
  };

  const changeStep = async (action: () => Promise<SessionView>) => {
    setNotice(null);
    if (await run(action)) {
      setOwnQuestion("");
      setAnswer("");
    }
  };

  /**
   * CHG-048: Next step (or Skip). When this step changed while later steps have answers (the PM
   * came back to it), a popup asks first: regenerate them or keep them; Cancel stays here.
   */
  const leaving = (step: number, move: (later?: LaterChoice) => Promise<SessionView>) => {
    if (!view) return;
    if (view.laterChoiceDue) setLaterAsk({ later: laterAnswers(view.cards, step, view.board), go: (later) => changeStep(() => move(later)) });
    else void changeStep(() => move());
  };

  return (
    <>
    {/* CHG-049: the product bar, on the session too. */}
    <ProductBar productId={view.session.productId} current="sessions" />
    <div className="session">
      <SessionTree
        view={view}
        onEdit={(card, asked, answer, tag, meta) => run(() => api.editCard(sessionId, card.id, asked, answer, tag, meta))}
        onStillFine={(card) => run(() => api.stillFine(sessionId, card.id))}
        onUndoSpelling={(card) => run(() => api.undoSpelling(sessionId, card.id))}
        onRemove={(card) => run(() => api.removeCard(sessionId, card.id))}
        onRetryStory={() => run(() => api.refreshStory(sessionId))}
        onGoTo={(step) =>
          view.session.mergeState === "open"
            ? changeStep(() => api.goTo(sessionId, step))
            : api.undoMergePreview(sessionId, step).then(setUndoAsk, (err: Error) => setError(err.message))
        }
        onRefreshSummary={() => run(() => api.refreshSummary(sessionId))}
        onGrammar={(card, field, what) =>
          run(async () => {
            await grammarAction(what, field === "asked" ? "card.asked" : "card.answer", card.id);
            return api.getSession(sessionId);
          })
        }
      />
      <section className="question-area" aria-label="Question area">
        <p className="session-meta">
          <a href={`#/products/${view.session.productId}`}>← Sessions</a> · {view.session.person}
          {view.session.userPerson && <> → {view.session.userPerson}</>} · “{view.session.trigger}” <SpellingFixed k="session.trigger" id={view.session.id} />
          {/* CHG-049: the session's state, next to the people. */}{" "}
          <span className={`tag state-${view.session.mergeState}`}>{{ open: "Open", pending: "Waiting for merge", merged: "Merged" }[view.session.mergeState]}</span>
          {view.session.mergeState === "open" && !closing && (
            <>
              {" "}
              ·{" "}
              <button type="button" className="link" onClick={() => setClosing(true)}>
                Close session
              </button>
            </>
          )}
        </p>
        {undoAsk && (
          <UndoMergeDialog
            preview={undoAsk}
            busy={busy}
            // The product bar and the tree changed too: reload once it is done.
            onConfirm={() => void run(() => api.undoMerge(sessionId, undoAsk.step)).then((ok) => (ok ? window.location.reload() : setUndoAsk(null)))}
            onCancel={() => setUndoAsk(null)}
          />
        )}
        {laterAsk && <LaterStepsDialog later={laterAsk.later} busy={busy} onChoose={(later) => void laterAsk.go(later).then(() => setLaterAsk(null))} onCancel={() => setLaterAsk(null)} />}
        {closing && (
          <div className="notice" role="dialog" aria-label="Close session">
            <p>
              <strong>Close this session?</strong> Then merge its cards into the product tree, now or later.
            </p>
            <div className="row">
              <button type="button" className="primary" disabled={busy} onClick={() => void close(true)}>
                Merge now
              </button>
              <button type="button" disabled={busy} onClick={() => void close(false)}>
                Later
              </button>
              <button type="button" className="link" onClick={() => setClosing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice === "entered-block-b" ? (
              <>
                <strong>Block B — user.</strong> From here on you're talking with a user from the target segment. Ask the open
                question first; the proposals under it are for them to confirm or correct, and saying them can lead them.
              </>
            ) : (
              <>
                <strong>Suggestions updated.</strong> An earlier answer changed, so this step's suggestions were prepared again and your
                ticks were cleared.
              </>
            )}
            <button type="button" className="link" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {view.session.mergeState !== "open" ? (
          <ClosedPanel
            view={view}
            busy={busy}
            finished={view.currentStep >= FINISHED}
            onReopen={() =>
              run(async () => {
                await api.reopenSession(sessionId);
                return api.getSession(sessionId);
              })
            }
          />
        ) : current && onBoard && view.board ? (
          <InterviewBoard
            board={view.board}
            step={current.step}
            person={view.session.userPerson ?? view.session.person}
            busy={busy}
            drafting={generating}
            onOp={(op) => void run(() => api.board(sessionId, op))}
            onRetry={generate}
            onPrevious={() => changeStep(() => api.previous(sessionId))}
            onNext={() => changeStep(() => api.next(sessionId))}
            onFinish={() => changeStep(() => api.finishBoard(sessionId))}
          />
        ) : current ? (
          <CurrentStep
            step={current}
            busy={busy}
            generating={generating}
            ownQuestion={ownQuestion}
            answer={answer}
            onOwnQuestion={setOwnQuestion}
            onAnswer={setAnswer}
            onRetry={generate}
            onTick={(i) => run(() => api.toggleTick(sessionId, i))}
            onUnpick={(i) => run(() => api.unpick(sessionId, i))}
            thesis={{
              canWrite: view.cards.some((c) => c.step === RATIONALE_STEP && c.part !== "thesis"),
              pending: view.thesisPending,
              error: view.thesisError,
            }}
            onWriteThesis={() => void run(() => api.writeThesis(sessionId))}
            storyCheck={view.storyCheck}
            onStoryPart={(part, covered) => void run(() => api.setStoryPart(sessionId, part, covered))}
            onJudgeStory={() => void run(() => api.judgeStory(sessionId))}
            onAdd={async () => {
              // Keep what the PM typed if saving failed.
              if (await run(() => api.addAnswer(sessionId, answer, ownQuestion.trim() || undefined))) {
                setAnswer("");
                setOwnQuestion("");
              }
            }}
            hasCards={view.cards.some((c) => c.step === current.step)}
            cards={view.cards}
            round={view.round}
            newRound={view.session.roundSessionId === view.session.id}
            userType={view.userType}
            askUserPerson={view.session.entryBlock === "A" && stepDef(current.step).block === "B"}
            userPerson={view.session.userPerson}
            onSaveUserPerson={(person) => run(() => api.setUserPerson(sessionId, person))}
            note={view.note}
            canNote={view.round?.roundSessionId === view.session.id && !!view.round.group}
            onSaveNote={(text) => run(() => api.saveNote(sessionId, text))}
            onPrevious={() => changeStep(() => api.previous(sessionId))}
            onSkip={() => leaving(current.step, (later) => api.skip(sessionId, later))}
            onNext={() => leaving(current.step, (later) => api.next(sessionId, later))}
          />
        ) : (
          <div className="finished">
            <h2>Session finished</h2>
            <p>All steps are done. The tree on the left is the record of this conversation.</p>
            <WhatNext view={view} onMergeReview={() => void close(true)} busy={busy} />
            <button type="button" onClick={() => changeStep(() => api.previous(sessionId))} disabled={busy}>
              ← Previous step
            </button>
          </div>
        )}
      </section>
    </div>
    </>
  );
}

/** CHG-008a: a closed session is read-only; a pending one can be merged or reopened. */
function ClosedPanel({ view, busy, finished, onReopen }: { view: SessionView; busy: boolean; finished: boolean; onReopen(): void }) {
  const s = view.session;
  if (s.mergeState === "merged") {
    return (
      <div className="finished" role="status">
        <h2>Session merged</h2>
        <p>Its cards are in the product tree.</p>
        <a href={`#/products/${s.productId}/tree`}>Open the product tree →</a>
        {/* CHG-025: merging first does not stop the next interview or round. */}
        {finished && <WhatNext view={view} busy={busy} />}
      </div>
    );
  }
  return (
    <div className="finished" role="status">
      <h2>Session closed</h2>
      <p>It is waiting for its merge into the product tree.</p>
      <div className="row">
        <a className="button primary" href={`#/sessions/${s.id}/merge`}>
          Merge now
        </a>
        <button type="button" disabled={busy} onClick={onReopen}>
          Reopen
        </button>
      </div>
      {finished && <WhatNext view={view} busy={busy} />}
    </div>
  );
}

/**
 * CHG-025: the end of Block B. Another user of the same type (a new session in Block B, same
 * round), another user type (a new round at step 6, steps 0 to 5 shared), or the merge review
 * (the PM's button, now or later; nothing waits for it). Interview counts are information only.
 */
function WhatNext({ view, busy, onMergeReview }: { view: SessionView; busy: boolean; onMergeReview?(): void }) {
  const round = view.round;
  const [open, setOpen] = useState<"interview" | "round" | null>(null);
  const [person, setPerson] = useState("");
  const [trigger, setTrigger] = useState(view.session.trigger);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  if (!round) return null;

  const choose = (which: "interview" | "round") => {
    setOpen(which);
    setError(null);
    // A new round starts from this session's person and trigger; a new interview is with someone new.
    setPerson(which === "round" ? view.session.person : "");
    setTrigger(view.session.trigger);
  };
  const start = async () => {
    setStarting(true);
    try {
      const next = open === "round" ? await api.newRound(view.session.id, person, trigger) : await api.nextInterview(view.session.id, person, trigger);
      window.location.hash = `#/sessions/${next.session.id}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <section className="what-next" aria-label="What next">
      <h3>What next?</h3>
      {round.group && (
        <p>
          This round's user type: <strong>{round.group}</strong>
        </p>
      )}
      {round.explored.length > 0 && (
        <ul className="explored" aria-label="Interviews per user type">
          {round.explored.map((g) => (
            <li key={g.text}>
              {groupLabel(g.text)}: {g.interviews === 1 ? "1 interview" : `${g.interviews} interviews`}
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button type="button" disabled={busy || !round.group} onClick={() => choose("interview")} title={round.group ? undefined : "Choose a target segment at step 7 first"}>
          Another user of this type
        </button>
        <button type="button" disabled={busy} onClick={() => choose("round")}>
          Another user type
        </button>
        {onMergeReview && (
          <button type="button" disabled={busy} onClick={onMergeReview}>
            Merge review
          </button>
        )}
      </div>
      {open && (
        <div className="next-form" role="group" aria-label={open === "round" ? "New round" : "Next interview"}>
          <p className="hint">
            {open === "round"
              ? "Opens at step 7, Segments and target, with steps 0 to 6 shared from this round, so the product goal and the player are the same. Pick another segment there."
              : `A new interview in Block B with another person from "${round.group ?? ""}".`}
          </p>
          <label>
            {open === "round" ? "Who you are talking with" : "User's name"}
            <input value={person} onChange={(e) => setPerson(e.target.value)} />
          </label>
          <label>
            Trigger
            <input value={trigger} onChange={(e) => setTrigger(e.target.value)} />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button type="button" className="primary" disabled={starting || !person.trim() || !trigger.trim()} onClick={() => void start()}>
              Start
            </button>
            <button type="button" className="link" onClick={() => setOpen(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

interface CurrentStepProps {
  step: StepState;
  busy: boolean;
  generating: boolean;
  ownQuestion: string;
  answer: string;
  hasCards: boolean;
  /** CHG-025: the session's cards (an own group at step 6 locks the others), its round, and whether it is a new round. */
  cards: Card[];
  round: RoundInfo | null;
  newRound: boolean;
  onOwnQuestion(v: string): void;
  onAnswer(v: string): void;
  onRetry(): void;
  onTick(index: number): void;
  /** CHG-019: removes the card of an answered option of this step (Change my pick). */
  onUnpick(index: number): void;
  /** CHG-020: the Rationale thesis: whether it can be written, its state, and the action. */
  thesis: { canWrite: boolean; pending: boolean; error: string | null };
  onWriteThesis(): void;
  /** CHG-039: the story interview's four parts and follow-ups; the PM's mark; Retry. */
  storyCheck: SessionView["storyCheck"];
  onStoryPart(part: StoryPart, covered: boolean): void;
  onJudgeStory(): void;
  onAdd(): void;
  /** CHG-034: Block B of a session that started in Block A: who the PM talks to, written first. */
  askUserPerson: boolean;
  userPerson: string | null;
  onSaveUserPerson(person: string): Promise<boolean>;
  onPrevious(): void;
  onSkip(): void;
  onNext(): void;
  /** CHG-026: the user type being worked on (next to the step title), and the stakeholder's note. */
  userType: string | null;
  note: StakeholderNote | null;
  /** CHG-026: this session chose its round's user type, so the note can be written here. */
  canNote: boolean;
  onSaveNote(text: string): Promise<boolean>;
}

function CurrentStep(p: CurrentStepProps) {
  const def = stepDef(p.step.step);
  if (def.mode === "note") return <NoteStep {...p} />;
  return def.mode === "options" ? <OptionsStep {...p} /> : <QuestionsStep {...p} />;
}

/**
 * CHG-026: the step number is its place in the flow (no gap where steps 7 and 8 were). From step 6
 * on, the user type being worked on sits next to the title, full text on hover.
 */
function StepHeader({ step, userType }: { step: number; userType: string | null }) {
  const def = stepDef(step);
  return (
    <div className="step-header">
      <span className={`badge block-${def.block}`}>Block {def.block}</span>
      <div className="step-title-row">
        <h2>
          Step {displayNumber(def.id)} · {def.name}
        </h2>
        {userType && (step === USER_TYPES_STEP || step >= TARGET_STEP) && (
          <span className="user-type-chip" title={userType} aria-label={`User type: ${userType}`}>
            <span aria-hidden="true">👥</span> {groupLabel(userType)}
          </span>
        )}
      </div>
      {def.tip && (
        <p className="hint step-tip" title={def.tip}>
          <span className="tip-icon" aria-hidden="true">
            💡
          </span>{" "}
          {def.tip}
        </p>
      )}
      {/* CHG-045: what the framework recommends on this step. */}
      <FrameworkLine step={def.id} />
    </div>
  );
}

function SuggestionsError(p: CurrentStepProps) {
  if (!p.step.error) return null;
  // CHG-007: step 12 with no Block B answers is not a failure: there is nothing to build from yet.
  if (p.step.error.code === "nothing-to-build") {
    return (
      <div className="notice" role="status">
        <p>{p.step.error.message}</p>
        <p>You can still write your own statement or question and add the user's answer.</p>
        <button type="button" onClick={p.onRetry} disabled={p.generating}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="error" role="alert">
      <p>Suggestions unavailable: {p.step.error.message}</p>
      <p>You can still write your own question and add answers.</p>
      <button type="button" onClick={p.onRetry} disabled={p.generating}>
        Retry suggestions
      </button>
    </div>
  );
}

function StepNav(p: CurrentStepProps) {
  return (
    <nav className="step-nav">
      {/* CHG-025: a new round's shared steps (0 to 5 and Ecosystem) belong to the round it comes from. */}
      <button type="button" onClick={p.onPrevious} disabled={p.busy || p.step.step === 0 || (p.newRound && isSharedStep(previousActiveStep(p.step.step) ?? 0))}>
        ← Previous step
      </button>
      {!p.hasCards && (
        <button type="button" onClick={p.onSkip} disabled={p.busy}>
          Skip this step
        </button>
      )}
      <button type="button" className="primary" onClick={p.onNext} disabled={p.busy}>
        Next step →
      </button>
    </nav>
  );
}

/**
 * The paragraph to say takes one line, so it does not grow with the story; the full text shows
 * on hover, and a click (or Enter) opens it in place and closes it again.
 */
function SayLine({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  return (
    <blockquote
      className={`say${open ? "" : " one-line"}`}
      aria-label="Say"
      aria-expanded={open}
      title={open ? undefined : text}
      tabIndex={0}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      }}
    >
      {text}
    </blockquote>
  );
}

/**
 * CHG-034: in Block B of a session that started in Block A, who the PM is talking to now: one free
 * line (a name, or "Mum of two, works full time"). Required before a card; editable later.
 */
function UserPersonField({ text, onText, onSave }: { text: string; onText(text: string): void; onSave(): void }) {
  // No Save button (owner, 2026-11-14): the name is saved when the field is left, or with the answer.
  return (
    <form
      className="user-person"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <label>
        Who are you talking to?
        <input spellCheck value={text} onChange={(e) => onText(e.target.value)} onBlur={(e) => {
            // Going to "Add answer": it saves the name itself (saving here would disable it under the click).
            if (!(e.relatedTarget instanceof HTMLElement && e.relatedTarget.dataset.addAnswer !== undefined)) onSave();
          }} placeholder="e.g. Ana, or Mum of two, works full time" />
      </label>
      {!text.trim() && <p className="hint small">Write who you are talking to before adding their answers.</p>}
    </form>
  );
}

/** CHG-034: the name typed for the user, saved when it changed; false when saving failed. */
function usePersonDraft(p: Pick<CurrentStepProps, "askUserPerson" | "userPerson" | "onSaveUserPerson">) {
  const [text, setText] = useState(p.userPerson ?? "");
  useEffect(() => setText(p.userPerson ?? ""), [p.userPerson]);
  const save = async (): Promise<boolean> => {
    const t = text.trim();
    if (!p.askUserPerson || !t || t === (p.userPerson ?? "")) return true;
    return p.onSaveUserPerson(t);
  };
  return { text, setText, save, missing: p.askUserPerson && !text.trim() };
}

/**
 * CHG-006a, Block A: a paragraph to say, then options to tick (proposals with their reason,
 * or questions). The answer box takes what the stakeholder said; every card needs it (CHG-032).
 */
function OptionsStep(p: CurrentStepProps) {
  const answerBox = useRef<HTMLTextAreaElement>(null);
  const asking = p.step.suggestions?.find((s) => s.state === "asking");
  const own = p.ownQuestion.trim();
  const usingOwn = own.length > 0;
  // CHG-031: Evidence today's questions, and its single "no data" option, which names the claims still open.
  const evidence = p.step.step === EVIDENCE_STEP && p.step.suggestions ? evidenceShape(p.step.suggestions, "hypothesis") : null;
  const youllSay = usingOwn ? own : asking?.meta?.noData && evidence ? noDataCardText(openClaims(evidence.questions)) : asking?.text;
  const empty = !p.answer.trim();
  // CHG-016/CHG-017: a question with its fallbacks under it (Clarify, Mission), and a closing question apart.
  const shaped = p.step.suggestions ? fallbackShape(p.step.step, p.step.suggestions, "hypothesis") : null;
  // CHG-019: Business goal shows the goals to pick one from, and the limits apart.
  const goals = p.step.step === BUSINESS_GOAL_STEP && p.step.suggestions ? goalShape(p.step.suggestions, "hypothesis") : null;
  const clarify = p.step.step === CLARIFY_STEP;
  const ifNoAnswer = clarify;
  // Once one option of a group has a card, the rest of that group can no longer be ticked.
  const settled = p.step.suggestions ? settledOptions(p.step.step, p.step.suggestions, "hypothesis", ownGroupChosen(p.cards, p.step.step)) : new Set<Suggestion>();
  // CHG-025: User types shows the groups to pick one from (those left by earlier rounds first), the explored ones, and the question apart.
  const userTypes = p.step.step === USER_TYPES_STEP && p.step.suggestions ? userTypesShape(p.step.suggestions, "hypothesis") : null;
  // CHG-029: the skill's Block A steps: the players to pick one from, and the grid of segments.
  const players = p.step.step === ECOSYSTEM_STEP && p.step.suggestions ? ecosystemShape(p.step.suggestions, "hypothesis") : null;
  const grid = p.step.step === TARGET_STEP && p.step.suggestions ? gridShape(p.step.suggestions, "hypothesis") : null;
  const table = p.step.step === PRIORITIZE_STEP && p.step.suggestions ? prioritizeShape(p.step.suggestions, "hypothesis") : null;
  const blockB = stepDef(p.step.step).block === "B";
  const person = usePersonDraft(p);
  // CHG-034: the name is still required before a card; "Add answer" saves the typed name first.
  const add = async () => {
    if (await person.save()) p.onAdd();
  };

  return (
    <>
      <StepHeader step={p.step.step} userType={p.userType} />
      {p.askUserPerson && <UserPersonField text={person.text} onText={person.setText} onSave={() => void person.save()} />}

      <div className="suggestions">
        {p.generating && <p className="hint">Preparing suggestions…</p>}
        <SuggestionsError {...p} />
        {p.step.say && (
          <SayLine key={p.step.step} text={p.step.say} />
        )}
        {p.step.step === RATIONALE_STEP && p.step.suggestions ? (
          <RationaleOptions {...p} usingOwn={usingOwn} />
        ) : players ? (
          <PlayerOptions {...p} usingOwn={usingOwn} players={players.players} question={players.question} settled={settled} />
        ) : grid ? (
          <GridOptions {...p} usingOwn={usingOwn} grid={grid} settled={settled} />
        ) : table ? (
          <PrioritizeOptions {...p} usingOwn={usingOwn} rows={table.rows} top={table.top} question={table.question} />
        ) : userTypes ? (
          <UserTypeOptions {...p} usingOwn={usingOwn} groups={userTypes.groups} question={userTypes.question} settled={settled} />
        ) : goals ? (
          <>
            <h3 className="options-heading">Business goal: pick one</h3>
            <ul aria-label="Options">
              {goals.goals.map((g) => (
                <SuggestionItem key={g.index} s={g} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal settled={settled.has(g)} />
              ))}
            </ul>
            <div className="closing-question limits">
              <h3>Limits (not goals)</h3>
              <ul aria-label="Limits">
                <SuggestionItem s={goals.question} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} badge="limit" />
                <SuggestionItem s={goals.guardrail} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal badge="guardrail" />
              </ul>
            </div>
          </>
        ) : clarify && p.step.suggestions && clarifyRounds(p.step.suggestions, "hypothesis") ? (
          <ClarifyOptions {...p} usingOwn={usingOwn} settled={settled} rounds={clarifyRounds(p.step.suggestions, "hypothesis")!} />
        ) : shaped ? (
          <>
            <ul aria-label="Options">
              {shaped.groups.flatMap(({ question, fallbacks }) => [
                <SuggestionItem key={question.index} s={question} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} settled={settled.has(question)} />,
                ...(ifNoAnswer || blockB || fallbacks.length === 0
                  ? []
                  : [
                      <li key={`lead-${question.index}`} className="fallback-lead hint">
                        If they have none, pick one:
                      </li>,
                    ]),
                ...fallbacks.map((f) => (
                  <SuggestionItem key={f.index} s={f} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal fallback={ifNoAnswer || blockB ? "If no answer:" : "proposal"} settled={settled.has(f)} leading={blockB} />
                )),
              ])}
            </ul>
            {shaped.closing && (
              <div className="closing-question">
                <h3>Open question</h3>
                <ul aria-label="Open question">
                  <SuggestionItem s={shaped.closing} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
                </ul>
              </div>
            )}
            {/* CHG-039: the story told so far: its four parts, and follow-ups for the missing ones. */}
            {p.step.step === PERSONA_STEP && p.hasCards && <StoryPanel {...p} />}
            {evidence && (
              <ul aria-label="No data" className="no-data">
                <SuggestionItem s={evidence.noData} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal settled={settled.has(evidence.noData)} />
              </ul>
            )}
          </>
        ) : (
          p.step.suggestions && (
            <>
              {p.step.step === PRODUCT_GOAL_STEP && <h3 className="options-heading">Product goal: pick one</h3>}
              <ul aria-label="Options">
                {p.step.suggestions.map((s) => (
                  <SuggestionItem key={s.index} s={s} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal settled={settled.has(s)} />
                ))}
              </ul>
            </>
          )
        )}
      </div>

      <label className="own-question">
        Or write your own question or statement
        <input spellCheck value={p.ownQuestion} onChange={(e) => p.onOwnQuestion(e.target.value)} />
      </label>

      <div className="youll-ask" aria-live="polite">
        <strong>You'll say:</strong> {youllSay ?? <span className="hint">tick an option or write your own</span>}
      </div>

      <div className="answer">
        <div className="answer-head">
          <label htmlFor="answer-box">Their answer</label>
          <button type="button" className="chip" onClick={() => {
              p.onAnswer("Agreed");
              answerBox.current?.focus(); // so a nuance can be typed straight away
            }}
            disabled={!youllSay}
          >
            Agreed
          </button>
        </div>
        <textarea spellCheck id="answer-box" ref={answerBox} value={p.answer} onChange={(e) => p.onAnswer(e.target.value)} rows={4} />
      </div>
      <div className="row">
        <button type="button" className="primary" data-add-answer onClick={() => void add()} disabled={p.busy || !youllSay || empty || person.missing}>
          Add answer
        </button>
        {person.missing && youllSay && !empty && <span className="hint small">Write who you are talking to first (at the top).</span>}
      </div>

      <StepNav {...p} />
    </>
  );
}

/**
 * CHG-028: step 7, the stakeholder's note. One line to say, one box for a single paragraph, and
 * Previous / Next: no options, no cards, no model call. Empty keeps nothing. The box saves when
 * the PM leaves it and on Next. A note, never evidence: no model, merge or tree node receives it.
 */
function NoteStep(p: CurrentStepProps) {
  const saved = p.note?.text ?? "";
  const [text, setText] = useState(saved);
  // Leaving the box saves it, which marks the page busy for a moment; Next stays clickable (actions
  // run in click order) and is guarded against a double click instead.
  const [leaving, setLeaving] = useState(false);
  // A failed move leaves the PM here: Next works again once nothing is running.
  useEffect(() => {
    if (!p.busy) setLeaving(false);
  }, [p.busy]);
  const save = async () => (text.trim() === saved.trim() ? true : p.onSaveNote(text));
  return (
    <>
      <StepHeader step={p.step.step} userType={p.userType} />
      {!p.canNote || !p.userType ? (
        <p className="notice">
          Choose a user type at step 6 first; the note is about that group.
        </p>
      ) : (
        <section className="stakeholder-note" aria-label="Stakeholder's note">
          <p className="youll-ask">
            <strong>You'll say:</strong> Before we talk to {groupLabel(p.userType)}: what do you think is going on for them, and how would you solve it?
          </p>
          <label htmlFor="note-box">What they think (one paragraph)</label>
          <textarea spellCheck id="note-box" rows={5} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void save()} />
          {p.note?.text && <SpellingFixed k="note.text" id={p.note.roundSessionId} />}
          <p className="hint small">A belief, not evidence: it stays out of the tree's nodes and the interviews. If they are not sure, leave it empty.</p>
        </section>
      )}
      <nav className="step-nav">
        <button type="button" onClick={p.onPrevious} disabled={p.busy}>
          ← Previous step
        </button>
        <button
          type="button"
          className="primary"
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            if (!p.canNote || !p.userType || (await save())) p.onNext();
            else setLeaving(false);
          }}
        >
          Next step →
        </button>
      </nav>
    </>
  );
}

/** CHG-033: the five criteria lines of a player or segment, as the model wrote them. */
function CriteriaLines({ criteria }: { criteria: Criteria }) {
  return (
    <dl className="criteria-lines" aria-label="Criteria">
      {CRITERIA_KEYS.map((k) => (
        <div key={k}>
          <dt>{CRITERIA_LABEL[k]}</dt>
          <dd>{criteria[k]}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * CHG-044: Clarify in two rounds. Round 1: pick one candidate to ask (the other is then not used).
 * Round 2, written from the first answer: one or two more, independent. The closing question apart.
 */
function ClarifyOptions(p: CurrentStepProps & { usingOwn: boolean; settled: Set<Suggestion>; rounds: NonNullable<ReturnType<typeof clarifyRounds<Suggestion>>> }) {
  const pairs = (list: [Suggestion, Suggestion][], label: string) => (
    <ul aria-label={label}>
      {list.flatMap(([question, fallback]) => [
        <SuggestionItem key={question.index} s={question} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} settled={p.settled.has(question)} settledLabel="not used" />,
        <SuggestionItem key={fallback.index} s={fallback} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal fallback="If no answer:" settled={p.settled.has(fallback)} settledLabel="not used" />,
      ])}
    </ul>
  );
  const { round1, round2, closing } = p.rounds;
  return (
    <>
      <h3 className="options-heading">Round 1: pick one to ask</h3>
      {pairs(round1, "Options")}
      {round2.length > 0 && (
        <>
          <h3 className="options-heading">Round 2: with what they just said</h3>
          <p className="hint small">Ask one, both or none.</p>
          {pairs(round2, "Round 2 options")}
        </>
      )}
      {round2.length === 0 && p.generating && <p className="hint">Writing round 2 from their answer…</p>}
      <div className="closing-question">
        <h3>To close</h3>
        <ul aria-label="To close">
          <SuggestionItem s={closing} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
        </ul>
      </div>
    </>
  );
}

/** CHG-039: the four parts of a story as chips: green when covered. Read-only. */
function StoryChips({ covered }: { covered: Record<StoryPart, boolean> }) {
  return (
    <span className="story-chips" aria-label="Story parts">
      {STORY_PARTS.map((part) => (
        <span key={part} className={`story-chip${covered[part] ? " covered" : ""}`}>
          {covered[part] ? "✓ " : ""}
          {STORY_PART_LABEL[part]}
        </span>
      ))}
    </span>
  );
}

/**
 * CHG-039: after the user's answer, which of the four parts their story covers (judged by the
 * model; the PM clicks a chip to correct it), and a follow-up for each missing part. A follow-up
 * goes into the own-question box; the PM asks only what they choose.
 */
function StoryPanel(p: CurrentStepProps) {
  const check = p.storyCheck;
  const missing = STORY_PARTS.filter((part) => !check?.parts[part].covered);
  return (
    <section className="story-panel" aria-label="The story so far">
      <h3>Their story so far</h3>
      {check?.pending && <p className="hint">Judging the story…</p>}
      {check?.error && (
        <div className="error" role="alert">
          <p>The story could not be judged: {check.error}</p>
          <button type="button" onClick={p.onJudgeStory} disabled={p.busy}>
            Retry
          </button>
        </div>
      )}
      <div className="story-chips" role="group" aria-label="Parts of their story">
        {STORY_PARTS.map((part) => {
          const covered = !!check?.parts[part].covered;
          return (
            <button
              key={part}
              type="button"
              className={`story-chip${covered ? " covered" : ""}`}
              aria-pressed={covered}
              disabled={p.busy}
              title={check?.parts[part].by === "pm" ? "Set by you" : "Judged by the model; click to correct"}
              onClick={() => p.onStoryPart(part, !covered)}
            >
              {covered ? "✓ " : ""}
              {STORY_PART_LABEL[part]}
            </button>
          );
        })}
      </div>
      {missing.length > 0 && (
        <>
          <p className="hint small">Ask only what is missing:</p>
          <ul aria-label="Follow-up questions" className="follow-ups">
            {missing.map((part) => {
              const question = check?.followUps[part] ?? STORY_FALLBACK_FOLLOW_UP[part];
              return (
                <li key={part}>
                  <span>{question}</span>{" "}
                  <button type="button" className="link" onClick={() => p.onOwnQuestion(question)}>
                    Ask this
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * CHG-029: Ecosystem. The players to pick one from; once one is chosen (or the PM writes their
 * own) the others are covered. CHG-033: no ratings; the model's pick, its runner-up and every
 * player's criteria behind "Why?". The question on which to serve first is apart.
 */
function PlayerOptions(p: CurrentStepProps & { usingOwn: boolean; players: Suggestion[]; question: Suggestion; settled: Set<Suggestion> }) {
  return (
    <>
      <h3 className="options-heading">Ecosystem players: pick one to serve first</h3>
      <ul aria-label="Options">
        {p.players.map((s) => (
          <SuggestionItem key={s.index} s={s} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal withPick settled={p.settled.has(s)} />
        ))}
      </ul>
      <div className="closing-question">
        <h3>Open question</h3>
        <ul aria-label="Open question">
          <SuggestionItem s={p.question} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
        </ul>
      </div>
    </>
  );
}

/**
 * CHG-029: Segments and target; one segment is the target and the round's user type, the others
 * wait for a later round. Segments another round chose are explored and cannot be picked again.
 * CHG-033: no ratings; the model's pick, its runner-up and every segment's criteria behind "Why?".
 * CHG-037: a matrix with labelled axes (rows: the first dimension, columns: the second), under one
 * sentence that names the player and the two dimensions; each cell is a segment to pick.
 */
function GridOptions(p: CurrentStepProps & { usingOwn: boolean; grid: NonNullable<ReturnType<typeof gridShape<Suggestion>>>; settled: Set<Suggestion> }) {
  const explored = (p.round?.explored ?? []).filter((g) => !(p.round?.group && sameGroup(g.text, p.round.group)));
  const isExplored = (s: Suggestion) => s.state !== "answered" && explored.some((g) => sameGroup(g.text, s.text));
  const { primary, secondary, cells } = p.grid;
  // CHG-037: the player the cut applies to: the step 6 card (its option, or what the PM wrote).
  const playerCard = chosenPlayerCard(p.cards);
  const player = (playerCard ? (playerCard.kind === "proposal" ? playerCard.asked : playerCard.answer) : "The player").trim().replace(/[.]$/, "");
  const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  const sentence = (
    <>
      {player}, cut by <strong>{lower(primary.dimension)}</strong> and <strong>{lower(secondary.dimension)}</strong>.
    </>
  );
  return (
    <>
      <h3 className="options-heading">Target segment: pick one</h3>
      {/* CHG-037: a matrix: the first dimension as rows, the second as columns, both axes labelled. */}
      <p className="cut-sentence" id="cut-sentence">
        {sentence}
      </p>
      <div className="matrix-scroll">
        <table className="segment-matrix" aria-label="Segments" aria-describedby="cut-sentence">
          <thead>
            <tr>
              <td colSpan={2} />
              <th scope="colgroup" colSpan={secondary.segments.length} className="axis axis-col">
                {secondary.dimension} →
              </th>
            </tr>
            <tr>
              <td colSpan={2} />
              {secondary.segments.map((segment) => (
                <th key={segment} scope="col" className="segment-head">
                  {segment}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cells.map((row, i) => (
              <tr key={primary.segments[i]}>
                {i === 0 && (
                  <th scope="rowgroup" rowSpan={cells.length} className="axis axis-row">
                    <span>{primary.dimension} →</span>
                  </th>
                )}
                <th scope="row" className="segment-head">
                  {primary.segments[i]}
                </th>
                {row.map((s) => (
                  <td key={s.index} className="segment-cell">
                    <ul aria-label={s.text}>
                      <SuggestionItem s={s} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal withPick noMeta settled={p.settled.has(s) || isExplored(s)} settledLabel={isExplored(s) ? "explored" : "later round"} />
                    </ul>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="closing-question">
        <h3>Open question</h3>
        <ul aria-label="Open question">
          <SuggestionItem s={p.grid.question} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
        </ul>
      </div>
    </>
  );
}

/**
 * CHG-029: Prioritize. One row per pain the user kept (letter, frequency, severity) for them to
 * confirm or correct, then the proposed top pain with the pains it improves too, then the question.
 */
function PrioritizeOptions(p: CurrentStepProps & { usingOwn: boolean; rows: Suggestion[]; top: Suggestion; question: Suggestion }) {
  return (
    <>
      <h3 className="options-heading">Frequency and severity</h3>
      <ul aria-label="Options" className="prioritize-rows">
        {p.rows.map((s) => (
          <SuggestionItem key={s.index} s={s} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal leading />
        ))}
      </ul>
      <h3 className="options-heading">Top pain</h3>
      <ul aria-label="Top pain">
        <SuggestionItem s={p.top} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal leading />
      </ul>
      <div className="closing-question">
        <h3>Open question</h3>
        <ul aria-label="Open question">
          <SuggestionItem s={p.question} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
        </ul>
      </div>
    </>
  );
}

/**
 * CHG-020: the four Rationale parts, labelled, all of them tickable; then the thesis, written on
 * request from the confirmed parts, flagged when they changed, and rewritten only on request.
 */
/**
 * CHG-025: User types. The groups to pick one from: those earlier rounds left for later first
 * ("Not explored yet"), then this round's. Once one is chosen, the others wait for a later
 * round. The groups explored in earlier rounds are listed apart and cannot be picked.
 */
function UserTypeOptions(p: CurrentStepProps & { usingOwn: boolean; groups: Suggestion[]; question: Suggestion; settled: Set<Suggestion> }) {
  const earlier = (p.step.suggestions ?? []).filter((s) => s.earlier);
  // Groups explored in earlier rounds; this round's own choice is not one of them.
  const explored = (p.round?.explored ?? []).filter((g) => !(p.round?.group && sameGroup(g.text, p.round.group)));
  // A group an earlier round explored cannot be picked again, even when offered again.
  const isExplored = (s: Suggestion) => s.state !== "answered" && explored.some((g) => sameGroup(g.text, s.text));
  const item = (s: Suggestion) => (
    <SuggestionItem key={s.index} s={s} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal settled={p.settled.has(s) || isExplored(s)} settledLabel={isExplored(s) ? "explored" : "later round"} />
  );
  return (
    <>
      <h3 className="options-heading">User type: pick the one that matters most now</h3>
      {earlier.length > 0 && (
        <>
          <h4 className="options-subheading">Not explored yet</h4>
          <ul aria-label="Not explored yet">{earlier.map(item)}</ul>
          <h4 className="options-subheading">More groups</h4>
        </>
      )}
      <ul aria-label="Options">{p.groups.map(item)}</ul>
      {explored.length > 0 && (
        <div className="explored">
          <h4 className="options-subheading">Explored</h4>
          <ul aria-label="Explored">
            {explored.map((g) => (
              <li key={g.text} className="hint">
                {groupLabel(g.text)}: {g.interviews === 1 ? "1 interview" : `${g.interviews} interviews`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="closing-question">
        <h3>Open question</h3>
        <ul aria-label="Open question">
          <SuggestionItem s={p.question} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
        </ul>
      </div>
    </>
  );
}

function RationaleOptions(p: CurrentStepProps & { usingOwn: boolean }) {
  const suggestions = p.step.suggestions ?? [];
  const parts = suggestions.filter((s) => s.part !== "thesis");
  const thesis = suggestions.find((s) => s.part === "thesis");
  // CHG-020 amendment: a part asked as a question shows its fallback under it.
  const grouped = rationaleShape(parts, "hypothesis");
  const settled = settledOptions(p.step.step, suggestions, "hypothesis");
  const label = p.thesis.pending ? "Writing the thesis…" : p.thesis.error ? "Try again" : thesis ? "Rewrite the thesis" : "Write the thesis";
  return (
    <>
      <ul aria-label="Options">
        {grouped
          ? grouped.flatMap((g) =>
              g.question
                ? [
                    <SuggestionItem key={g.question.index} s={g.question} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} badge={PART_LABEL[g.part as OptionPart]} badgeClass="part" settled={settled.has(g.question)} />,
                    <SuggestionItem key={g.proposal.index} s={g.proposal} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal fallback="If no answer:" settled={settled.has(g.proposal)} />,
                  ]
                : [<SuggestionItem key={g.proposal.index} s={g.proposal} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal badge={PART_LABEL[g.part as OptionPart]} badgeClass="part" />],
            )
          : parts.map((s) => (
              <SuggestionItem key={s.index} s={s} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal badge={s.part ? PART_LABEL[s.part] : undefined} badgeClass="part" />
            ))}
      </ul>
      <div className="closing-question thesis-section">
        <h3>Thesis</h3>
        {thesis && (
          <ul aria-label="Thesis">
            <SuggestionItem s={thesis} usingOwn={p.usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} asProposal badge="thesis" badgeClass="part" />
          </ul>
        )}
        {thesis?.stale && (
          <p className="banner-note warn" role="note">
            The parts changed since this was written.
          </p>
        )}
        {!thesis && !p.thesis.canWrite && <p className="hint small">Add at least one part, then write the thesis from what they confirmed.</p>}
        {p.thesis.error && !p.thesis.pending && <p className="error-text">{p.thesis.error}</p>}
        <button type="button" onClick={p.onWriteThesis} disabled={!p.thesis.canWrite || p.thesis.pending || p.busy}>
          {label}
        </button>
      </div>
    </>
  );
}

/** Block B: three open questions and an optional playback hypothesis (unchanged by CHG-006a). */
function QuestionsStep(p: CurrentStepProps) {
  const def = stepDef(p.step.step);
  const asking = p.step.suggestions?.find((s) => s.state === "asking");
  const usingOwn = p.ownQuestion.trim().length > 0;
  const youllAsk = usingOwn ? p.ownQuestion.trim() : asking?.text;
  const hypothesis = p.step.suggestions?.find((s) => s.kind === "hypothesis");

  return (
    <>
      <StepHeader step={p.step.step} userType={p.userType} />
      <p className="hint">{def.purpose}</p>

      <div className="suggestions">
        {p.generating && <p className="hint">Preparing suggestions…</p>}
        <SuggestionsError {...p} />
        {p.step.suggestions && (
          <ul aria-label="Suggested questions">
            {p.step.suggestions
              .filter((s) => s.kind === "question")
              .map((s) => (
                <SuggestionItem key={s.index} s={s} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
              ))}
          </ul>
        )}
        {hypothesis && (
          <div className="hypothesis">
            <h3>Hypothesis to confirm</h3>
            <ul aria-label="Hypothesis to confirm">
              <SuggestionItem s={hypothesis} usingOwn={usingOwn} onTick={p.onTick} onUnpick={p.onUnpick} />
            </ul>
          </div>
        )}
      </div>

      <label className="own-question">
        Or write your own question
        <input spellCheck value={p.ownQuestion} onChange={(e) => p.onOwnQuestion(e.target.value)} />
      </label>

      <div className="youll-ask" aria-live="polite">
        <strong>You'll ask:</strong> {youllAsk ?? <span className="hint">tick a suggestion or write your own question</span>}
      </div>

      <label className="answer">
        Their answer
        <textarea spellCheck value={p.answer} onChange={(e) => p.onAnswer(e.target.value)} rows={4} />
      </label>
      <button type="button" className="primary" onClick={p.onAdd} disabled={p.busy || !youllAsk || !p.answer.trim()}>
        Add answer
      </button>

      <StepNav {...p} />
    </>
  );
}

interface SuggestionItemProps {
  s: Suggestion;
  usingOwn: boolean;
  onTick(index: number): void;
  /** CHG-006a, Block A: a "hypothesis" suggestion is shown as a proposal with its reason. */
  asProposal?: boolean;
  /**
   * CHG-016/CHG-017: a proposal shown indented under its question as a fallback, with this label
   * ("If no answer:" in Clarify, "proposal" in Mission and vision).
   */
  fallback?: string;
  /** Another option of its question-with-fallbacks group already has a card: it cannot be ticked. */
  settled?: boolean;
  /** CHG-025: what a settled option says ("covered"; "later round" for a user type). */
  settledLabel?: string;
  /** CHG-019: Change my pick, offered on an answered option. */
  onUnpick?(index: number): void;
  /** CHG-019: a label shown before the text in place of "proposal" ("guardrail"), or on a question ("limit"). */
  badge?: string;
  /** CHG-020: the CSS class of the badge when it is not the badge itself ("part"). */
  badgeClass?: string;
  /** CHG-029: a Block B proposal: saying it can lead the user (owner's decision: shown, with this warning). */
  leading?: boolean;
  /** CHG-033, steps 6 and 7: the model's pick or runner-up chip, and its criteria behind "Why?". */
  withPick?: boolean;
  /** CHG-037: a matrix cell: its row and column already say its segments, so no meta line. */
  noMeta?: boolean;
}

function SuggestionItem({ s, usingOwn, onTick, onUnpick, asProposal = false, fallback, settled = false, settledLabel = "covered", badge, badgeClass, leading = false, withPick = false, noMeta = false }: SuggestionItemProps) {
  const [why, setWhy] = useState(false);
  const label = settled ? settledLabel : STATE_LABEL[s.state];
  const selected = !usingOwn && (s.state === "asking" || s.state === "ticked");
  const proposal = asProposal && s.kind === "hypothesis";
  return (
    <li className={`suggestion kind-${s.kind} state-${s.state}${fallback ? " fallback" : ""}${settled ? " settled" : ""}${selected ? " selected" : ""}${usingOwn ? " muted" : ""}${withPick ? " with-pick" : ""}${withPick && s.meta?.pick === "model" ? " model-pick" : ""}`}>
      <label>
        <input type="checkbox" checked={s.state !== "idle"} disabled={s.state === "answered" || settled} onChange={() => onTick(s.index)} />
        <span>
          {(proposal || s.tag || badge) && (
            <span className="option-head">
              {/* CHG-007: an opportunity or a step 10 question shows its tag; other proposals say "proposal". */}
              {s.tag ? (
                <span className={`tag tag-type tag-${s.tag}`}>{TAG_LABEL[s.tag]}</span>
              ) : (
                <span className={`tag tag-proposal${badge ? ` tag-${badgeClass ?? badge}` : ""}`}>{fallback || badge || "proposal"}</span>
              )}
              {withPick && s.meta?.pick === "model" && <span className="tag tag-model-pick">Model's pick</span>}
              {withPick && s.meta?.pick === "runner-up" && <span className="tag tag-runner-up">Runner-up</span>}
              {proposal && leading && (
                <span className="leading-warning" role="img" aria-label="Leads the user" title="Saying this can lead the user: ask the open question first, and let them correct it.">
                  ⚠️
                </span>
              )}
              {proposal && s.why && <span className="why">{s.why}</span>}
            </span>
          )}
          <span className="option-text">{s.text}</span>
          {s.quote && <span className="quote">“{s.quote}”</span>}
          {proposal && !noMeta && <CardMetaLine meta={s.meta} />}
          {/* CHG-039: a proposed story shows its four parts, each found in its text. */}
          {s.meta?.parts && <StoryChips covered={Object.fromEntries(STORY_PARTS.map((part) => [part, !!s.meta!.parts![part]])) as Record<StoryPart, boolean>} />}
        </span>
      </label>
      {withPick && s.meta?.criteria && (
        <div className="criteria">
          <button type="button" className="link" aria-expanded={why} onClick={() => setWhy(!why)}>
            Why?
          </button>
          {why && <CriteriaLines criteria={s.meta.criteria} />}
          {/* CHG-035: the pick's "Could be wrong if" lives in its "Why?" (no box under the options). */}
          {why && s.meta.pick === "model" && s.meta.wrongIf && (
            <dl className="criteria-lines">
              <div>
                <dt>Could be wrong if</dt>
                <dd>{s.meta.wrongIf}</dd>
              </div>
            </dl>
          )}
        </div>
      )}
      {label && <span className={`tag tag-${settled ? "settled" : s.state}`}>{label}</span>}
      {s.state === "answered" && onUnpick && (
        <button type="button" className="link change-pick" onClick={() => onUnpick(s.index)} title="Remove its card and pick again">
          Change
        </button>
      )}
    </li>
  );
}

interface TreeProps {
  view: SessionView;
  onEdit(card: Card, asked: string, answer: string, tag?: CardTag | null, meta?: OptionMeta | null): Promise<boolean>;
  onStillFine(card: Card): Promise<boolean>;
  onUndoSpelling(card: Card): Promise<boolean>;
  /** CHG-035: the bin on a card of the current step. */
  onRemove(card: Card): Promise<boolean>;
  /** CHG-050: go back to an earlier step of an open session. */
  onGoTo(step: number): Promise<void>;
  onRetryStory(): Promise<boolean>;
  onRefreshSummary(): Promise<boolean>;
  /** CHG-027: Use it, Keep mine or Undo on a card's grammar suggestion. */
  onGrammar(card: Card, field: "asked" | "answer", what: GrammarAction): Promise<boolean>;
}

/**
 * CHG-006b: the banner at the top of the tree. In Block A, the story so far (one line from the
 * cards said up to now). Once Block A is over, the closing summary to read back, flagged when a
 * Block A card changed since, and never rewritten without the PM asking.
 */
function TreeBanner({ view, onRetryStory, onRefreshSummary }: Pick<TreeProps, "view" | "onRetryStory" | "onRefreshSummary">) {
  const inBlockA = view.currentStep < FINISHED && stepDef(view.currentStep).block === "A";
  if (inBlockA) {
    const { text, updating, failed } = view.story;
    if (!text && !updating && !failed) return null;
    return (
      <section className="tree-banner" aria-label="Story so far">
        <p className="banner-head">
          Story so far{updating && <span className="hint small"> · updating…</span>}
        </p>
        {/* CHG-017: one line; the full story shows on hover or focus. */}
        {text ? (
          <p className="banner-text one-line" title={text} tabIndex={0}>
            {text}
          </p>
        ) : updating && <p className="hint small">Writing the first line…</p>}
        {failed && !updating && (
          <p className="banner-note">
            The story couldn't be updated.{" "}
            <button type="button" className="link" onClick={() => void onRetryStory()}>
              Retry
            </button>
          </p>
        )}
      </section>
    );
  }

  if (!view.cards.some((c) => stepDef(c.step).block === "A")) return null;
  return (
    <section className="tree-banner" aria-label="Block A in short">
      <p className="banner-head">Block A in short · read it back to the stakeholder</p>
      {view.summary && <p className={`banner-text${view.summary.stale ? " stale" : ""}`}>{view.summary.text}</p>}
      {view.summaryPending && <p className="hint small">Writing the Block A summary…</p>}
      {!view.summaryPending && view.summary?.stale && (
        <p className="banner-note warn">
          Block A changed since this was written.{" "}
          <button type="button" onClick={() => void onRefreshSummary()}>
            Refresh
          </button>
        </p>
      )}
      {!view.summaryPending && !view.summary && (
        <p className="banner-note">
          {view.summaryError && <span className="error-text">{view.summaryError} </span>}
          <button type="button" onClick={() => void onRefreshSummary()}>
            Write summary
          </button>
        </p>
      )}
    </section>
  );
}

function SessionTree({ view, onEdit, onStillFine, onUndoSpelling, onRemove, onRetryStory, onRefreshSummary, onGrammar, onGoTo }: TreeProps) {
  const open = view.session.mergeState === "open";
  // CHG-050: the earlier steps this session can go back to.
  // CHG-050 part 3: a closed session can go back too (a merged one has its merge undone, after a popup).
  const backOpts = { newRound: view.session.roundSessionId === view.session.id, board: view.board !== null };
  const backTo = new Set(open ? goBackTargets(view.currentStep, backOpts) : closedGoBackTargets(view.currentStep, backOpts));
  let blockBShown = false;
  return (
    <aside className="tree" aria-label="Session tree">
      <TreeBanner view={view} onRetryStory={onRetryStory} onRefreshSummary={onRefreshSummary} />
      {view.cards.length > 0 && (
        <p className="tree-counter" aria-label="Card counter">
          {view.counts.answered} answered
        </p>
      )}
      {STEPS.map((def) => {
        const state = view.steps[def.id];
        const cards = view.cards.filter((c) => c.step === def.id);
        // CHG-026: a retired step shows only in sessions that have cards there, read-only.
        // CHG-029: the note step is retired too; a note already kept still shows.
        const hasNote = def.id === NOTE_STEP && !!view.note?.text;
        if (def.retired && cards.length === 0 && !hasNote) return null;
        // CHG-028: stored step 7 is now the note; its old cards (Suspected pains) show apart, read-only.
        const earlier = def.id === NOTE_STEP && cards.length > 0;
        // CHG-029: Block B starts at the first Block B step shown (old sessions keep their earlier steps).
        const isFirstB = def.block === "B" && !blockBShown;
        if (isFirstB) blockBShown = true;
        return (
          <div key={def.id}>
            {(def.id === 0 || isFirstB) && <h3 className="block-title">Block {def.block}</h3>}
            <div className={`tree-step status-${state?.status ?? "pending"}${view.currentStep === def.id ? " is-current" : ""}`}>
              <div className="tree-step-name">
                {def.retired ? def.name : `${displayNumber(def.id)}. ${def.name}`}
                {def.retired ? (
                  <span className="tag" title="A step from before the stakeholder's note replaced it">
                    earlier format
                  </span>
                ) : (
                  state?.status === "skipped" && <span className="tag">skipped</span>
                )}
                {backTo.has(def.id) && (
                  <button type="button" className="link go-back" onClick={() => void onGoTo(def.id)} title="Move to this step; later steps keep their cards">
                    Go back to this step
                  </button>
                )}
              </div>
              {def.id === NOTE_STEP && view.note?.text && (
                <p className="note-box" aria-label="Stakeholder's note">
                  {view.note.text}
                </p>
              )}
              {earlier && (
                <div className="tree-step-name">
                  {EARLIER_STEP_7_NAME} <span className="tag">earlier format</span>
                </div>
              )}
              {cards.map((c) => (
                <TreeCard key={c.id} card={c} cardType={def.cardType} removable={open && view.currentStep === def.id} onEdit={onEdit} onStillFine={onStillFine} onUndoSpelling={onUndoSpelling} onRemove={onRemove} onGrammar={onGrammar} />
              ))}
            </div>
          </div>
        );
      })}
    </aside>
  );
}

interface TreeCardProps {
  card: Card;
  cardType: string;
  /** CHG-035: true for the cards of the step the session is on. */
  removable: boolean;
  onEdit: TreeProps["onEdit"];
  onRemove: TreeProps["onRemove"];
  onStillFine: TreeProps["onStillFine"];
  onUndoSpelling: TreeProps["onUndoSpelling"];
  onGrammar: TreeProps["onGrammar"];
}

function TreeCard({ card, cardType, removable, onEdit, onStillFine, onUndoSpelling, onRemove, onGrammar }: TreeCardProps) {
  const [editing, setEditing] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [asked, setAsked] = useState(card.asked);
  const [answer, setAnswer] = useState(card.answer);
  const [tag, setTag] = useState<CardTag | null>(card.tag);
  const [meta, setMeta] = useState<OptionMeta | null>(card.meta ?? null);
  const tagged = TAGGED_STEPS.includes(card.step);
  // CHG-029: the parts of a card the PM can correct with the person: a stage, frequency and severity, the top pain.
  const metaEditable = !!card.meta && [PAINS_STEP, PRIORITIZE_STEP].includes(card.step);

  const open = () => {
    setAsked(card.asked);
    setAnswer(card.answer);
    setTag(card.tag);
    setMeta(card.meta ?? null);
    setEditing(true);
  };

  if (editing) {
    return (
      <article className={`card card-${cardType} editing`} aria-label="Editing card">
        {/* CHG-018: a fallback's question is shown, not edited. */}
        {card.question && <p className="asked">Asked: {card.question}</p>}
        <label>
          {card.question ? "Proposed" : "Asked"}
          <input spellCheck value={asked} onChange={(e) => setAsked(e.target.value)} />
        </label>
        <label>
          Answer
          <textarea spellCheck value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3} />
        </label>
        {tagged && (
          <label>
            Type
            <select value={tag ?? ""} onChange={(e) => setTag((e.target.value || null) as CardTag | null)}>
              <option value="">none</option>
              {CARD_TAGS.map((t) => (
                <option key={t} value={t}>
                  {TAG_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
        )}
        {metaEditable && meta && <MetaEditor meta={meta} onChange={setMeta} />}
        <div className="row">
          <button
            type="button"
            className="primary"
            disabled={!asked.trim() || (card.kind !== "proposal" && !answer.trim())}
            onClick={async () => {
              const metaChanged = metaEditable && JSON.stringify(meta) !== JSON.stringify(card.meta ?? null);
              if (await onEdit(card, asked, answer, tagged && tag !== card.tag ? tag : undefined, metaChanged ? meta : undefined)) setEditing(false);
            }}
          >
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`card card-${card.tag === "idea" ? "idea" : cardType}${card.flagged ? " flagged" : ""}`}
    >
      <div className="card-head">
        <CardQuestionLine card={card} />
        {/* CHG-025: a card shared from an earlier round is read-only here; CHG-026: so is a card of a retired step. */}
        {/* CHG-035: icons, no words; the bin only on cards of the current step. */}
        {!card.copiedFrom && !stepDef(card.step).retired && card.step !== NOTE_STEP && (
          <span className="card-icons">
            <button type="button" className="icon" aria-label="Edit card" title="Edit card" onClick={open}>
              ✎
            </button>
            {removable && (
              <button type="button" className="icon" aria-label="Remove card" title="Remove card" onClick={() => void onRemove(card)}>
                🗑
              </button>
            )}
          </span>
        )}
      </div>
      {/* CHG-027: grammar suggestions for what the PM typed; nothing changes without their click. */}
      {card.grammar?.asked && <GrammarLine suggestion={card.grammar.asked} onAct={(what) => void onGrammar(card, "asked", what)} />}
      <CardAnswerLines card={card} />
      {card.grammar?.answer && <GrammarLine suggestion={card.grammar.answer} onAct={(what) => void onGrammar(card, "answer", what)} />}
      {card.quote && <p className="quote">From their words: “{card.quote}”</p>}
      <CardMetaLine meta={card.meta} />
      {card.tag && <span className={`tag tag-type tag-${card.tag}`}>{TAG_LABEL[card.tag]}</span>}
      <LimitTag card={card} />
      {CARD_TAG[cardType] && card.tag !== "idea" && <span className="tag tag-kind">{CARD_TAG[cardType]}</span>}
      {card.copiedFrom && (
        <span className="tag tag-shared" title="From an earlier round; the same for every round">
          shared
        </span>
      )}
      {card.editedAt && <span className="tag">edited</span>}
      {card.spelling === "pending" && <span className="hint small">checking spelling…</span>}
      {card.spelling === "fixed" && card.original && (
        <div className="spelling">
          <span className="tag">spelling fixed</span>
          <button type="button" className="link" onClick={() => setShowOriginal((v) => !v)}>
            {showOriginal ? "Hide original" : "Show original"}
          </button>
          <button type="button" className="link" onClick={() => void onUndoSpelling(card)}>
            Undo
          </button>
          {showOriginal && (
            <div className="original" aria-label="Original text">
              {card.original.asked !== card.asked && <p className="asked">Typed: {card.original.asked}</p>}
              {card.original.answer !== card.answer && <p>Typed: {card.original.answer}</p>}
            </div>
          )}
        </div>
      )}
      {card.flagged && (
        <div className="flag" role="note">
          check: earlier answer changed
          <button type="button" className="link" onClick={() => void onStillFine(card)}>
            Still fine
          </button>
        </div>
      )}
    </article>
  );
}

/**
 * CHG-029: corrects the structured part of a card with the person: a pain's stage, a row's frequency and severity, or the top pain's letter and what it covers.
 */
function MetaEditor({ meta, onChange }: { meta: OptionMeta; onChange(m: OptionMeta): void }) {
  if (meta.top) {
    return (
      <fieldset className="meta-editor">
        <legend>Top pain</legend>
        <label>
          Letter
          <input value={meta.letter ?? ""} onChange={(e) => onChange({ ...meta, letter: e.target.value.toUpperCase() })} />
        </label>
        <label>
          Also improves (letters)
          <input value={(meta.covers ?? []).join(", ")} onChange={(e) => onChange({ ...meta, covers: e.target.value.toUpperCase().split(/[\s,]+/).filter(Boolean) })} />
        </label>
      </fieldset>
    );
  }
  if (meta.frequency !== undefined || meta.severity !== undefined) {
    return (
      <fieldset className="meta-editor">
        <legend>Pain {meta.letter}</legend>
        <label>
          Frequency
          <input value={meta.frequency ?? ""} onChange={(e) => onChange({ ...meta, frequency: e.target.value })} />
        </label>
        <label>
          Severity
          <input value={meta.severity ?? ""} onChange={(e) => onChange({ ...meta, severity: e.target.value })} />
        </label>
      </fieldset>
    );
  }
  return (
    <fieldset className="meta-editor">
      <legend>Pain {meta.letter}</legend>
      <label>
        Stage
        <input value={meta.stage ?? ""} onChange={(e) => onChange({ ...meta, stage: e.target.value })} />
      </label>
    </fieldset>
  );
}

/**
 * CHG-050 part 3: going back to a step of a closed session. Says what reopens, which later merges
 * are undone too (named first), what leaves the tree and what becomes history; nothing changes
 * until Go back. Escape is Cancel.
 */
function UndoMergeDialog({ preview, busy, onConfirm, onCancel }: { preview: UndoMergePreview; busy: boolean; onConfirm(): void; onCancel(): void }) {
  const step = `step ${displayNumber(preview.step)}`;
  return (
    <div className="modal-backdrop" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="modal notice" role="dialog" aria-modal="true" aria-label="Go back to this step">
        <p>
          <strong>{preview.merged ? `Undo this merge and go back to ${step}?` : `Reopen this session at ${step}?`}</strong>
        </p>
        {preview.dependants.length > 0 && (
          <p className="warn">
            {preview.dependants.map((d) => d.person).join(", ")} {preview.dependants.length === 1 ? "was" : "were"} merged on top of this one: {preview.dependants.length === 1 ? "it goes" : "they go"} back to Waiting for merge, cards kept.
          </p>
        )}
        {preview.merged ? (
          <>
            <p className="small">Leaves the product tree{preview.nodes.length ? ":" : ": nothing (its cards only supported nodes that stay)."}</p>
            {preview.nodes.length > 0 && (
              <ul className="small">
                {preview.nodes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            )}
            {preview.sharedEvidence > 0 && <p className="hint small">Also {preview.sharedEvidence} quote{preview.sharedEvidence === 1 ? "" : "s"} on nodes that stay (other interviews support them).</p>}
            {preview.history.length > 0 && (
              <>
                <p className="small">Becomes history (kept, read-only, with today's date):</p>
                <ul className="small">
                  {preview.history.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </>
            )}
            <p className="hint small">The session's cards stay. This cannot be undone automatically: merging again redoes it.</p>
          </>
        ) : (
          <p className="hint small">Its merge review starts again when you merge it.</p>
        )}
        <div className="row">
          <button type="button" className="primary" autoFocus disabled={busy} onClick={onConfirm}>
            Go back
          </button>
          <button type="button" className="link" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * CHG-048: leaving a changed step whose later steps have answers: regenerate them or keep them.
 * A modal popup (owner, 2026-11-14): nothing else on the page can be used until the PM chooses;
 * Escape is Cancel.
 */
function LaterStepsDialog({ later, busy, onChoose, onCancel }: { later: LaterAnswers; busy: boolean; onChoose(later: LaterChoice): void; onCancel(): void }) {
  const nums = later.steps.map(displayNumber);
  const steps = nums.length === 0 ? "" : nums.length === 1 ? `Step ${nums[0]}` : `Steps ${nums.slice(0, -1).join(", ")} and ${nums.at(-1)}`;
  const what = [steps && `${steps} ${nums.length === 1 ? "has" : "have"} ${later.answers} answer${later.answers === 1 ? "" : "s"}`, later.board && "the interview board has stages and opportunities"].filter(Boolean).join("; ");
  return (
    <div className="modal-backdrop" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="modal notice" role="dialog" aria-modal="true" aria-label="Later steps may change">
        <p>
          <strong>Later steps may be affected.</strong> You changed this step, and later steps already have answers: {what}. Do you want to regenerate them?
        </p>
        <p className="hint small">
          Regenerate removes those answers{later.board ? " and empties the interview board" : ""} so each step is generated again. This cannot be undone. Keep leaves them as they are, flagged for review.
        </p>
        <div className="row">
          {/* Focused first; Escape cancels. */}
          <button type="button" className="primary" autoFocus disabled={busy} onClick={() => onChoose("regenerate")}>
            Regenerate the later steps
          </button>
          <button type="button" disabled={busy} onClick={() => onChoose("keep")}>
            Keep them
          </button>
          <button type="button" className="link" onClick={onCancel}>
            Cancel (stay here)
          </button>
        </div>
      </div>
    </div>
  );
}
