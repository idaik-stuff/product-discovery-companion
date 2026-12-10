import { randomUUID } from "node:crypto";
import {
  type BoardCallState,
  type BoardOp,
  type BoardOpp,
  type BoardView,
  type InterviewBoard,
  type OppKind,
  FREQUENCIES,
  SEVERITIES,
  TEAM_KINDS,
  emptyBoard,
  factInStory,
  storyWords,
} from "../../shared/board.ts";
import type { Card, ProviderInput } from "../../shared/types.ts";
import { JOURNEY_STEP, PAINS_STEP, PERSONA_STEP, painLetter, stepDef } from "../../shared/steps.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { type BoardOppsInput, ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";

export interface BoardEngineContext {
  timeoutMs: number;
  onProviderCall?: (log: ProviderCallLog) => void;
  /** Runs a background job the session engine waits for in settle(). */
  track(job: Promise<void>): void;
  isClosed(): boolean;
  /** The round's product goal, as said, or null. */
  productGoal(sessionId: string): string | null;
}

/**
 * CHG-040a: the trio's interview board. The board is one JSON document per session; the model
 * drafts the journey (step 16) and the opportunities (needs, pains, desires) with its advice
 * (step 17), each once; the trio changes everything; an opportunity the trio types is checked and
 * classified by the model. Only
 * on Finish is the board turned into step 16 to 18 cards (the session engine does that).
 */
