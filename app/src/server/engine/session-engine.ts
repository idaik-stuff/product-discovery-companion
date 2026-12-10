import { LEVELS, type Block, type Card, type CardKind, type CardTag, type GuideOption, type Notice, type OptionMeta, type ProviderInput, type SessionView, type StoryCheck } from "../../shared/types.ts";
import { ECOSYSTEM_STEP, FINISHED, FIRST_STEP_OF_BLOCK, goBackTargets, JOURNEY_STEP, LAST_BLOCK_A_STEP, LAST_STEP, MOMENTS_STEP, nextActiveStep, PAINS_STEP, painLetter, PRIORITIZE_STEP, PRODUCT_GOAL_STEP, previousActiveStep, STEP_10_TAGS, TAGGED_STEPS, TARGET_STEP, BUSINESS_GOAL_STEP, EVIDENCE_STEP, NO_DATA_OPTION, NO_DATA_WHY, RATIONALE_STEP, USER_TYPES_STEP, chosenPlayerCard, evidenceShape, noDataCardText, openClaims, chosenTargetCard, fallbackShape, isGuardrail, isSharedStep, ownGroupChosen, sameGroup, settledOptions, stepDef, CLARIFY_STEP, clarifyRounds, clarifyRound2Due, ownClarifyCard, PERSONA_STEP, STORY_PARTS, type StoryPart } from "../../shared/steps.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError, canCheckWriting, checkWritingWith } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { CardExtras, Store, StoredSuggestion } from "../storage/store.ts";
import { isGrammarOnlyChange, isSpellingOnlyChange } from "./spelling-guard.ts";
import { exploredGroups, groupOf, isNewRound, roundInfo, roundOf } from "./rounds.ts";
import { BoardEngine, cardTagOf } from "./board-engine.ts";
import { type BoardOp, finishBlocker } from "../../shared/board.ts";
import { type LaterChoice, hasLaterAnswers, laterAnswers, regenerable } from "../../shared/regenerate.ts";

export class EngineError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

export interface ProviderCallLog {
  provider: string;
  model: string;
  step: number;
  /**
   * "current" = the step the PM is on (CHG-021: the only step whose suggestions are made);
   * "spelling" = CHG-004 check; "story" and "summary" = CHG-006b story line and Block A closing summary.
   */
  purpose: "current" | "spelling" | "story" | "summary" | "merge" | "explore" | "describe" | "draft-mvp" | "suggest-assumptions" | "pre-mortem" | "find-evidence" | "suggest-tests" | "draft-intent" | "thesis" | "story-judge" | "board-journey" | "board-opportunities" | "board-classify" | "merge-pick" | "hmw" | "pick-ideas" | "critic" | "critical-pick" | "intent-md";
  durationMs: number;
  outcome: "ok" | "discarded" | ProviderError["code"];
}

export interface EngineOptions {
  timeoutMs?: number;
  /** Metadata only: never session content or secrets. */
  onProviderCall?: (log: ProviderCallLog) => void;
}

/**
 * Process rules live here, in code (design document, "Architecture"):
 * step order, entry block, shortlist states, what may go in the tree (an answer: CHG-032),
 * card edits with review flags,
 * Block B isolation. A step's suggestions are made only when it is the current step (CHG-021).
 */
export class SessionEngine {
  /** One generation per session step at a time; a newer request supersedes an older one. */
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly versions = new Map<string, number>();
  private readonly background = new Set<Promise<void>>();
  /** CHG-006b: sessions whose story line or summary is being written, and the last failures. */
  private readonly storyUpdating = new Set<string>();
  private readonly storyFailed = new Set<string>();
  private readonly summaryPending = new Set<string>();
  private readonly summaryErrors = new Map<string, string>();
  /** CHG-020: the thesis being written, and why the last attempt failed. */
  private readonly thesisPending = new Set<string>();
  private readonly thesisErrors = new Map<string, string>();
  /** CHG-039: the story interview's judgment being written, and why the last one failed. */
  private readonly storyJudgePending = new Set<string>();
  /** CHG-048: steps changed while later steps had answers, per session; asked about on Next. */
  private readonly changedSteps = new Map<string, Set<number>>();
  private readonly storyJudgeErrors = new Map<string, string>();
  private readonly timeoutMs: number;
  private closed = false;
  /** CHG-040a: the trio's interview board (steps 16 and 17). */
  readonly board: BoardEngine;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly options: EngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.board = new BoardEngine(store, registry, settings, {
      timeoutMs: this.timeoutMs,
      onProviderCall: options.onProviderCall,
      track: (job) => this.track(job),
      isClosed: () => this.closed,
      productGoal: (sessionId) => this.productGoal(sessionId),
    });
  }

  createSession(productId: string, person: string, trigger: string, entryBlock: Block): SessionView {
    if (!this.store.getProduct(productId)) throw new EngineError(404, "Product not found");
    if (!trigger.trim()) throw new EngineError(400, "The trigger prompt is required");
    if (!person.trim()) throw new EngineError(400, "The person's name is required");
    const session = this.store.tx(() =>
      this.store.createSession(productId, person.trim(), trigger.trim(), entryBlock, FIRST_STEP_OF_BLOCK[entryBlock]),
    );
    return this.view(session.id);
  }

  /**
   * CHG-025: "Another user type". A new round of the same product: steps 0 to 5 are copied from
   * the round this session belongs to (read-only, so the product goal is the same).
   * CHG-029: Ecosystem is shared too, and the new round opens at Segments and target with the same
   * grid, so another cell can be chosen. A round with no player yet opens at Ecosystem.
   */
  startRound(fromSessionId: string, person: string, trigger: string): SessionView {
    const from = this.requireSession(fromSessionId);
    const round = roundOf(from);
    if (!round || !this.store.getSession(round)) throw new EngineError(409, "This session has no round to start another one from");
    if (!trigger.trim()) throw new EngineError(400, "The trigger prompt is required");
    if (!person.trim()) throw new EngineError(400, "The person's name is required");
    const roundCards = this.store.listCards(round);
    const hasPlayer = chosenPlayerCard(roundCards) !== null;
    const shared = roundCards.filter((c) => isSharedStep(c.step) && (hasPlayer || c.step !== ECOSYSTEM_STEP));
    const firstStep = hasPlayer ? TARGET_STEP : ECOSYSTEM_STEP;
    const grid = hasPlayer ? this.store.getSuggestions(round, TARGET_STEP) : [];
    const say = this.store.getSay(round, TARGET_STEP);
    const session = this.store.tx(() => {
      const created = this.store.createSession(from.productId, person.trim(), trigger.trim(), "A", firstStep, "self");
      this.store.copyCards(created.id, shared);
      for (let step = 0; step < firstStep; step++) if (isSharedStep(step)) this.store.setStepStatus(created.id, step, "done");
      // CHG-029: the same grid, every cell open again; cells other rounds chose stay locked (explored).
      if (grid.length > 0 && say) {
        this.store.saveGuideStep(created.id, TARGET_STEP, say, grid.map((o) => ({ kind: o.kind === "hypothesis" ? "proposal" : "question", text: o.text, why: o.why, ...(o.meta ? { meta: o.meta } : {}) })));
      }
      return created;
    });
    return this.view(session.id);
  }

  /**
   * CHG-025: "Another user of this type". A new session that opens in Block B, in the same round,
   * so it carries the same user type.
   */
  nextInterview(fromSessionId: string, person: string, trigger: string): SessionView {
    const from = this.requireSession(fromSessionId);
    const round = roundOf(from);
    if (!round || !this.store.getSession(round)) throw new EngineError(409, "This session has no round to add an interview to");
    if (!trigger.trim()) throw new EngineError(400, "The trigger prompt is required");
    if (!person.trim()) throw new EngineError(400, "The person's name is required");
    const session = this.store.tx(() => this.store.createSession(from.productId, person.trim(), trigger.trim(), "B", FIRST_STEP_OF_BLOCK.B, round));
    return this.view(session.id);
  }

  view(sessionId: string, notice: Notice = null): SessionView {
    const s = this.requireSession(sessionId);
    const { currentStep, ...session } = s;
    const steps = this.store.listStepStates(sessionId);
    // CHG-027: each card with the grammar suggestions for what the PM typed in it.
    const cards = this.store.listCards(sessionId).map((c) => ({ ...c, grammar: { asked: this.store.spelling.grammar("card.asked", c.id), answer: this.store.spelling.grammar("card.answer", c.id) } }));
    const round = roundInfo(this.store, session);
    return {
      session,
      currentStep,
      steps,
      cards,
      notice,
      counts: { answered: cards.length },
      story: { text: this.store.getStory(sessionId), updating: this.storyUpdating.has(sessionId), failed: this.storyFailed.has(sessionId) },
      summary: this.store.getSummary(sessionId),
      summaryPending: this.summaryPending.has(sessionId),
      summaryError: this.summaryErrors.get(sessionId) ?? null,
      thesisPending: this.thesisPending.has(sessionId),
      thesisError: this.thesisErrors.get(sessionId) ?? null,
      storyCheck: this.storyCheckView(sessionId),
      laterChoiceDue: s.currentStep < FINISHED && this.laterChoiceDue(sessionId, s.currentStep),
      board: this.board.view(sessionId),
      round,
      userType: round?.group ?? (s.userTypeNodeId ? (this.store.tree.getNode(s.productId, s.userTypeNodeId)?.text ?? null) : null),
      note: roundOf(s) === s.id ? this.store.getNote(s.id) : null,
    };
  }

  /**
   * CHG-026, CHG-028: the stakeholder's note, at step 7 once a group is chosen: one paragraph with
   * what they think is going on for that group and how they would solve it. Empty keeps nothing.
   * A note, never evidence: no model, merge or tree ever receives it.
   */
  saveNote(sessionId: string, text: string): SessionView {
    const s = this.requireEditable(sessionId);
    if (roundOf(s) !== s.id) throw new EngineError(409, "The stakeholder's note is written in the session where the user type was chosen");
    const group = groupOf(this.store, s.id);
    if (!group) throw new EngineError(409, "Choose a user type at step 6 first");
    const paragraph = text.trim();
    // A save that does not change the text does nothing (CHG-028: the box saves on blur and on Next).
    if ((this.store.getNote(s.id)?.text ?? "") !== paragraph) this.store.tx(() => this.store.saveNote(s.id, { groupText: group, text: paragraph }));
    return this.view(sessionId);
  }

  /**
   * Makes sure the current step has its suggestions, three questions and an optional
   * hypothesis (generated once, then fixed: R2). CHG-021: no later step is prepared ahead.
   */
  async ensureSuggestions(sessionId: string): Promise<SessionView> {
    const { currentStep } = this.requireSession(sessionId);
    if (currentStep >= FINISHED) throw new EngineError(409, "The session is finished");
    // CHG-040a: the board's steps draft the board, not suggestions.
    if (this.onBoard(sessionId, currentStep)) {
      await this.board.ensure(sessionId, currentStep);
      return this.view(sessionId);
    }
    // CHG-028: the note step has no suggestions and makes no model call.
    const generates = stepDef(currentStep).mode !== "note";
    for (let attempt = 0; generates && attempt < 3 && !this.store.hasSuggestions(sessionId, currentStep); attempt++) {
      const pending = this.inFlight.get(this.key(sessionId, currentStep));
      if (pending) await pending;
      else await this.generate(sessionId, currentStep, "current");
      // A failed attempt leaves an error on the step: stop and show it.
      if (this.store.getStepError(sessionId, currentStep)) break;
    }
    // CHG-044: Clarify's second round, once the first answer is in; written once, like round 1.
    if (currentStep === CLARIFY_STEP && this.clarifyRound2Due(sessionId)) {
      const pending = this.inFlight.get(this.key(sessionId, currentStep));
      if (pending) await pending;
      else await this.generate(sessionId, currentStep, "current");
    }
    // CHG-006b: a session from before the story line gets one when a Block A step is opened.
    if (stepDef(currentStep).block === "A" && this.store.getStory(sessionId) === null && !this.storyUpdating.has(sessionId)) {
      this.startStory(sessionId);
    }
    return this.view(sessionId);
  }

  toggleTick(sessionId: string, index: number): SessionView {
    const step = this.requireCardStep(sessionId);
    this.store.tx(() => {
      const suggestions = this.store.getSuggestions(sessionId, step);
      const target = suggestions.find((s) => s.index === index);
      if (!target) throw new EngineError(404, "Suggestion not found");
      if (target.state === "answered") throw new EngineError(409, "This question was already answered");
      if (target.state === "idle" && settledOptions(step, suggestions, "hypothesis", ownGroupChosen(this.store.listCards(sessionId), step)).has(target)) {
        throw new EngineError(409, "Another option of this question already has a card");
      }
      // CHG-025: a user type another round already explored is listed apart; it cannot be picked again.
      // CHG-029: the same holds for a target segment (a cell of the grid).
      if (target.state === "idle" && (step === USER_TYPES_STEP || step === TARGET_STEP) && target.kind === "hypothesis" && this.exploredElsewhere(sessionId).some((g) => sameGroup(g.text, target.text))) {
        throw new EngineError(409, "This user type was explored in an earlier round");
      }
      if (target.state === "idle") {
        const nextOrder = Math.max(0, ...suggestions.map((s) => s.tickOrder ?? 0)) + 1;
        target.state = "ticked";
        target.tickOrder = nextOrder;
      } else {
        target.state = "idle";
        target.tickOrder = null;
      }
      this.saveShortlist(sessionId, step, suggestions);
    });
    return this.view(sessionId);
  }

  /**
   * CHG-034: who the PM talks to in Block B of a session that started in Block A. One free line;
   * it can be changed later. Never sent to a model.
   */
  setUserPerson(sessionId: string, person: string): SessionView {
    const s = this.requireSession(sessionId);
    if (s.entryBlock !== "A") throw new EngineError(400, "This session started with the user: its person is the user already");
    const text = person.trim();
    if (!text) throw new EngineError(400, "Write who you are talking to");
    this.store.setUserPerson(sessionId, text);
    return this.view(sessionId);
  }

  /** Adds one answer as one card (R1). An own question overrides the ticked ones (R5). */
  addAnswer(sessionId: string, answer: string, ownQuestion?: string): SessionView {
    const step = this.requireCardStep(sessionId);
    // CHG-034: in Block B of a session that started in Block A, the user must be named first.
    const s = this.requireSession(sessionId);
    if (s.entryBlock === "A" && stepDef(step).block === "B" && !s.userPerson) throw new EngineError(400, "Write who you are talking to first");
    const text = answer.trim();
    if (!text) throw new EngineError(400, "The answer is empty");
    const own = ownQuestion?.trim() ?? "";
    // CHG-035: an answer that is just the "Agreed" chip is not sent for a spelling check.
    const fields = { asked: own.length > 0, answer: !isAgreed(text) };
    const checkSpelling = this.spellingAvailable() && (fields.asked || fields.answer);
    const card = this.store.tx(() => {
      const suggestions = this.store.getSuggestions(sessionId, step);
      let added;
      if (own) {
        for (const s of suggestions) {
          if (s.state === "ticked" || s.state === "asking") {
            s.state = "idle";
            s.tickOrder = null;
          }
        }
        added = this.store.addCard(sessionId, step, own, text, "own", checkSpelling, ownKind(own), this.ownExtras(sessionId, step, ownKind(own)));
      } else {
        const asking = suggestions.find((s) => s.state === "asking");
        if (!asking) throw new EngineError(400, "Tick a suggested question or write your own question first");
        const asked = askedText(step, suggestions, asking);
        asking.state = "answered";
        releaseSettled(step, suggestions, ownGroupChosen(this.store.listCards(sessionId), step));
        added = this.store.addCard(sessionId, step, asked, text, "suggestion", checkSpelling, suggestionKind(asking), { ...extrasOf(step, asking), question: groupQuestion(step, suggestions, asking), suggestionIndex: asking.index, part: asking.part });
      }
      this.saveShortlist(sessionId, step, suggestions);
      return added;
    });
    this.markChanged(sessionId, step);
    this.thesisPartsChanged(sessionId, card);
    this.blockAChanged(sessionId, step);
    // The story line follows the new answer, once its spelling is checked (CHG-004).
    const after = () => this.storyAfterChange(sessionId, step);
    if (checkSpelling) this.fixSpellingThen(sessionId, card.id, fields, after);
    else after();
    return this.view(sessionId);
  }

  /**
   * Edits a card (CHG-003). A changed answer flags every card in a later step and
   * recalculates later suggestions that were not used; cards are never deleted.
   * CHG-032: every card keeps an answer; an edit cannot empty it.
   */
  editCard(sessionId: string, cardId: string, asked: string, answer: string, tag?: CardTag | null, meta?: OptionMeta | null): SessionView {
    const { currentStep } = this.requireEditable(sessionId);
    const card = this.store.getCard(sessionId, cardId);
    if (!card) throw new EngineError(404, "Card not found");
    if (card.copiedFrom) throw new EngineError(409, "This card is shared from an earlier round and cannot be changed here");
    // CHG-026: cards of a retired step (Suspected pains, Solution in mind) are kept as they were.
    // CHG-028: stored step 7 is now the note; its cards are old Suspected pains cards, kept as they were too.
    if (stepDef(card.step).retired || stepDef(card.step).mode === "note") throw new EngineError(409, "This card belongs to a step that is no longer used; it is kept as it was");
    const newAsked = asked.trim();
    const newAnswer = answer.trim();
    if (!newAnswer) throw new EngineError(400, "The answer is empty");
    if (!newAsked) throw new EngineError(400, "The question is empty");
    // CHG-007: only step 10 and step 12 cards carry a tag; it changes nothing else.
    if (tag !== undefined && !TAGGED_STEPS.includes(card.step)) throw new EngineError(400, "Only Journey moments and Opportunities cards have a tag");
    if (tag !== undefined && tag !== card.tag) this.store.setCardTag(sessionId, cardId, tag);
    // CHG-029: the rating, the stage, the frequency and severity, or the top pain, on the steps that have them.
    if (meta !== undefined) {
      const checked = checkCardMeta(card.step, meta);
      if (JSON.stringify(checked) !== JSON.stringify(card.meta ?? null)) {
        this.store.setCardMeta(sessionId, cardId, checked);
        this.store.flagCardsAfter(sessionId, card.step);
      }
    }
    if (newAsked === card.asked && newAnswer === card.answer) return this.view(sessionId);

    const answerChanged = newAnswer !== card.answer;
    const askedChanged = newAsked !== card.asked;
    // CHG-035: an answer that is just "Agreed" is not sent for a spelling check.
    const fields = { asked: askedChanged, answer: answerChanged && !isAgreed(newAnswer) };
    const checkSpelling = this.spellingAvailable() && (fields.asked || fields.answer);
    let currentRecalculated = false;
    this.store.tx(() => {
      this.store.updateCard(sessionId, cardId, newAsked, newAnswer, checkSpelling);
      if (!answerChanged) return;
      this.clarifyBeforeChange(sessionId, card, false);
      this.store.flagCardsAfter(sessionId, card.step);
      for (let step = card.step + 1; step <= LAST_STEP; step++) {
        const suggestions = this.store.getSuggestions(sessionId, step);
        if (suggestions.length === 0 || suggestions.some((s) => s.state === "answered")) continue;
        this.store.deleteSuggestions(sessionId, step);
        this.store.setStepError(sessionId, step, null);
        this.bumpVersion(sessionId, step); // discard any generation still running for the old answers
        if (step === currentStep) currentRecalculated = true;
      }
    });
    if (card.step === currentStep) this.markChanged(sessionId, card.step);
    this.thesisPartsChanged(sessionId, card);
    this.blockAChanged(sessionId, card.step);
    const after = () => this.storyAfterChange(sessionId, card.step);
    if (checkSpelling) this.fixSpellingThen(sessionId, cardId, fields, after);
    else after();
    return this.view(sessionId, currentRecalculated ? "suggestions-recalculated" : null);
  }

  /**
   * CHG-019: "Change my pick". Removes the card made from an answered option of the current step
   * and returns the option to unticked, so the options it covered unlock. Afterwards, as after an
   * edit that changes an answer: later cards are flagged and later unused suggestions redone.
   */
  unpick(sessionId: string, index: number): SessionView {
    const step = this.requireOpenStep(sessionId);
    this.store.tx(() => {
      const suggestions = this.store.getSuggestions(sessionId, step);
      const option = suggestions.find((s) => s.index === index);
      if (!option) throw new EngineError(404, "Suggestion not found");
      if (option.state !== "answered") throw new EngineError(409, "This option has no card to remove");
      const card = this.store.findCardOfSuggestion(sessionId, step, index, option.text);
      if (card && this.store.isCardSource(sessionId, card.id)) throw new EngineError(409, "Another card was built from this one");
      if (card) this.clarifyBeforeChange(sessionId, card, true);
      if (card) this.store.deleteCard(sessionId, card.id);
      if (card) this.thesisPartsChanged(sessionId, card);
      option.state = "idle";
      option.tickOrder = null;
      this.saveShortlist(sessionId, step, suggestions);
      this.afterCardRemoved(sessionId, step);
    });
    this.markChanged(sessionId, step);
    return this.storyAfterRemoval(sessionId, step);
  }

  /**
   * CHG-035: the bin on a card of the current step. A card made from an option goes the same way
   * as Change (CHG-019): the option is unticked and the options it covered unlock. A card the PM
   * wrote just goes. Cards of earlier steps, copied cards and cards of retired steps keep theirs.
   */
  removeCard(sessionId: string, cardId: string): SessionView {
    const step = this.requireOpenStep(sessionId);
    this.store.tx(() => {
      const card = this.store.getCard(sessionId, cardId);
      if (!card) throw new EngineError(404, "Card not found");
      if (card.copiedFrom) throw new EngineError(409, "This card is shared from an earlier round and cannot be removed here");
      if (stepDef(card.step).retired || stepDef(card.step).mode === "note") throw new EngineError(409, "This card belongs to a step that is no longer used; it is kept as it was");
      if (card.step !== step) throw new EngineError(409, "Only a card of the current step can be removed; edit this one instead");
      if (this.store.isCardSource(sessionId, card.id)) throw new EngineError(409, "Another card was built from this one");
      const suggestions = this.store.getSuggestions(sessionId, step);
      const option = card.source === "suggestion" ? suggestions.find((s) => s.state === "answered" && this.store.findCardOfSuggestion(sessionId, step, s.index, s.text)?.id === card.id) : undefined;
      this.clarifyBeforeChange(sessionId, card, true);
      this.store.deleteCard(sessionId, card.id);
      this.thesisPartsChanged(sessionId, card);
      if (option) {
        option.state = "idle";
        option.tickOrder = null;
        this.saveShortlist(sessionId, step, suggestions);
      }
      this.afterCardRemoved(sessionId, step);
    });
    this.markChanged(sessionId, step);
    return this.storyAfterRemoval(sessionId, step);
  }

  /** CHG-048: a card of this step was added, removed or changed while later steps have answers. */
  private markChanged(sessionId: string, step: number): void {
    if (!this.laterAnswersOf(sessionId, step)) return;
    const steps = this.changedSteps.get(sessionId) ?? new Set<number>();
    steps.add(step);
    this.changedSteps.set(sessionId, steps);
  }

  private laterAnswersOf(sessionId: string, step: number): boolean {
    return hasLaterAnswers(laterAnswers(this.store.listCards(sessionId), step, this.store.getBoard(sessionId)));
  }

  /** CHG-048: leaving a changed step whose later steps have answers needs the PM's choice first. */
  private laterChoiceDue(sessionId: string, step: number): boolean {
    return !!this.changedSteps.get(sessionId)?.has(step) && this.laterAnswersOf(sessionId, step);
  }

  /**
   * CHG-048: "Regenerate the later steps": their own cards and suggestions go and the interview
   * board is emptied, so each one is generated again when reached. Returns true when step 8 cards
   * went (the story is judged again).
   */
  private regenerateLater(sessionId: string, step: number): boolean {
    let story = false;
    for (const c of this.store.listCards(sessionId)) {
      if (c.step <= step || !regenerable(c)) continue;
      this.store.deleteCard(sessionId, c.id);
      this.thesisPartsChanged(sessionId, c);
      if (c.step === PERSONA_STEP) story = true;
    }
    for (let s = step + 1; s <= LAST_STEP; s++) {
      if (this.store.getSuggestions(sessionId, s).length === 0) continue;
      this.store.deleteSuggestions(sessionId, s);
      this.store.setStepError(sessionId, s, null);
      this.bumpVersion(sessionId, s);
    }
    this.board.reset(sessionId);
    return story;
  }

  /** CHG-019, CHG-035: after a card goes, later cards are flagged and later unused suggestions redone. */
  private afterCardRemoved(sessionId: string, step: number): void {
    this.store.flagCardsAfter(sessionId, step);
    for (let later = step + 1; later <= LAST_STEP; later++) {
      const laterSuggestions = this.store.getSuggestions(sessionId, later);
      if (laterSuggestions.length === 0 || laterSuggestions.some((s) => s.state === "answered")) continue;
      this.store.deleteSuggestions(sessionId, later);
      this.store.setStepError(sessionId, later, null);
      this.bumpVersion(sessionId, later);
    }
  }

  private storyAfterRemoval(sessionId: string, step: number): SessionView {
    this.blockAChanged(sessionId, step);
    if (stepDef(step).block === "A" && !this.blockAInput(sessionId)) this.store.clearStory(sessionId);
    else this.storyAfterChange(sessionId, step);
    return this.view(sessionId);
  }

  /**
   * CHG-020: writes (or rewrites) the Rationale thesis from the business goal and the step 3
   * cards only, and offers it as one more step 3 option. Waits for the result; a failure is
   * kept in `thesisError` and leaves the parts untouched.
   */
  async writeThesis(sessionId: string): Promise<SessionView> {
    const step = this.requireOpenStep(sessionId);
    if (step !== RATIONALE_STEP) throw new EngineError(409, "The thesis is written in the Rationale step");
    const input = this.thesisInput(sessionId);
    if (!input) throw new EngineError(400, "Add at least one part of the Rationale first");
    const key = `${sessionId}:thesis`;
    const version = this.bumpKey(key);
    this.thesisPending.add(sessionId);
    this.thesisErrors.delete(sessionId);
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      const provider = this.registry.get(providerId);
      const once = () => withTimeout(provider.writeThesis(input, callOptions), this.timeoutMs);
      let text: string;
      try {
        text = await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
        text = await once();
      }
      if (this.versions.get(key) !== version || !this.store.getSession(sessionId)) {
        outcome = "discarded";
      } else {
        this.store.saveThesis(sessionId, step, text, "Built from the parts they confirmed.");
      }
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The thesis could not be written.");
      outcome = e.code;
      if (this.versions.get(key) === version) this.thesisErrors.set(sessionId, e.message);
    } finally {
      if (this.versions.get(key) === version) this.thesisPending.delete(sessionId);
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step, purpose: "thesis", durationMs: Date.now() - started, outcome });
    }
    return this.view(sessionId);
  }

  /** CHG-039: the PM marks a part of the story as covered or not; their choice wins over the model's. */
  setStoryPart(sessionId: string, part: StoryPart, covered: boolean): SessionView {
    this.requireEditable(sessionId);
    if (!STORY_PARTS.includes(part)) throw new EngineError(400, "Unknown part of the story");
    const check = this.store.getStoryCheck(sessionId) ?? emptyStoryCheck();
    this.store.saveStoryCheck(sessionId, { ...check, parts: { ...check.parts, [part]: { covered, by: "pm" } } });
    return this.view(sessionId);
  }

  /** CHG-039: judges the story again (Retry); waits for the result. */
  async judgeStory(sessionId: string): Promise<SessionView> {
    this.requireEditable(sessionId);
    if (!this.store.listCards(sessionId).some((c) => c.step === PERSONA_STEP)) throw new EngineError(400, "Add the user's story first");
    await this.judgeStoryNow(sessionId);
    return this.view(sessionId);
  }

  /**
   * CHG-020: what the thesis is written from: the trigger, the business goal card(s) of step 2
   * (not its limits) and the step 3 cards other than an earlier thesis. Null without a step 3 card.
   */
  thesisInput(sessionId: string): ProviderInput | null {
    const s = this.requireSession(sessionId);
    const cards = this.store.listCards(sessionId);
    const parts = cards.filter((c) => c.step === RATIONALE_STEP && c.part !== "thesis");
    if (parts.length === 0) return null;
    const goals = cards.filter((c) => c.step === BUSINESS_GOAL_STEP && c.kind === "proposal" && !isGuardrail(c.asked));
    const def = stepDef(RATIONALE_STEP);
    return {
      trigger: s.trigger,
      block: "A",
      step: { id: def.id, name: def.name, purpose: def.purpose },
      previous: [...goals, ...parts].map((c) => ({ step: c.step, stepName: stepDef(c.step).name, asked: c.asked, answer: c.answer, kind: c.kind })),
      language: "en",
    };
  }

  /** CHG-020: a Rationale part card was added, edited or removed: an existing thesis is out of date. */
  private thesisPartsChanged(sessionId: string, card: { step: number; part: string | null }): void {
    if (card.step === RATIONALE_STEP && card.part !== "thesis") this.store.markThesisStale(sessionId, RATIONALE_STEP);
  }

  /**
   * CHG-006b: writes the story line again from the Block A cards (Retry in the banner).
   * Waits for the result; a failure leaves the last line and marks the story as failed.
   */
  async refreshStory(sessionId: string): Promise<SessionView> {
    this.requireSession(sessionId);
    if (!this.blockAInput(sessionId)) throw new EngineError(400, "Block A has no cards to tell a story from");
    await this.writeStory(sessionId);
    return this.view(sessionId);
  }

  /**
   * CHG-006b: writes or rewrites the Block A summary (Refresh and Write summary). Only once the
   * PM has left Block A, and only when Block A has cards.
   */
  async refreshSummary(sessionId: string): Promise<SessionView> {
    const { currentStep } = this.requireSession(sessionId);
    if (currentStep <= LAST_BLOCK_A_STEP) throw new EngineError(409, "The summary is written once Block A is over");
    if (!this.blockAInput(sessionId)) throw new EngineError(400, "Block A has no cards to sum up");
    await this.writeSummary(sessionId);
    return this.view(sessionId);
  }

  /** CHG-004: puts back exactly what the PM typed. */
  undoSpelling(sessionId: string, cardId: string): SessionView {
    this.requireSession(sessionId);
    const card = this.store.getCard(sessionId, cardId);
    if (!card) throw new EngineError(404, "Card not found");
    if (card.spelling !== "fixed") throw new EngineError(409, "This card has no spelling fix to undo");
    this.store.undoSpellingFix(sessionId, cardId);
    return this.view(sessionId);
  }

  /** Permanently deletes a session; background work for it is discarded. */
  deleteSession(sessionId: string): void {
    this.requireSession(sessionId);
    this.forget(sessionId);
    this.store.tx(() => this.store.deleteSession(sessionId));
  }

  /** Permanently deletes a product and all its sessions. */
  deleteProduct(productId: string): { sessions: number } {
    if (!this.store.getProduct(productId)) throw new EngineError(404, "Product not found");
    for (const s of this.store.listSessions(productId)) this.forget(s.id);
    return this.store.tx(() => this.store.deleteProduct(productId));
  }

  /** "Still fine": the PM checked a flagged card. */
  clearFlag(sessionId: string, cardId: string): SessionView {
    this.requireSession(sessionId);
    if (!this.store.getCard(sessionId, cardId)) throw new EngineError(404, "Card not found");
    this.store.clearFlag(sessionId, cardId);
    return this.view(sessionId);
  }

  next(sessionId: string, later?: LaterChoice): SessionView {
    return this.moveForward(sessionId, "done", later);
  }

  /** CHG-040a: one change the trio makes on the interview board. */
  applyBoard(sessionId: string, op: BoardOp): SessionView {
    const step = this.requireOpenStep(sessionId);
    if (!this.onBoard(sessionId, step)) throw new EngineError(409, "The interview board is at steps 9 and 10");
    this.board.apply(sessionId, step, op);
    return this.view(sessionId);
  }

  /**
   * CHG-040a: Finish this interview's board. The board becomes cards: stages (step 16), what the
   * user said in each stage (step 16, context), the ticked opportunities with their kind (step
   * 17), and their frequency and severity and the ★ top (step 18, never nodes). A pain left out
   * or a solution never becomes a card. The session is then finished, as at the end of Block B.
   */
  finishBoard(sessionId: string): SessionView {
    const step = this.requireOpenStep(sessionId);
    if (step !== PAINS_STEP || !this.board.has(sessionId)) throw new EngineError(409, "The board is finished at step 10");
    const board = this.store.getBoard(sessionId)!;
    const blocker = finishBlocker(board);
    if (blocker) throw new EngineError(409, blocker);
    this.store.tx(() => {
      for (const c of this.store.listCards(sessionId)) if (c.step >= JOURNEY_STEP && c.step <= PRIORITIZE_STEP) this.store.deleteCard(sessionId, c.id);
      const source = (by: "model" | "team") => (by === "team" ? "own" : "suggestion");
      const stageName = new Map(board.stages.map((st) => [st.id, st.name]));
      for (const st of board.stages) {
        this.store.addCard(sessionId, JOURNEY_STEP, st.name, "", source(st.by), false, "proposal", { meta: { board: true } });
        for (const f of board.facts.filter((x) => x.stageId === st.id)) {
          this.store.addCard(sessionId, JOURNEY_STEP, st.name, f.text, source(f.by), false, "question", { quote: f.text, meta: { board: true, fact: true, stage: st.name } });
        }
      }
      const ticked = board.opps.filter((o) => o.ticked && o.kind !== "solution" && stageName.has(o.stageId));
      for (const o of ticked) {
        this.store.addCard(sessionId, PAINS_STEP, o.text, "", source(o.by), false, "proposal", { tag: cardTagOf(o.kind), meta: { board: true, letter: o.letter, stage: stageName.get(o.stageId)! } });
      }
      for (const o of ticked) {
        if (!o.frequency || !o.severity) continue;
        this.store.addCard(sessionId, PRIORITIZE_STEP, o.text, "", "own", false, "proposal", { meta: { board: true, letter: o.letter, frequency: o.frequency, severity: o.severity } });
      }
      const top = ticked.find((o) => o.id === board.top!.oppId)!;
      const covers = ticked.filter((o) => board.top!.covers.includes(o.id)).map((o) => o.letter);
      this.store.addCard(sessionId, PRIORITIZE_STEP, top.text, "", "own", false, "proposal", { meta: { board: true, top: true, letter: top.letter, covers } });
      for (const s of [JOURNEY_STEP, PAINS_STEP, PRIORITIZE_STEP]) this.store.setStepStatus(sessionId, s, "done");
      this.store.markReached(sessionId, PRIORITIZE_STEP);
      this.board.setFinished(sessionId, true);
      this.store.setCurrentStep(sessionId, FINISHED);
    });
    return this.view(sessionId);
  }

  /** CHG-040a: the session's current step is one of the board's two screens. */
  private onBoard(sessionId: string, step: number): boolean {
    return (step === JOURNEY_STEP || step === PAINS_STEP) && this.board.has(sessionId);
  }

  /** CHG-040a: the round's product goal, as said (the ★ advice weighs impact on it). */
  private productGoal(sessionId: string): string | null {
    const goal = this.blockAContext(sessionId).filter((c) => c.step === PRODUCT_GOAL_STEP);
    const text = goal.map((c) => (c.kind === "proposal" && !c.answer.trim() ? c.asked : c.answer || c.asked)).join(" ").trim();
    return text || null;
  }

  skip(sessionId: string, later?: LaterChoice): SessionView {
    return this.moveForward(sessionId, "skipped", later);
  }

  previous(sessionId: string): SessionView {
    const s = this.requireEditable(sessionId);
    const { currentStep } = s;
    if (currentStep === 0) throw new EngineError(409, "Already at the first step");
    // CHG-026: retired steps are passed over.
    // CHG-040a: back from a finished board reopens it (its cards are written again on Finish).
    const target = currentStep >= FINISHED && this.board.has(sessionId) ? PAINS_STEP : (previousActiveStep(Math.min(currentStep, FINISHED)) ?? 0);
    return this.goTo(sessionId, target);
  }

  /**
   * CHG-050: go back to any earlier step of an open session (`goBackTargets`). The step left keeps
   * its cards; later steps keep theirs, and a change made there works as CHG-048 on Next step.
   * Going back from a finished board, or to a step before it, reopens the board: its cards are
   * written again on Finish (CHG-040a).
   */
  goTo(sessionId: string, target: number): SessionView {
    const s = this.requireEditable(sessionId);
    const { currentStep } = s;
    if (!Number.isInteger(target) || target < 0 || target > LAST_STEP) throw new EngineError(400, "Unknown step");
    if (target >= currentStep) throw new EngineError(409, "Only an earlier step can be gone back to");
    // CHG-025: a new round's shared steps (0 to 5, and Ecosystem since CHG-029) belong to the round it comes from.
    if (isNewRound(s) && isSharedStep(target)) throw new EngineError(409, "Steps 0 to 6 are shared with an earlier round");
    const hasBoard = this.board.has(sessionId);
    if (!goBackTargets(currentStep, { newRound: false, board: hasBoard }).includes(target)) throw new EngineError(409, "This step is not part of the flow");
    const reopenBoard = currentStep >= FINISHED && hasBoard;
    this.store.tx(() => {
      if (currentStep < FINISHED) {
        const hasCards = this.store.listCards(sessionId).some((c) => c.step === currentStep);
        if (!this.onBoard(sessionId, currentStep)) this.store.setStepStatus(sessionId, currentStep, hasCards ? "done" : "pending");
        else this.store.setStepStatus(sessionId, currentStep, "pending");
      }
      if (reopenBoard) {
        for (const c of this.store.listCards(sessionId)) if (c.step >= JOURNEY_STEP && c.step <= PRIORITIZE_STEP) this.store.deleteCard(sessionId, c.id);
        this.store.setStepStatus(sessionId, PRIORITIZE_STEP, "pending");
        this.board.setFinished(sessionId, false);
      }
      this.enterStep(sessionId, target);
    });
    return this.view(sessionId);
  }

  /**
   * The provider input: this session's trigger, step and cards only (R4), each with what the
   * PM said (question or proposal); the prompt shows each as question and answer (CHG-032). CHG-006a: a Block B step never receives a
   * Block A proposal card, nor any card of Suspected pains or Solution in mind (sessions from
   * before CHG-026), so users are never led to what the stakeholder believes. CHG-026: the
   * stakeholder's note is not a card, so no input ever holds it.
   */
  buildInput(sessionId: string, step: number): ProviderInput {
    const s = this.requireSession(sessionId);
    const def = stepDef(step);
    const cards = this.inputCards(sessionId, step);
    return {
      trigger: s.trigger,
      block: def.block,
      step: { id: def.id, name: def.name, purpose: def.purpose },
      previous: cards.map((c) => ({
        step: c.step,
        stepName: stepDef(c.step).name,
        asked: c.asked,
        answer: c.answer,
        kind: c.kind,
        ...(c.meta ? { meta: c.meta } : {}),
      })),
      language: "en",
    };
  }

  /**
   * The cards a step's provider input is built from, in order.
   * CHG-029: a Block B step receives the product goal, the chosen player and the target segment
   * (from the round, which may be another session), then this user's own Block B cards. Never an
   * unchosen Block A proposal, the story, the summary or the stakeholder's note.
   */
  private inputCards(sessionId: string, step: number): Card[] {
    const def = stepDef(step);
    const cards = this.store.listCards(sessionId);
    if (def.block === "A") return cards;
    return [...this.blockAContext(sessionId), ...cards.filter((c) => stepDef(c.step).block === "B" && !stepDef(c.step).retired && c.step < step)];
  }

  /** CHG-029: the product goal, the chosen player and the target segment of this session's round. */
  private blockAContext(sessionId: string): Card[] {
    const s = this.requireSession(sessionId);
    const from = roundOf(s) ?? s.id;
    const cards = this.store.getSession(from) ? this.store.listCards(from) : [];
    const goal = cards.filter((c) => c.step === PRODUCT_GOAL_STEP && (c.kind === "proposal" || c.answer.trim() !== ""));
    return [...goal, chosenPlayerCard(cards), chosenTargetCard(cards)].filter((c): c is Card => c !== null);
  }

  /**
   * CHG-006b: the input for the story line and the summary. The trigger and the Block A cards
   * only; the "current step" is the last Block A step with a card, never a step still to come.
   * Null when Block A has no cards.
   */
  blockAInput(sessionId: string): ProviderInput | null {
    const s = this.requireSession(sessionId);
    const cards = this.store.listCards(sessionId).filter((c) => stepDef(c.step).block === "A");
    if (cards.length === 0) return null;
    const def = stepDef(Math.max(...cards.map((c) => c.step)));
    return {
      trigger: s.trigger,
      block: "A",
      step: { id: def.id, name: def.name, purpose: def.purpose },
      previous: cards.map((c) => ({ step: c.step, stepName: stepDef(c.step).name, asked: c.asked, answer: c.answer, kind: c.kind })),
      language: "en",
    };
  }

  /** Resolves when no background preparation is running (tests, shutdown). */
  async settle(): Promise<void> {
    while (this.background.size > 0) await Promise.allSettled([...this.background]);
  }

  /** Stops starting new work and waits for running work; call before closing the store. */
  async close(): Promise<void> {
    this.closed = true;
    await this.settle();
  }

  private spellingAvailable(): boolean {
    try {
      return canCheckWriting(this.registry.get(this.settings.providerId()));
    } catch {
      return false;
    }
  }

  /**
   * CHG-004: checks the spelling of a card in the background, then runs `then`. Only spelling
   * fixes that pass the code safety check are applied; the typed text is kept. If the PM changed
   * the card meanwhile, or the session was deleted, the result is dropped.
   */
  private fixSpellingThen(sessionId: string, cardId: string, fields: { asked: boolean; answer: boolean }, then: () => void): void {
    if (this.closed) return;
    const job = this.fixSpelling(sessionId, cardId, fields)
      .catch(() => undefined)
      .then(() => {
        if (!this.closed && this.store.getSession(sessionId)) then();
      });
    this.background.add(job);
    void job.finally(() => this.background.delete(job));
  }

  private async fixSpelling(sessionId: string, cardId: string, fields: { asked: boolean; answer: boolean }): Promise<void> {
    const typed = this.store.getCard(sessionId, cardId);
    if (!typed) return;
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const provider = this.registry.get(providerId);
    const texts = [fields.asked ? typed.asked : null, fields.answer ? typed.answer : null];
    const toCheck = texts.filter((t): t is string => t !== null);
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      if (toCheck.length === 0 || !canCheckWriting(provider)) {
        this.store.setSpelling(sessionId, cardId, null);
        return;
      }
      const checked = await withTimeout(checkWritingWith(provider, toCheck, callOptions), this.timeoutMs);
      const next = { asked: typed.asked, answer: typed.answer };
      // CHG-027: a grammar suggestion for each text the PM typed, for the text as it will be stored.
      const grammar: { asked: ReturnType<typeof writingSuggestion>; answer: ReturnType<typeof writingSuggestion> } = { asked: null, answer: null };
      let k = 0;
      for (const field of ["asked", "answer"] as const) {
        if (!fields[field]) continue;
        const result = checked[k++];
        next[field] = this.safeFix(typed[field], result?.spelling);
        grammar[field] = writingSuggestion(next[field], result);
      }
      this.store.tx(() => {
        const now = this.store.getCard(sessionId, cardId);
        // Dropped if the PM changed the card while the check was running.
        if (!now || now.asked !== typed.asked || now.answer !== typed.answer || now.spelling !== "pending") {
          outcome = "discarded";
          return;
        }
        if (next.asked === typed.asked && next.answer === typed.answer) this.store.setSpelling(sessionId, cardId, null);
        else this.store.applySpellingFix(sessionId, cardId, next.asked, next.answer, { asked: typed.asked, answer: typed.answer });
        if (grammar.asked) this.store.spelling.suggestGrammar("card.asked", cardId, next.asked, grammar.asked.suggestion, grammar.asked.kind);
        if (grammar.answer) this.store.spelling.suggestGrammar("card.answer", cardId, next.answer, grammar.answer.suggestion, grammar.answer.kind);
      });
    } catch (err) {
      outcome = err instanceof ProviderError ? err.code : "unavailable";
      const now = this.store.getCard(sessionId, cardId);
      if (now?.spelling === "pending") this.store.setSpelling(sessionId, cardId, null);
    } finally {
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step: typed.step, purpose: "spelling", durationMs: Date.now() - started, outcome });
    }
  }

  /** The model's text if it only fixes spelling; otherwise exactly what was typed. */
  private safeFix(typed: string, candidate: string | undefined): string {
    const fixed = candidate?.trim();
    return fixed && isSpellingOnlyChange(typed, fixed) ? fixed : typed;
  }

  private generate(sessionId: string, step: number, purpose: ProviderCallLog["purpose"]): Promise<void> {
    const key = this.key(sessionId, step);
    const version = this.bumpVersion(sessionId, step);
    const run = this.callProvider(sessionId, step, purpose, version).finally(() => {
      if (this.inFlight.get(key) === run) this.inFlight.delete(key);
    });
    this.inFlight.set(key, run);
    return run;
  }

  private async callProvider(sessionId: string, step: number, purpose: ProviderCallLog["purpose"], version: number): Promise<void> {
    // CHG-044: Clarify's second round is appended to round 1, which never changes.
    const round2 = step === CLARIFY_STEP && this.store.hasSuggestions(sessionId, step) && this.clarifyRound2Due(sessionId);
    const input: ProviderInput = round2 ? { ...this.buildInput(sessionId, step), clarifyRound: 2 } : this.buildInput(sessionId, step);
    const sourceCards = this.inputCards(sessionId, step);
    // CHG-029: a step that builds on an earlier choice makes no provider call until it is there.
    const missing = missingFor(step, sourceCards);
    if (missing) {
      if (this.versions.get(this.key(sessionId, step)) === version) this.store.setStepError(sessionId, step, { code: "nothing-to-build", message: missing });
      return;
    }
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    const stale = () => this.closed || this.versions.get(this.key(sessionId, step)) !== version;
    try {
      const provider = this.registry.get(providerId);
      const mode = stepDef(step).mode;
      let draft: { questions: string[]; hypothesis: string | null } | { say: string; options: GuideOption[] };
      if (mode === "options") {
        // CHG-006a: an invalid Block A draft is retried once, silently; a second failure shows Retry.
        try {
          draft = await withTimeout(provider.guideStep(input, callOptions), this.timeoutMs);
        } catch (err) {
          if (!(err instanceof ProviderError && err.code === "invalid-output") || stale()) throw err;
          draft = await withTimeout(provider.guideStep(input, callOptions), this.timeoutMs);
        }
      } else {
        draft = await withTimeout(provider.suggest(input, callOptions), this.timeoutMs);
      }
      if (stale()) {
        outcome = "discarded";
        return;
      }
      if (round2 && "say" in draft) {
        this.store.tx(() => {
          if (!this.clarifyRound2Due(sessionId)) {
            outcome = "discarded";
            return;
          }
          this.store.appendGuideOptions(sessionId, step, draft.options.map((o) => ({ ...o, meta: { ...o.meta, round: 2 } })));
          this.store.setStepError(sessionId, step, null);
        });
        return;
      }
      this.store.tx(() => {
        const reached = this.store.isReached(sessionId, step);
        if (this.store.hasSuggestions(sessionId, step)) {
          // Suggestions of a reached step are fixed (R2); prepared ones may be replaced.
          if (reached) {
            outcome = "discarded";
            return;
          }
          this.store.deleteSuggestions(sessionId, step);
        }
        if ("say" in draft) {
          // CHG-007: source positions (1-based, in the input's card list) become card ids.
          let options = draft.options.map((o) => ({ ...o, sourceCardIds: (o.sources ?? []).map((n) => sourceCards[n - 1]!.id) }));
          // CHG-029: pains are lettered A, B, C… in the order given (journey order).
          if (step === PAINS_STEP) {
            let n = 0;
            options = options.map((o) => (o.kind === "proposal" ? { ...o, meta: { ...o.meta, letter: painLetter(n++) } } : o));
          }
          // CHG-031: Evidence today ends with one "no data" option, built in code.
          if (step === EVIDENCE_STEP) options = [...options, { kind: "proposal", text: NO_DATA_OPTION, why: NO_DATA_WHY, meta: { noData: true }, sourceCardIds: [] }];
          this.store.saveGuideStep(sessionId, step, draft.say, options);
        } else {
          this.store.saveSuggestions(sessionId, step, draft.questions, draft.hypothesis, step === MOMENTS_STEP ? STEP_10_TAGS : []);
        }
        this.store.setStepError(sessionId, step, null);
      });
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The suggestion provider failed unexpectedly.");
      outcome = e.code;
      if (!stale()) this.store.setStepError(sessionId, step, { code: e.code, message: e.message });
    } finally {
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step, purpose, durationMs: Date.now() - started, outcome });
    }
  }

  /** CHG-044: round 1 of Clarify is used and round 2 is not written yet. */
  private clarifyRound2Due(sessionId: string): boolean {
    return clarifyRound2Due(this.store.getSuggestions(sessionId, CLARIFY_STEP), ownClarifyCard(this.store.listCards(sessionId)), "hypothesis");
  }

  /**
   * CHG-044: before a step 0 card is removed or its answer changed. A round 2 card stands on the
   * round 1 answer, so removing a round 1 card is refused then (editing still works). With round 2
   * unused, the change drops round 2, to be written again from the next round 1 answer.
   */
  private clarifyBeforeChange(sessionId: string, card: Card, removing: boolean): void {
    if (card.step !== CLARIFY_STEP) return;
    const suggestions = this.store.getSuggestions(sessionId, CLARIFY_STEP);
    const rounds = clarifyRounds(suggestions, "hypothesis");
    if (!rounds || rounds.round2.length === 0) return;
    const round2Indices = new Set(rounds.round2.flat().map((o) => o.index));
    // A round 2 card, or the closing question's, changes nothing here.
    const apart = [...rounds.round2.flat(), rounds.closing].filter((o) => o.state === "answered");
    if (apart.some((o) => this.store.findCardOfSuggestion(sessionId, CLARIFY_STEP, o.index, o.text)?.id === card.id)) return;
    const round2Used = rounds.round2.some((pair) => pair.some((o) => o.state === "answered"));
    if (round2Used) {
      if (removing) throw new EngineError(409, "A round 2 question was built on this answer; edit it instead");
      return;
    }
    this.store.deleteSuggestionsWhere(sessionId, CLARIFY_STEP, [...round2Indices]);
    this.store.setStepError(sessionId, CLARIFY_STEP, null);
    this.bumpVersion(sessionId, CLARIFY_STEP); // discard a round 2 still being written
  }

  /** CHG-025: the user types other rounds of this product explored (none outside a round). */
  private exploredElsewhere(sessionId: string) {
    const s = this.requireSession(sessionId);
    const round = roundOf(s);
    return round ? exploredGroups(this.store, s.productId, round) : [];
  }

  /** CHG-029: what an own card carries: an own pain gets the next free letter, and the pain tag. */
  private ownExtras(sessionId: string, step: number, kind: CardKind): CardExtras {
    if (step !== PAINS_STEP || kind !== "proposal") return {};
    const used = new Set([...this.store.getSuggestions(sessionId, step).map((o) => o.meta?.letter), ...this.store.listCards(sessionId).map((c) => (c.step === step ? c.meta?.letter : undefined))]);
    let n = 0;
    while (used.has(painLetter(n))) n++;
    return { tag: "pain", meta: { letter: painLetter(n) } };
  }

  /** CHG-006b: a Block A card changed: an existing summary is now stale (never rewritten here). */
  private blockAChanged(sessionId: string, step: number): void {
    if (stepDef(step).block === "A") this.store.markSummaryStale(sessionId);
  }

  /** CHG-006b: after a Block A card changed (and its spelling was checked), the story is written again. */
  private storyAfterChange(sessionId: string, step: number): void {
    if (stepDef(step).block === "A") this.startStory(sessionId);
    // CHG-039: a step 8 card changed: the story told so far is judged again.
    if (step === PERSONA_STEP) this.startStoryJudge(sessionId);
  }

  private storyCheckView(sessionId: string): SessionView["storyCheck"] {
    const check = this.store.getStoryCheck(sessionId);
    const pending = this.storyJudgePending.has(sessionId);
    const error = this.storyJudgeErrors.get(sessionId) ?? null;
    if (!check && !pending && !error) return null;
    return { ...(check ?? emptyStoryCheck()), pending, error };
  }

  private startStoryJudge(sessionId: string): void {
    if (this.closed) return;
    if (!this.store.listCards(sessionId).some((c) => c.step === PERSONA_STEP)) {
      this.store.deleteStoryCheck(sessionId);
      this.storyJudgeErrors.delete(sessionId);
      return;
    }
    this.track(this.judgeStoryNow(sessionId));
  }

  /**
   * CHG-039: asks the model which of the four parts the step 8 cards cover, and for follow-ups.
   * Parts the PM set by hand keep their value. A judgment overtaken by a newer change is dropped.
   */
  private async judgeStoryNow(sessionId: string): Promise<void> {
    const key = `${sessionId}:judge`;
    const version = this.bumpKey(key);
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const provider = this.registry.get(providerId);
    if (!provider.judgeStory) return;
    // Only the step 8 cards (the story told so far), as question and answer (CHG-032).
    const base = this.buildInput(sessionId, PERSONA_STEP);
    const told = this.store.listCards(sessionId).filter((c) => c.step === PERSONA_STEP);
    const input: ProviderInput = { ...base, previous: told.map((c) => ({ step: c.step, stepName: stepDef(c.step).name, asked: c.asked, answer: c.answer, kind: c.kind })) };
    this.storyJudgePending.add(sessionId);
    this.storyJudgeErrors.delete(sessionId);
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      const once = () => withTimeout(provider.judgeStory!(input, callOptions), this.timeoutMs);
      let judged;
      try {
        judged = await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output") || this.versions.get(key) !== version) throw err;
        judged = await once();
      }
      if (this.closed || this.versions.get(key) !== version || !this.store.getSession(sessionId)) {
        outcome = "discarded";
        return;
      }
      const before = this.store.getStoryCheck(sessionId);
      const parts = { ...emptyStoryCheck().parts };
      for (const part of STORY_PARTS) parts[part] = before?.parts[part].by === "pm" ? before.parts[part] : { covered: judged.parts[part], by: "model" };
      this.store.saveStoryCheck(sessionId, { parts, followUps: judged.followUps });
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The story could not be judged.");
      outcome = e.code;
      if (this.versions.get(key) === version) this.storyJudgeErrors.set(sessionId, e.message);
    } finally {
      if (this.versions.get(key) === version) this.storyJudgePending.delete(sessionId);
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step: PERSONA_STEP, purpose: "story-judge", durationMs: Date.now() - started, outcome });
    }
  }

  private startStory(sessionId: string): void {
    if (this.closed || !this.blockAInput(sessionId)) return;
    this.track(this.writeStory(sessionId));
  }

  private track(job: Promise<void>): void {
    const safe = job.catch(() => undefined);
    this.background.add(safe);
    void safe.finally(() => this.background.delete(safe));
  }

  /** CHG-006b: one story call; a call overtaken by a newer change is dropped. */
  private async writeStory(sessionId: string): Promise<void> {
    const key = `${sessionId}:story`;
    const version = this.bumpKey(key);
    this.storyUpdating.add(sessionId);
    try {
      const text = await this.callReadBack(sessionId, key, version, "story");
      if (text === undefined) return;
      this.store.setStory(sessionId, text);
      this.storyFailed.delete(sessionId);
    } catch {
      if (this.versions.get(key) === version) this.storyFailed.add(sessionId);
    } finally {
      if (this.versions.get(key) === version) this.storyUpdating.delete(sessionId);
    }
  }

  /** CHG-006b: one summary call; a call overtaken by a newer Refresh is dropped. */
  private async writeSummary(sessionId: string): Promise<void> {
    const key = `${sessionId}:summary`;
    const version = this.bumpKey(key);
    this.summaryPending.add(sessionId);
    this.summaryErrors.delete(sessionId);
    try {
      const text = await this.callReadBack(sessionId, key, version, "summary");
      if (text === undefined) return;
      this.store.setSummary(sessionId, text);
    } catch (err) {
      if (this.versions.get(key) === version) {
        this.summaryErrors.set(sessionId, err instanceof ProviderError ? err.message : "The summary could not be written.");
      }
    } finally {
      if (this.versions.get(key) === version) this.summaryPending.delete(sessionId);
    }
  }

  /**
   * CHG-006b: calls tellStory or summarizeBlockA with the Block A input, retrying an invalid
   * output once, silently. Returns undefined when the result was superseded or the session is gone.
   */
  private async callReadBack(sessionId: string, key: string, version: number, purpose: "story" | "summary"): Promise<string | undefined> {
    const input = this.blockAInput(sessionId);
    if (!input) return undefined;
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    const stale = () => this.closed || this.versions.get(key) !== version || !this.store.getSession(sessionId);
    try {
      const provider = this.registry.get(providerId);
      const once = () => withTimeout(purpose === "story" ? provider.tellStory(input, callOptions) : provider.summarizeBlockA(input, callOptions), this.timeoutMs);
      let text: string;
      try {
        text = await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output") || stale()) throw err;
        text = await once();
      }
      if (stale()) {
        outcome = "discarded";
        return undefined;
      }
      return text;
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The provider failed unexpectedly.");
      outcome = e.code;
      throw e;
    } finally {
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step: input.step.id, purpose, durationMs: Date.now() - started, outcome });
    }
  }

  private moveForward(sessionId: string, leaveAs: "done" | "skipped", later?: LaterChoice): SessionView {
    const step = this.requireOpenStep(sessionId);
    // CHG-048: this step changed while later steps have answers: regenerate them or keep them.
    const due = this.laterChoiceDue(sessionId, step);
    if (due && !later) throw new EngineError(409, "This step changed and later steps have answers: choose to regenerate them or keep them");
    let laterJudge = false;
    // CHG-026: retired steps (7 and 8) are passed over; after User types comes Block B.
    // CHG-040a: the board has no step 11: past step 10 the session is finished (Finish writes
    // the board's cards; moving on without it leaves the board unfinished, with no cards).
    const next = step === PAINS_STEP && this.board.has(sessionId) ? FINISHED : nextActiveStep(step);
    this.store.tx(() => {
      // Ticked questions that weren't asked are dropped (R5).
      const suggestions = this.store.getSuggestions(sessionId, step);
      for (const s of suggestions) {
        if (s.state === "ticked" || s.state === "asking") {
          s.state = "idle";
          s.tickOrder = null;
        }
      }
      this.saveShortlist(sessionId, step, suggestions);
      if (due && later === "regenerate") laterJudge = this.regenerateLater(sessionId, step);
      else if (due) this.afterCardRemoved(sessionId, step); // keep: later cards flagged for review
      this.store.setStepStatus(sessionId, step, leaveAs);
      if (next <= LAST_STEP) this.enterStep(sessionId, next);
      else this.store.setCurrentStep(sessionId, FINISHED);
    });
    // CHG-006b: leaving the last Block A step writes the closing summary once, in the background.
    if (step === LAST_BLOCK_A_STEP && !this.closed && this.store.getSummary(sessionId) === null && !this.summaryPending.has(sessionId) && this.blockAInput(sessionId)) {
      this.track(this.writeSummary(sessionId));
    }
    if (due) this.changedSteps.get(sessionId)?.delete(step);
    if (laterJudge) this.startStoryJudge(sessionId);
    const enteredB = next <= LAST_STEP && stepDef(step).block === "A" && stepDef(next).block === "B";
    return this.view(sessionId, enteredB ? "entered-block-b" : null);
  }

  /**
   * From now on this step's suggestions are fixed; a failed generation is retried.
   * CHG-021: a step reached for the first time drops suggestions prepared ahead by an older
   * version (Coming up), so they are made now from every card in the session.
   */
  private enterStep(sessionId: string, step: number): void {
    if (!this.store.isReached(sessionId, step) && this.store.hasSuggestions(sessionId, step)) {
      this.store.deleteSuggestions(sessionId, step);
      this.bumpVersion(sessionId, step);
    }
    // CHG-040a: a session reaching step 9 without earlier step 9 to 11 cards gets the trio's board.
    if (step === JOURNEY_STEP) this.board.startIfNew(sessionId);
    this.store.setStepStatus(sessionId, step, "current");
    this.store.markReached(sessionId, step);
    if (!this.store.hasSuggestions(sessionId, step)) this.store.setStepError(sessionId, step, null);
    this.store.setCurrentStep(sessionId, step);
  }

  /** The first ticked, unanswered question is "asking now"; the others are "next". */
  private saveShortlist(sessionId: string, step: number, suggestions: StoredSuggestion[]): void {
    const open = suggestions
      .filter((s) => s.state === "ticked" || s.state === "asking")
      .sort((a, b) => (a.tickOrder ?? 0) - (b.tickOrder ?? 0));
    open.forEach((s, i) => (s.state = i === 0 ? "asking" : "ticked"));
    for (const s of suggestions) this.store.setSuggestionState(sessionId, step, s.index, s.state, s.tickOrder);
  }

  /** Makes any generation still running for this session be discarded. */
  private forget(sessionId: string): void {
    for (let step = 0; step <= LAST_STEP; step++) this.bumpVersion(sessionId, step);
    this.bumpKey(`${sessionId}:story`);
    this.bumpKey(`${sessionId}:summary`);
    this.storyUpdating.delete(sessionId);
    this.storyFailed.delete(sessionId);
    this.summaryPending.delete(sessionId);
    this.summaryErrors.delete(sessionId);
    this.board.forget(sessionId);
  }

  private key(sessionId: string, step: number): string {
    return `${sessionId}:${step}`;
  }

  private bumpVersion(sessionId: string, step: number): number {
    return this.bumpKey(this.key(sessionId, step));
  }

  private bumpKey(key: string): number {
    const version = (this.versions.get(key) ?? 0) + 1;
    this.versions.set(key, version);
    return version;
  }

  /** CHG-008a: a closed session (pending or merged) cannot change; a pending one can be reopened. */
  private requireEditable(sessionId: string) {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "open") throw new EngineError(409, "This session is closed. Reopen it to change it.");
    return s;
  }

  private requireSession(sessionId: string) {
    const s = this.store.getSession(sessionId);
    if (!s) throw new EngineError(404, "Session not found");
    return s;
  }

  /** CHG-028: the current step, when it takes answers (the note step takes only its note). */
  private requireCardStep(sessionId: string): number {
    const step = this.requireOpenStep(sessionId);
    if (stepDef(step).mode === "note") throw new EngineError(400, "This step takes the stakeholder's note, not answers");
    return step;
  }

  private requireOpenStep(sessionId: string): number {
    const { currentStep } = this.requireEditable(sessionId);
    if (currentStep >= FINISHED) throw new EngineError(409, "The session is finished");
    return currentStep;
  }
}