export class BoardEngine {
  private readonly versions = new Map<string, number>();
  private readonly journey = new Map<string, BoardCallState>();
  private readonly draft = new Map<string, BoardCallState>();
  private readonly classify = new Map<string, Map<string, BoardCallState>>();

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly ctx: BoardEngineContext,
  ) {}

  /** A session uses the board when it reaches step 9 with no step 16 to 18 cards from before. */
  startIfNew(sessionId: string): void {
    if (this.store.getBoard(sessionId)) return;
    const old = this.store.listCards(sessionId).some((c) => c.step >= JOURNEY_STEP && c.step <= JOURNEY_STEP + 2);
    if (!old) this.store.saveBoard(sessionId, emptyBoard());
  }

  has(sessionId: string): boolean {
    return this.store.getBoard(sessionId) !== null;
  }

  view(sessionId: string): BoardView | null {
    const board = this.store.getBoard(sessionId);
    if (!board) return null;
    const answers = storyWords(this.storyCards(sessionId));
    const idle: BoardCallState = { pending: false, error: null };
    return {
      ...board,
      facts: board.facts.map((f) => ({ ...f, inStory: factInStory(f.text, answers) })),
      journey: this.journey.get(sessionId) ?? idle,
      draft: this.draft.get(sessionId) ?? idle,
      classify: Object.fromEntries(this.classify.get(sessionId) ?? []),
    };
  }

  /** Drafts what the current board step is missing (once), and waits for it. */
  async ensure(sessionId: string, step: number): Promise<void> {
    const board = this.store.getBoard(sessionId);
    if (!board || board.finished) return;
    if (step === JOURNEY_STEP && !board.journeyDrafted && !this.journey.get(sessionId)?.pending) await this.draftJourney(sessionId);
    if (step === PAINS_STEP && !board.oppsDrafted && !this.draft.get(sessionId)?.pending) await this.draftOpps(sessionId);
  }

  /** CHG-048: the board starts over (Regenerate the later steps): emptied, drafted again at step 9. */
  reset(sessionId: string): void {
    if (!this.store.getBoard(sessionId)) return;
    this.forget(sessionId);
    this.store.saveBoard(sessionId, emptyBoard());
  }

  forget(sessionId: string): void {
    for (const key of [...this.versions.keys()]) if (key.startsWith(`${sessionId}:`)) this.bump(key);
    this.journey.delete(sessionId);
    this.draft.delete(sessionId);
    this.classify.delete(sessionId);
  }

  /** Applies one change the trio made. `step` is the session's current step. */
  apply(sessionId: string, step: number, op: BoardOp): void {
    const board = this.require(sessionId);
    if (board.finished) throw new EngineError(409, "This board is finished. Go back to change it.");
    const onJourney = op.op.endsWith("Stage") || op.op.endsWith("Fact");
    if (onJourney && step !== JOURNEY_STEP && step !== PAINS_STEP) throw new EngineError(409, "The board is not open");
    if (!onJourney && step !== PAINS_STEP) throw new EngineError(409, "Opportunities are set at step 10");
    const text = (t: string) => {
      const v = t.trim();
      if (!v) throw new EngineError(400, "Write something first");
      return v;
    };
    let classifyId: string | null = null;
    switch (op.op) {
      case "addStage":
        board.stages.push({ id: randomUUID(), name: text(op.name), by: "team" });
        break;
      case "renameStage":
        Object.assign(this.stage(board, op.stageId), { name: text(op.name), by: "team" });
        break;
      case "moveStage": {
        const i = board.stages.findIndex((s) => s.id === op.stageId);
        const j = i + op.by;
        if (i < 0) throw new EngineError(404, "Stage not found");
        if (j < 0 || j >= board.stages.length) throw new EngineError(409, "The stage is already at that end");
        const [moved] = board.stages.splice(i, 1);
        board.stages.splice(j, 0, { ...moved!, by: "team" });
        break;
      }
      case "removeStage": {
        this.stage(board, op.stageId);
        if (board.stages.length === 1) throw new EngineError(409, "The journey needs at least one stage");
        board.stages = board.stages.filter((s) => s.id !== op.stageId);
        board.facts = board.facts.filter((f) => f.stageId !== op.stageId);
        const gone = new Set(board.opps.filter((o) => o.stageId === op.stageId).map((o) => o.id));
        board.opps = board.opps.filter((o) => !gone.has(o.id));
        this.dropFromTop(board, gone);
        break;
      }
      case "addFact":
        this.stage(board, op.stageId);
        board.facts.push({ id: randomUUID(), stageId: op.stageId, text: text(op.text), by: "team" });
        break;
      case "editFact":
        Object.assign(this.fact(board, op.factId), { text: text(op.text), by: "team" });
        break;
      case "moveFact":
        this.stage(board, op.stageId);
        Object.assign(this.fact(board, op.factId), { stageId: op.stageId, by: "team" });
        break;
      case "removeFact":
        this.fact(board, op.factId);
        board.facts = board.facts.filter((f) => f.id !== op.factId);
        break;
      case "tick": {
        const opp = this.opp(board, op.oppId);
        if (op.ticked && opp.kind === "solution") throw new EngineError(409, "A solution cannot be ticked: reword it as the need behind it");
        opp.ticked = op.ticked;
        if (!op.ticked) this.dropFromTop(board, new Set([opp.id]));
        break;
      }
      case "addOpp": {
        this.stage(board, op.stageId);
        const opp: BoardOpp = {
          id: randomUUID(),
          stageId: op.stageId,
          text: text(op.text),
          letter: this.nextLetter(board),
          added: true,
          by: "team",
          kind: null,
          kindBy: "model",
          kindWhy: null,
          ticked: true,
          frequency: null,
          frequencyWhy: null,
          frequencyBy: "team",
          severity: null,
          severityWhy: null,
          severityBy: "team",
          modelTick: false,
        };
        board.opps.push(opp);
        classifyId = opp.id;
        break;
      }
      case "editOpp": {
        const opp = this.opp(board, op.oppId);
        opp.text = text(op.text);
        opp.by = "team";
        if (opp.kindBy !== "team" && opp.added) {
          opp.kind = null;
          opp.kindWhy = null;
          classifyId = opp.id;
        }
        break;
      }
      case "setKind": {
        const opp = this.opp(board, op.oppId);
        if (!(TEAM_KINDS as readonly string[]).includes(op.kind)) throw new EngineError(400, "Choose need, pain or desire");
        if (opp.kind === "solution") throw new EngineError(409, "A solution cannot be changed by hand: reword it as the need behind it");
        opp.kind = op.kind;
        opp.kindBy = "team";
        this.bump(this.classifyKey(sessionId, opp.id)); // a classification still running is dropped
        this.setClassify(sessionId, opp.id, null);
        break;
      }
      case "classify": {
        const opp = this.opp(board, op.oppId);
        if (!opp.added) throw new EngineError(409, "Only the trio's own opportunities are classified");
        classifyId = opp.id;
        break;
      }
      case "setFrequency": {
        if (!(FREQUENCIES as readonly string[]).includes(op.value)) throw new EngineError(400, "Unknown frequency");
        Object.assign(this.opp(board, op.oppId), { frequency: op.value, frequencyBy: "team" });
        break;
      }
      case "setSeverity": {
        if (!(SEVERITIES as readonly string[]).includes(op.value)) throw new EngineError(400, "Unknown severity");
        Object.assign(this.opp(board, op.oppId), { severity: op.value, severityBy: "team" });
        break;
      }
      case "removeOpp": {
        const opp = this.opp(board, op.oppId);
        if (!opp.added) throw new EngineError(409, "Leave a proposal unticked instead");
        board.opps = board.opps.filter((o) => o.id !== opp.id);
        this.dropFromTop(board, new Set([opp.id]));
        this.bump(this.classifyKey(sessionId, opp.id));
        this.classify.get(sessionId)?.delete(opp.id);
        break;
      }
      case "setTop": {
        if (op.oppId === null) {
          board.top = null;
          break;
        }
        const top = this.opp(board, op.oppId);
        if (!top.ticked || top.kind === "solution") throw new EngineError(409, "The ★ top is one of the ticked needs, pains or desires");
        const covers = [...new Set(op.covers)].filter((id) => id !== top.id);
        for (const id of covers) {
          const o = this.opp(board, id);
          if (!o.ticked || o.kind === "solution") throw new EngineError(409, "The ★ top can only also improve ticked opportunities");
        }
        board.top = { oppId: top.id, covers };
        break;
      }
      default:
        throw new EngineError(400, "Unknown board change");
    }
    this.store.saveBoard(sessionId, board);
    if (classifyId) this.startClassify(sessionId, classifyId);
  }

  /** Marks the board finished or open again (the session engine writes or removes its cards). */
  setFinished(sessionId: string, finished: boolean): InterviewBoard {
    const board = this.require(sessionId);
    board.finished = finished;
    this.store.saveBoard(sessionId, board);
    return board;
  }

  // Drafts

  private async draftJourney(sessionId: string): Promise<void> {
    const key = `${sessionId}:journey`;
    const version = this.bump(key);
    const provider = this.registry.get(this.settings.providerId());
    if (!provider.draftJourney) {
      this.journey.set(sessionId, { pending: false, error: "This provider cannot draft the journey: add the stages yourself." });
      return;
    }
    const told = this.storyCards(sessionId);
    if (!told.some((c) => c.answer.trim())) {
      this.journey.set(sessionId, { pending: false, error: "No story yet: add the user's answers at step 8 first, or add the stages yourself." });
      return;
    }
    const s = this.store.getSession(sessionId)!;
    const def = stepDef(JOURNEY_STEP);
    const input: ProviderInput = {
      trigger: s.trigger,
      block: "B",
      step: { id: def.id, name: def.name, purpose: def.purpose },
      previous: told.map((c) => ({ step: c.step, stepName: stepDef(c.step).name, asked: c.asked, answer: c.answer, kind: c.kind })),
      language: "en",
    };
    await this.call(sessionId, key, version, this.journey, "board-journey", JOURNEY_STEP, () => provider.draftJourney!(input, this.settings.callOptions()), (draft) => {
      const board = this.store.getBoard(sessionId);
      if (!board || board.journeyDrafted) return;
      for (const st of draft.stages) {
        const id = randomUUID();
        board.stages.push({ id, name: st.name, by: "model" });
        for (const f of st.facts) board.facts.push({ id: randomUUID(), stageId: id, text: f, by: "model" });
      }
      board.journeyDrafted = true;
      this.store.saveBoard(sessionId, board);
    });
  }

  private async draftOpps(sessionId: string): Promise<void> {
    const key = `${sessionId}:opps`;
    const version = this.bump(key);
    const provider = this.registry.get(this.settings.providerId());
    if (!provider.draftOpportunities) {
      this.draft.set(sessionId, { pending: false, error: "This provider cannot propose opportunities: add them yourself." });
      return;
    }
    const board = this.require(sessionId);
    if (board.stages.length === 0) {
      this.draft.set(sessionId, { pending: false, error: "No stages yet: add the journey at step 9 first." });
      return;
    }
    const stages = board.stages;
    const input: BoardOppsInput = {
      trigger: this.store.getSession(sessionId)!.trigger,
      productGoal: this.ctx.productGoal(sessionId),
      stages: stages.map((st) => ({ name: st.name, facts: board.facts.filter((f) => f.stageId === st.id).map((f) => f.text) })),
    };
    await this.call(sessionId, key, version, this.draft, "board-opportunities", PAINS_STEP, () => provider.draftOpportunities!(input, this.settings.callOptions()), (draft) => {
      const now = this.store.getBoard(sessionId);
      if (!now || now.oppsDrafted) return;
      const ids = draft.opps.map(() => randomUUID());
      draft.opps.forEach((p, i) => {
        const stage = stages[p.stage - 1]!;
        if (!now.stages.some((s) => s.id === stage.id)) return; // the stage was removed meanwhile
        now.opps.push({
          id: ids[i]!,
          stageId: stage.id,
          text: p.text,
          letter: this.nextLetter(now),
          added: false,
          by: "model",
          kind: p.kind,
          kindBy: "model",
          kindWhy: p.why,
          // CHG-047: the model's ticks come ticked, once, when the draft is stored; said openly on the board.
          ticked: p.tick,
          frequency: p.frequency,
          frequencyWhy: p.frequencyWhy,
          frequencyBy: "model",
          severity: p.severity,
          severityWhy: p.severityWhy,
          severityBy: "model",
          modelTick: p.tick,
        });
      });
      const kept = new Set(now.opps.map((o) => o.id));
      const topId = ids[draft.top.opp - 1]!;
      if (kept.has(topId)) {
        now.advice = { topId, covers: draft.top.covers.map((c) => ids[c - 1]!).filter((id) => kept.has(id)), why: draft.top.why, wrongIf: draft.top.wrongIf };
        // CHG-047: the model's ★ top comes as the board's top when it is ticked; the trio changes it with ☆.
        // Owner 2026-11-17: no "also improves" on screen any more, so the model's covers are not applied.
        const ticked = new Set(now.opps.filter((o) => o.ticked).map((o) => o.id));
        if (ticked.has(topId)) now.top = { oppId: topId, covers: [] };
      }
      now.oppsDrafted = true;
      this.store.saveBoard(sessionId, now);
    });
  }

  private startClassify(sessionId: string, oppId: string): void {
    if (this.ctx.isClosed()) return;
    const key = this.classifyKey(sessionId, oppId);
    const version = this.bump(key);
    const provider = this.registry.get(this.settings.providerId());
    const board = this.require(sessionId);
    const opp = this.opp(board, oppId);
    if (!provider.classifyOpportunity) {
      this.setClassify(sessionId, oppId, { pending: false, error: "This provider cannot classify: choose the kind yourself." });
      return;
    }
    const stage = this.stage(board, opp.stageId);
    const input = { text: opp.text, stage: stage.name, facts: board.facts.filter((f) => f.stageId === stage.id).map((f) => f.text) };
    const states = this.classify.get(sessionId) ?? new Map<string, BoardCallState>();
    this.classify.set(sessionId, states);
    this.ctx.track(
      this.call(sessionId, key, version, states, "board-classify", PAINS_STEP, () => provider.classifyOpportunity!(input, this.settings.callOptions()), (result, mapKey) => {
        const now = this.store.getBoard(sessionId);
        const target = now?.opps.find((o) => o.id === oppId);
        if (!now || !target || target.kindBy === "team") return;
        target.kind = result.kind;
        target.kindWhy = result.why;
        if (result.kind === "solution") {
          target.ticked = false;
          this.dropFromTop(now, new Set([oppId]));
        }
        this.store.saveBoard(sessionId, now);
        states.delete(mapKey);
      }, oppId),
    );
  }

  /**
   * One provider call with one silent retry on invalid output; its state shows pending, then an
   * error or nothing. A call overtaken by a newer one (or a closed engine) is dropped.
   */
  private async call<T>(
    sessionId: string,
    key: string,
    version: number,
    states: Map<string, BoardCallState>,
    purpose: ProviderCallLog["purpose"],
    step: number,
    run: () => Promise<T>,
    apply: (result: T, mapKey: string) => void,
    mapKey: string = sessionId,
  ): Promise<void> {
    const providerId = this.settings.providerId();
    const model = this.settings.callOptions().model;
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    const current = () => this.versions.get(key) === version;
    states.set(mapKey, { pending: true, error: null });
    try {
      const once = () => withTimeout(run(), this.ctx.timeoutMs);
      let result: T;
      try {
        result = await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output") || !current()) throw err;
        result = await once();
      }
      if (this.ctx.isClosed() || !current() || !this.store.getSession(sessionId)) {
        outcome = "discarded";
        return;
      }
      this.store.tx(() => apply(result, mapKey));
      if (current()) states.delete(mapKey);
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The model did not answer.");
      outcome = e.code;
      if (current()) states.set(mapKey, { pending: false, error: e.message });
    } finally {
      if (current() && states.get(mapKey)?.pending) states.delete(mapKey);
      this.ctx.onProviderCall?.({ provider: providerId, model, step, purpose, durationMs: Date.now() - started, outcome });
    }
  }

  // Helpers

  private storyCards(sessionId: string): Card[] {
    return this.store.listCards(sessionId).filter((c) => c.step === PERSONA_STEP);
  }

  private require(sessionId: string): InterviewBoard {
    const board = this.store.getBoard(sessionId);
    if (!board) throw new EngineError(409, "This session has no interview board");
    return board;
  }

  private stage(board: InterviewBoard, id: string) {
    const s = board.stages.find((x) => x.id === id);
    if (!s) throw new EngineError(404, "Stage not found");
    return s;
  }

  private fact(board: InterviewBoard, id: string) {
    const f = board.facts.find((x) => x.id === id);
    if (!f) throw new EngineError(404, "Fact not found");
    return f;
  }

  private opp(board: InterviewBoard, id: string): BoardOpp {
    const o = board.opps.find((x) => x.id === id);
    if (!o) throw new EngineError(404, "Opportunity not found");
    return o;
  }

  private nextLetter(board: InterviewBoard): string {
    const used = new Set(board.opps.map((o) => o.letter));
    let n = 0;
    while (used.has(painLetter(n))) n++;
    return painLetter(n);
  }

  /** An opportunity that is gone or unticked is no longer the ★ top nor improved by it. */
  private dropFromTop(board: InterviewBoard, ids: Set<string>): void {
    if (!board.top) return;
    if (ids.has(board.top.oppId)) board.top = null;
    else board.top = { ...board.top, covers: board.top.covers.filter((c) => !ids.has(c)) };
  }

  private setClassify(sessionId: string, oppId: string, state: BoardCallState | null): void {
    const states = this.classify.get(sessionId) ?? new Map<string, BoardCallState>();
    if (state) states.set(oppId, state);
    else states.delete(oppId);
    this.classify.set(sessionId, states);
  }

  private classifyKey(sessionId: string, oppId: string): string {
    return `${sessionId}:classify:${oppId}`;
  }

  private bump(key: string): number {
    const v = (this.versions.get(key) ?? 0) + 1;
    this.versions.set(key, v);
    return v;
  }
}

/** The kind an opportunity's card carries (a solution never becomes a card). */
export function cardTagOf(kind: OppKind | null): "need" | "pain" | "desire" {
  return kind === "need" || kind === "desire" ? kind : "pain";
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