/**
 * CHG-027: the model's grammar suggestion for a text, kept only if it changes the text and passes
 * the code check (a grammar fix that cannot change the meaning). Null otherwise.
 */
/** CHG-039: no part judged yet: every part not covered, by the model. */
function emptyStoryCheck(): StoryCheck {
  const part = { covered: false, by: "model" as const };
  return { parts: { happened: { ...part }, steps: { ...part }, frictions: { ...part }, alternatives: { ...part } }, followUps: {} };
}

/** CHG-035: true when an answer is just the "Agreed" chip (any case, trimmed). */
export function isAgreed(text: string): boolean {
  return text.trim().toLowerCase() === "agreed";
}

/**
 * CHG-038: the one writing suggestion for a text: its English translation when the check gave one
 * that passes the code check (not empty, not the same text, no new line break, the same digits),
 * else its grammar suggestion. Null when there is neither.
 */
export function writingSuggestion(text: string, check: { grammar: string | null; translation?: string | null } | undefined): { suggestion: string; kind: "grammar" | "translation" } | null {
  const translation = translationSuggestion(text, check?.translation ?? null);
  if (translation) return { suggestion: translation, kind: "translation" };
  const grammar = grammarSuggestion(text, check?.grammar ?? null);
  return grammar ? { suggestion: grammar, kind: "grammar" } : null;
}

/** CHG-038: a translation is kept only when it is a real change that keeps the numbers and the lines. */
export function translationSuggestion(text: string, candidate: string | null): string | null {
  const translation = candidate?.trim();
  if (!translation || translation.toLowerCase() === text.trim().toLowerCase()) return null;
  if (/[\r\n]/.test(translation) && !/[\r\n]/.test(text)) return null;
  const digits = (t: string) => (t.match(/\d+/g) ?? []).join(" ");
  return digits(translation) === digits(text) ? translation : null;
}

export function grammarSuggestion(text: string, candidate: string | null): string | null {
  const suggestion = candidate?.trim();
  if (!suggestion || suggestion === text.trim()) return null;
  return isGrammarOnlyChange(text, suggestion) ? suggestion : null;
}

/** CHG-006a: a ticked proposal (stored as kind "hypothesis") becomes a proposal card. */
function suggestionKind(s: StoredSuggestion): CardKind {
  return s.kind === "hypothesis" ? "proposal" : "question";
}

/** CHG-007: a card added from a suggestion keeps its tag, quote and source cards. CHG-029: and its meta; a pain is tagged pain. */
function extrasOf(step: number, s: StoredSuggestion): CardExtras {
  return { tag: step === PAINS_STEP && s.kind === "hypothesis" ? "pain" : s.tag, quote: s.quote, sourceCardIds: s.sourceCardIds, meta: cardMeta(s.meta ?? null) };
}

/** CHG-033: the model's criteria, pick and runner-up stay on the option; a card keeps only the rest (a cell's segments). */
function cardMeta(meta: OptionMeta | null): OptionMeta | null {
  if (!meta) return null;
  // CHG-039: a story's four excerpts stay on the option too.
  const { criteria: _criteria, pick: _pick, wrongIf: _wrongIf, parts: _parts, ...rest } = meta;
  return Object.keys(rest).length > 0 ? rest : null;
}

/**
 * CHG-029: why a step cannot be drafted yet (no provider call), or null: Segments and target
 * needs the chosen player, Pain points the user's stages, Prioritize the user's pains.
 */
export function missingFor(step: number, cards: readonly Card[]): string | null {
  if (step === TARGET_STEP && !chosenPlayerCard(cards)) return "Choose an ecosystem player at step 6 first: the segments cut that player.";
  if (step === PAINS_STEP && !cards.some((c) => c.step === JOURNEY_STEP && c.kind === "proposal")) return "No journey stages yet: confirm the user's stages at step 9 first.";
  if (step === PRIORITIZE_STEP && !cards.some((c) => c.step === PAINS_STEP && c.kind === "proposal" && c.meta?.letter)) return "No pain points yet: confirm the user's pains at step 10 first.";
  return null;
}

/**
 * CHG-029: checks what the PM sets on a card: a stage (pains), the
 * frequency and severity (Prioritize rows), or the top pain (its letter and the pains it covers).
 */
export function checkCardMeta(step: number, meta: OptionMeta | null): OptionMeta | null {
  if (meta === null) return null;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (step === PAINS_STEP) {
    if (!text(meta.letter)) throw new EngineError(400, "A pain keeps its letter");
    return { letter: text(meta.letter), ...(text(meta.stage) ? { stage: text(meta.stage) } : {}) };
  }
  if (step === PRIORITIZE_STEP) {
    const letter = text(meta.letter);
    if (!letter) throw new EngineError(400, "A row or the top pain keeps a pain letter");
    if (meta.top) return { top: true, letter, covers: (meta.covers ?? []).map(text).filter((l) => l && l !== letter) };
    if (!text(meta.frequency) || !text(meta.severity)) throw new EngineError(400, "A row needs its frequency and severity");
    return { letter, frequency: text(meta.frequency), severity: text(meta.severity) };
  }
  throw new EngineError(400, "This card has no stage, frequency or severity");
}

/** CHG-006a: an own text is a question when it ends with a question mark, otherwise a statement. */
function ownKind(text: string): CardKind {
  return text.trim().endsWith("?") ? "question" : "proposal";
}


function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No suggestions after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** The other options of a group that now has a card leave the shortlist (they can no longer be asked). */
function releaseSettled(step: number, suggestions: StoredSuggestion[], ownGroup = false): void {
  for (const s of settledOptions(step, suggestions, "hypothesis", ownGroup)) {
    s.state = "idle";
    s.tickOrder = null;
  }
}

/** CHG-031: what the card says: the option's text, or for the "no data" option the claims still open. */
function askedText(step: number, suggestions: StoredSuggestion[], option: StoredSuggestion): string {
  if (step !== EVIDENCE_STEP || !option.meta?.noData) return option.text;
  const shape = evidenceShape(suggestions, "hypothesis");
  if (!shape) return option.text;
  const claims = openClaims(shape.questions);
  if (claims.length === 0) throw new EngineError(409, "Every claim already has an answer");
  return noDataCardText(claims);
}

/** CHG-018: when the option is a fallback, the question of its group; null otherwise. */
function groupQuestion(step: number, suggestions: StoredSuggestion[], option: StoredSuggestion): string | null {
  return fallbackShape(step, suggestions, "hypothesis")?.groups.find((g) => g.fallbacks.includes(option))?.question.text ?? null;
}
