import type {
  Card,
  Coverage,
  MergeDecision,
  MergeInput,
  MergeItem,
  MergePlacement,
  MergeProposalItem,
  MergeReview,
  NodeKind,
  ProductTree,
  SessionSummary,
  SuspectedState,
  TreeNode,
} from "../../shared/types.ts";
import { type BoardCallState, type Factor, type FactorLevel, FACTORS, type MergeBoardView, type MergeChoiceState, type ModelPick, type SuggestedLevel } from "../../shared/board.ts";
import { buildMergeBoard, laneSessions, productGoalOf } from "./merge-board.ts";
import { JOURNEY_STEP, OPPORTUNITIES_STEP, PAINS_STEP, PRIORITIZE_STEP, groupText, normaliseGroup, stepDef } from "../../shared/steps.ts";
import { groupCardOf, groupOf, roundOf } from "./rounds.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { allNew } from "../providers/scribe.ts";
import { type MomentPickInput, type PickInput, ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";

/** CHG-008a: the reason shown on every card when the Scribe could not help (AC-09). */
export const SCRIBE_FAILED = "The Scribe could not propose a place; offered as new. Move it if it belongs elsewhere.";

/**
 * CHG-008a: the node kind a card becomes, by step (guide 7.4; steps 0 and 4 decided in the spec).
 * CHG-029: the ecosystem player and the persona are context, the target segment a user type, a
 * journey stage a moment and a pain an opportunity. Prioritize (18) is never merged as nodes: it
 * orders the pains in the review. Stored ids 11 to 14 are the Block B steps from before.
 */
const KIND_BY_STEP: Record<number, NodeKind> = {
  0: "context",
  1: "mission",
  2: "goal",
  3: "rationale",
  4: "rationale",
  5: "outcome",
  6: "user_type",
  7: "suspected",
  8: "idea",
  9: "context",
  10: "user_type",
  11: "context",
  12: "moment",
  13: "alternative",
  14: "opportunity",
  15: "context",
  16: "moment",
  17: "opportunity",
  18: "context",
};

export function nodeKindOf(card: Pick<Card, "step" | "tag"> & { kind?: Card["kind"]; meta?: Card["meta"] }): NodeKind {
  if (card.tag === "idea") return "idea";
  // CHG-009: a question on Opportunities (the closing "which matters most?") records the user's ranking,
  // not an opportunity; its answer is context (and feeds the Customer hint).
  if (card.step === OPPORTUNITIES_STEP && card.kind === "question") return "context";
  // CHG-029: the open question of Pain points, answered in the user's words, is context too.
  if (card.step === PAINS_STEP && card.kind === "question") return "context";
  // CHG-040a: what the user said in a stage, written from the trio's board, is context.
  if (card.step === JOURNEY_STEP && card.meta?.fact) return "context";
  const kind = KIND_BY_STEP[card.step];
  if (!kind) throw new Error(`No node kind for step ${card.step}`);
  return kind;
}

/** A node's text is the card's own words: the statement of a proposal, the answer to a question. */
export function nodeTextOf(card: Pick<Card, "kind" | "asked" | "answer">): string {
  return card.kind === "proposal" || !card.answer.trim() ? card.asked : card.answer;
}

function roleOf(card: Pick<Card, "step">): "stakeholder" | "user" {
  return stepDef(card.step).block === "A" ? "stakeholder" : "user";
}

/**
 * CHG-029: the interview's top pain, from its Prioritize cards: the pain card with the top letter,
 * and the pain cards it covers (the other pains its reason names). Null without a top pain.
 */
export function topPainOf(cards: readonly Card[]): { top: Card; covered: Card[] } | null {
  const pick = [...cards].reverse().find((c) => c.step === PRIORITIZE_STEP && c.meta?.top && c.meta.letter);
  if (!pick) return null;
  const pains = cards.filter((c) => c.step === PAINS_STEP && c.kind === "proposal" && c.meta?.letter);
  const top = pains.find((c) => c.meta!.letter === pick.meta!.letter);
  if (!top) return null;
  const covers = new Set(pick.meta!.covers ?? []);
  return { top, covered: pains.filter((c) => c !== top && covers.has(c.meta!.letter!)) };
}

export interface MergeEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

/**
 * CHG-008a: closing a session, its merge review, and the product's living tree. Process rules
 * live here: nothing reaches the tree without the PM's decision; decisions are applied in one
 * transaction on Finish; counters count distinct user sessions.
 */
export class MergeEngine {
  private readonly timeoutMs: number;
  /** CHG-040b: the model's pick being made, or why it failed, per session. */
  private readonly pickState = new Map<string, BoardCallState>();

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly options: MergeEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  /** Closes a session: Later leaves it pending; with no cards it is merged at once (nothing to review). */
  close(sessionId: string): SessionSummary {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "open") throw new EngineError(409, "The session is already closed");
    const hasCards = this.ownCards(sessionId).length > 0;
    this.store.tx(() => this.store.setMergeState(sessionId, hasCards ? "pending" : "merged"));
    return this.summary(sessionId);
  }

  /** Reopens a pending session; any review started for it is dropped. */
  reopen(sessionId: string): SessionSummary {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "pending") throw new EngineError(409, "Only a session waiting for its merge can be reopened");
    this.store.tx(() => {
      this.store.tree.removeSessionEvidence(sessionId); // no evidence yet; clears the review
      this.store.deleteMergeChoice(sessionId); // CHG-040b
      this.store.setMergeState(sessionId, "open");
    });
    return this.summary(sessionId);
  }

  /** Starts the review (one Scribe call) or resumes it with the decisions made so far. */
  async startReview(sessionId: string): Promise<MergeReview> {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "pending") throw new EngineError(409, "Close the session before merging it");
    if (!this.store.tree.hasMergeItems(sessionId)) {
      const cards = this.ownCards(sessionId);
      const input = this.mergeInput(sessionId);
      const proposals = placeUnderTopPain(placeUnderStage(await this.callScribe(input), cards), cards, this.store.listCards(sessionId));
      if (!this.store.getSession(sessionId) || this.store.tree.hasMergeItems(sessionId)) return this.review(sessionId);
      this.store.tx(() =>
        this.store.tree.saveMergeItems(
          sessionId,
          proposals.map((p) => ({
            cardId: cards[p.position - 1]!.id,
            position: p.position,
            proposal: p.proposal,
            targetNodeId: p.targetNodeId,
            parentNodeId: p.parentNodeId,
            parentCardId: p.parentCard ? cards[p.parentCard - 1]!.id : null,
            reason: p.reason,
          })),
        ),
      );
    }
    // CHG-040b: a session with an interview board gets the model's pick once, after the Scribe.
    if (this.hasBoard(sessionId)) await this.ensurePicks(sessionId);
    return this.review(sessionId);
  }

  review(sessionId: string): MergeReview {
    const s = this.requireSession(sessionId);
    const all = this.store.listCards(sessionId);
    const cards = new Map(all.map((c) => [c.id, c]));
    const unordered: MergeItem[] = this.store.tree.listMergeItems(sessionId).flatMap((i) => {
      const card = cards.get(i.cardId);
      return card ? [{ ...i, card, nodeKind: nodeKindOf(card) }] : [];
    });
    // CHG-029: the top pain comes first, then the pains it covers, then the rest in order.
    const top = topPainOf(all);
    const rank = (i: MergeItem) => (!top ? 2 : i.cardId === top.top.id ? 0 : top.covered.some((c) => c.id === i.cardId) ? 1 : 2);
    const items = unordered.map((item, n) => ({ item, n })).sort((a, b) => rank(a.item) - rank(b.item) || a.n - b.n).map((x) => x.item);
    return {
      session: this.summary(sessionId),
      items,
      topPainCardId: top?.top.id ?? null,
      tree: this.tree(s.productId),
      scribeFailed: items.length > 0 && items.every((i) => i.reason === SCRIBE_FAILED),
      group: groupOf(this.store, roundOf(s)),
      board: this.hasBoard(sessionId) ? this.mergeBoard(sessionId) : null,
    };
  }

  /** CHG-040b: the session finished an interview board (CHG-040a), so its merge is the merge board. */
  private hasBoard(sessionId: string): boolean {
    return !!this.store.getBoard(sessionId)?.finished;
  }

  private buildBoard(sessionId: string) {
    const s = this.requireSession(sessionId);
    return buildMergeBoard(this.store, this.tree(s.productId), this.summary(sessionId), this.store.tree.listMergeItems(sessionId));
  }

  /**
   * CHG-041: round 1, the moment ticked (the model's pick until the PM ticks another); round 2,
   * inside it, the opportunity ticked as the target (the model's pick for that moment, with its
   * why as the reason, until the PM ticks another). Owner, 2026-11-13: the picks come ticked.
   */
  private mergeBoard(sessionId: string): MergeBoardView {
    const { view, rows } = this.buildBoard(sessionId);
    const st = this.store.getMergeChoice(sessionId);
    const idle: BoardCallState = { pending: false, error: null };
    const withOpps = new Set(view.moments.filter((m) => m.opps > 0).map((m) => m.stageKey));
    const momentPick = st.picks.moment && withOpps.has(st.picks.moment.key) ? st.picks.moment : null;
    const momentChoice = st.choice.moment && withOpps.has(st.choice.moment.key) ? st.choice.moment : momentPick ? { key: momentPick.key, by: "model" as const } : null;
    let target: MergeBoardView["target"] = null;
    if (momentChoice) {
      const r = rows[momentChoice.key] ?? [];
      const keys = new Set(r.map((x) => x.key));
      const saved = st.picks.opps[momentChoice.key];
      const oppPick = saved && keys.has(saved.key) ? saved : null;
      const ticked = st.choice.target[momentChoice.key];
      const choice = ticked && keys.has(ticked.key) ? ticked : oppPick ? { key: oppPick.key, reason: oppPick.why, by: "model" as const } : null;
      // CHG-051: the trio's level where set (an emptied one stays empty), else the model's suggestion.
      const ratings: Record<string, Partial<Record<Factor, FactorLevel>>> = {};
      const suggested: Record<string, Partial<Record<Factor, SuggestedLevel>>> = {};
      for (const row of r) {
        const mine = st.choice.ratings[row.key] ?? {};
        const model = st.picks.levels?.[row.key] ?? {};
        ratings[row.key] = {};
        suggested[row.key] = {};
        for (const f of FACTORS) {
          if (f in mine) {
            if (mine[f]) ratings[row.key]![f] = mine[f]!;
          } else if (model[f]) {
            ratings[row.key]![f] = model[f]!.level;
            suggested[row.key]![f] = model[f]!;
          }
        }
      }
      target = { stageKey: momentChoice.key, rows: r, pick: oppPick, pickState: this.pickState.get(`${sessionId}:${momentChoice.key}`) ?? idle, choice, ratings, suggested };
    }
    return { ...view, moment: { pick: momentPick, pickState: this.pickState.get(`${sessionId}:moment`) ?? idle, choice: momentChoice }, target };
  }

  /** CHG-041: makes the picks still missing: the moment first, then the opportunity inside the ticked moment. */
  private async ensurePicks(sessionId: string): Promise<void> {
    const st = this.store.getMergeChoice(sessionId);
    if (!st.picks.moment && !this.pickState.get(`${sessionId}:moment`)?.pending) await this.runMomentPick(sessionId);
    const board = this.mergeBoard(sessionId);
    if (board.target && !board.target.pickState.pending) {
      // CHG-051: a pick saved before the levels existed gets its levels; the saved pick is kept.
      const levels = this.store.getMergeChoice(sessionId).picks.levels ?? {};
      const noLevels = board.target.rows.some((r) => !levels[r.key]);
      if (!board.target.pick || noLevels) await this.runOppPick(sessionId, board.target.stageKey, !!board.target.pick);
    }
  }

  /** CHG-041: the moment the model would look at first (the moments' summaries and the product goal only). */
  private async runMomentPick(sessionId: string): Promise<void> {
    const provider = this.registry.get(this.settings.providerId());
    const stateKey = `${sessionId}:moment`;
    if (!provider.pickMoment) {
      this.pickState.set(stateKey, { pending: false, error: "This provider cannot pick: tick a moment yourself." });
      return;
    }
    const { view, opps } = this.buildBoard(sessionId);
    const moments = view.moments.filter((m) => m.opps > 0);
    if (moments.length === 0) return;
    const input: MomentPickInput = {
      productGoal: productGoalOf(this.store, this.summary(sessionId)),
      moments: moments.map((m) => ({
        text: m.text,
        users: m.users,
        of: view.merged.of,
        topFor: m.topFor,
        worstSeverity: m.worstSeverity,
        opps: opps.filter((o) => o.stageKey === m.stageKey).map((o) => ({ text: o.text, kind: o.kind ?? "pain", users: o.users, topFor: o.topFor, frequency: o.frequency, severity: o.severity })),
      })),
    };
    await this.callPick(sessionId, stateKey, () => provider.pickMoment!(input, this.settings.callOptions()), (p, st) => {
      st.picks.moment = { key: moments[p.moment - 1]!.stageKey, why: p.why, wrongIf: p.wrongIf };
    });
  }

  /** CHG-041: the opportunity the model would keep inside one moment (that moment's opportunities and the product goal only). */
  private async runOppPick(sessionId: string, stageKey: string, keepPick = false): Promise<void> {
    const provider = this.registry.get(this.settings.providerId());
    const stateKey = `${sessionId}:${stageKey}`;
    if (!provider.pickOpportunity) {
      this.pickState.set(stateKey, { pending: false, error: "This provider cannot pick: tick one yourself." });
      return;
    }
    const { view, opps, rows } = this.buildBoard(sessionId);
    const siblings = opps.filter((o) => o.stageKey === stageKey);
    if (siblings.length === 0) return;
    // CHG-051: what the Target tab shows under each factor, so the model also suggests the levels.
    const rowOf = new Map((rows[stageKey] ?? []).map((r) => [r.key, r]));
    const input: PickInput = {
      productGoal: productGoalOf(this.store, this.summary(sessionId)),
      opps: siblings.map((o) => {
        const r = rowOf.get(o.key);
        const customer = r ? [...r.customer.severities.map((s) => `Severity ${s.severity} — ${s.person}`), ...(r.customer.said ? [`“${r.customer.said.text}” — ${r.customer.said.person}`] : [])] : [];
        return { text: o.text, kind: o.kind ?? "pain", users: o.users, of: view.merged.of, topFor: o.topFor, frequency: o.frequency, severity: o.severity, factors: { customer, market: r?.market ?? [] } };
      }),
      company: rows[stageKey]?.[0]?.company ?? [],
    };
    await this.callPick(sessionId, stateKey, () => provider.pickOpportunity!(input, this.settings.callOptions()), (p, st) => {
      if (!keepPick || !st.picks.opps[stageKey]) st.picks.opps[stageKey] = { key: siblings[p.opp - 1]!.key, why: p.why, wrongIf: p.wrongIf };
      // Asked once per opportunity: one the model left out is kept with no level, not asked again.
      st.picks.levels ??= {};
      for (const o of siblings) st.picks.levels[o.key] = {};
      for (const [n, levels] of Object.entries(p.levels ?? {})) st.picks.levels[siblings[Number(n) - 1]!.key] = levels;
    });
  }

  /** One pick call with one silent retry on invalid output; its state shows pending, then an error or nothing. */
  private async callPick<T>(sessionId: string, stateKey: string, run: () => Promise<T>, save: (result: T, st: MergeChoiceState) => void): Promise<void> {
    const callOptions = this.settings.callOptions();
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    this.pickState.set(stateKey, { pending: true, error: null });
    try {
      const once = () => withTimeout(run(), this.timeoutMs);
      let result: T;
      try {
        result = await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
        result = await once();
      }
      if (!this.store.getSession(sessionId)) return;
      const st = this.store.getMergeChoice(sessionId);
      save(result, st);
      this.store.saveMergeChoice(sessionId, st);
      this.pickState.delete(stateKey);
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The model did not answer.");
      outcome = e.code;
      this.pickState.set(stateKey, { pending: false, error: e.message });
    } finally {
      this.options.onProviderCall?.({ provider: this.settings.providerId(), model: callOptions.model, step: -1, purpose: "merge-pick", durationMs: Date.now() - started, outcome });
    }
  }

  private requireBoardMerge(sessionId: string): void {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "pending" || !this.hasBoard(sessionId)) throw new EngineError(409, "This session has no merge board waiting");
  }

  /** Retry after a failed pick (the moment's, or the ticked moment's opportunity's). */
  async retryPick(sessionId: string): Promise<MergeReview> {
    this.requireBoardMerge(sessionId);
    await this.ensurePicks(sessionId);
    return this.review(sessionId);
  }

  /** CHG-041: ticks the moment to work on (only one); the model then picks inside it, once. */
  async setMoment(sessionId: string, stageKey: string): Promise<MergeReview> {
    this.requireBoardMerge(sessionId);
    const board = this.mergeBoard(sessionId);
    if (!board.moments.some((m) => m.stageKey === stageKey && m.opps > 0)) throw new EngineError(400, "Tick a moment that has opportunities");
    const st = this.store.getMergeChoice(sessionId);
    st.choice.moment = { key: stageKey, by: board.moment.pick?.key === stageKey ? "model" : "team" };
    this.store.saveMergeChoice(sessionId, st);
    await this.ensurePicks(sessionId);
    return this.review(sessionId);
  }

  /**
   * CHG-041: ticks the target inside the ticked moment (only one) and/or sets why. Ticking the
   * model's pick fills the reason with its why; ticking another leaves it empty until written.
   */
  setTarget(sessionId: string, key: string, reason?: string): MergeReview {
    this.requireBoardMerge(sessionId);
    const board = this.mergeBoard(sessionId);
    const t = board.target;
    if (!t || !t.rows.some((r) => r.key === key)) throw new EngineError(400, "Tick one of the ticked moment's opportunities");
    const isPick = t.pick?.key === key;
    const choice = t.choice && t.choice.key === key ? { ...t.choice, reason: reason ?? t.choice.reason } : { key, reason: reason ?? (isPick ? t.pick!.why : ""), by: isPick ? ("model" as const) : ("team" as const) };
    const st = this.store.getMergeChoice(sessionId);
    st.choice.target[t.stageKey] = choice;
    this.store.saveMergeChoice(sessionId, st);
    return this.review(sessionId);
  }

  /** CHG-041: one of Torres' four factors for one opportunity (High, Medium, Low, or cleared); no score. */
  setFactor(sessionId: string, key: string, factor: Factor, level: FactorLevel | null): MergeReview {
    this.requireBoardMerge(sessionId);
    if (!(FACTORS as readonly string[]).includes(factor)) throw new EngineError(400, "Unknown factor");
    const t = this.mergeBoard(sessionId).target;
    if (!t || !t.rows.some((r) => r.key === key)) throw new EngineError(400, "Rate one of the ticked moment's opportunities");
    const st = this.store.getMergeChoice(sessionId);
    // CHG-051: the trio's level, or null when the trio empties it (the suggestion no longer applies).
    st.choice.ratings[key] = { ...(st.choice.ratings[key] ?? {}), [factor]: level ?? null };
    this.store.saveMergeChoice(sessionId, st);
    return this.review(sessionId);
  }

  /**
   * CHG-040b, CHG-041: Finish merge on a merge board: every Scribe proposal is applied as it is,
   * and the target ticked inside the ticked moment becomes the target's node. Returns the tree,
   * that node, the reason and its four factors; the caller sets the target and the ratings.
   */
  finishBoard(sessionId: string): { tree: ProductTree; nodeId: string; reason: string; ratings: Partial<Record<Factor, FactorLevel>>; picked: ModelPick | null } {
    this.requireBoardMerge(sessionId);
    const board = this.mergeBoard(sessionId);
    if (!board.moment.choice) throw new EngineError(409, "Tick the moment to work on");
    const choice = board.target?.choice;
    if (!choice) throw new EngineError(409, "Tick the target in the Target tab");
    if (!choice.reason.trim()) throw new EngineError(400, "Say in one sentence why this opportunity");
    const ratings = board.target!.ratings[choice.key] ?? {};
    const items = this.store.tree.listMergeItems(sessionId);
    if (items.length === 0) throw new EngineError(409, "Start the review first");
    this.store.tx(() => {
      for (const i of items) if (i.decision === "pending") this.store.tree.setDecision(sessionId, i.cardId, "accepted", null);
    });
    const tree = this.finish(sessionId);
    const nodeId = choice.key.startsWith("card:") ? tree.nodes.find((n) => n.evidence.some((e) => e.cardId === choice.key.slice(5)))?.id : choice.key;
    if (!nodeId) throw new EngineError(409, "The chosen opportunity is not in the tree");
    return { tree, nodeId, reason: choice.reason.trim(), ratings, picked: board.target!.pick };
  }

  /**
   * CHG-025: the session's own cards; steps 0 to 5 copied into a new round are never merged again.
   * CHG-029: Prioritize cards are not merged as nodes: they set the top pain and order the review.
   */
  private ownCards(sessionId: string): Card[] {
    return this.store.listCards(sessionId).filter((c) => !c.copiedFrom && c.step !== PRIORITIZE_STEP);
  }

  /** Saves the PM's decision on one card. Move takes the PM's own placement. */
  decide(sessionId: string, cardId: string, decision: Exclude<MergeDecision, "pending">, moved?: MergePlacement): MergeReview {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "pending") throw new EngineError(409, "This session is not waiting for its merge");
    const item = this.store.tree.listMergeItems(sessionId).find((i) => i.cardId === cardId);
    if (!item) throw new EngineError(404, "Card not found in this review");
    if (decision === "moved") {
      if (!moved) throw new EngineError(400, "Say where the card goes");
      this.checkPlacement(s.productId, sessionId, cardId, moved);
    }
    this.store.tree.setDecision(sessionId, cardId, decision, decision === "moved" ? normalise(moved!) : null);
    return this.review(sessionId);
  }

  /** Applies every decision in one transaction; the session becomes merged. */
  finish(sessionId: string): ProductTree {
    const s = this.requireSession(sessionId);
    if (s.mergeState !== "pending") throw new EngineError(409, "This session is not waiting for its merge");
    const items = this.store.tree.listMergeItems(sessionId);
    if (items.length === 0) throw new EngineError(409, "Start the review first");
    if (items.some((i) => i.decision === "pending")) throw new EngineError(409, "Decide on every card first");
    const cards = new Map(this.store.listCards(sessionId).map((c) => [c.id, c]));
    this.store.tx(() => {
      const nodeOfCard = new Map<string, string>();
      const parentCardOf = new Map<string, string>();
      // Pass 1: every accepted or moved card becomes evidence on an existing node or a new node.
      for (const item of items) {
        if (item.decision === "rejected") continue;
        const card = cards.get(item.cardId);
        if (!card) continue;
        const place = item.decision === "moved" && item.moved ? item.moved : item;
        let nodeId: string;
        const target = place.targetNodeId ? this.store.tree.getNode(s.productId, place.targetNodeId) : null;
        if (place.proposal === "same" && target) {
          nodeId = target.id;
          // CHG-008b: a user's opportunity confirms a stakeholder's suspected pain: it becomes an opportunity.
          if (target.kind === "suspected" && nodeKindOf(card) === "opportunity") this.store.tree.setKind(target.id, "opportunity");
        } else if (place.proposal === "conflict" && target && target.id) {
          // CHG-008b: the opposite view becomes a node next to the target, and the pair is kept.
          nodeId = this.store.tree.addNode(s.productId, {
            parentId: this.store.tree.getParent(target.id),
            kind: nodeKindOf(card),
            text: nodeTextOf(card),
            tag: card.tag === "idea" ? null : card.tag,
          });
          this.store.tree.addConflict(s.productId, nodeId, target.id);
        } else {
          const parentId = place.proposal === "child" && place.parentNodeId && this.store.tree.getNode(s.productId, place.parentNodeId) ? place.parentNodeId : null;
          nodeId = this.store.tree.addNode(s.productId, { parentId, kind: nodeKindOf(card), text: nodeTextOf(card), tag: card.tag === "idea" ? null : card.tag });
          if (place.proposal === "child" && place.parentCardId) parentCardOf.set(nodeId, place.parentCardId);
        }
        nodeOfCard.set(card.id, nodeId);
        this.store.tree.addEvidence(nodeId, {
          sessionId,
          cardId: card.id,
          quote: card.quote || card.answer || card.asked,
          // CHG-034: Block B cards of a session that started in Block A carry the user it named.
          person: roleOf(card) === "user" && s.userPerson ? s.userPerson : s.person,
          role: roleOf(card),
        });
      }
      // Pass 2: a card placed under another card of this session hangs from that card's node.
      for (const [nodeId, parentCardId] of parentCardOf) {
        const parent = nodeOfCard.get(parentCardId);
        if (parent && parent !== nodeId) this.store.tree.setParent(nodeId, parent);
      }
      this.store.setMergeState(sessionId, "merged");
    });
    return this.tree(s.productId);
  }

  /** The product's tree with derived marks, counters, suspected-pain states, contradictions and coverage. */
  tree(productId: string): ProductTree {
    if (!this.store.getProduct(productId)) throw new EngineError(404, "Product not found");
    const raw = this.store.tree.listNodes(productId);
    const sessions = this.store.listSessions(productId);
    // CHG-015b: test sessions show their evidence but are not interviews: kept out of the user counters.
    const fromTest = new Set(sessions.filter((s) => s.source === "test").map((s) => s.id));
    const interviewed = (e: { role: string; sessionId: string }) => e.role === "user" && !fromTest.has(e.sessionId);
    const userSessions = sessions.filter((s) => s.source !== "test" && s.mergeState === "merged" && this.store.listCards(s.id).some((c) => roleOf(c) === "user")).length;
    const conflicts = this.store.tree.listConflicts(productId);
    const open = conflicts.filter((c) => !c.resolved);
    const children = new Map<string, string[]>();
    for (const n of raw) if (n.parentId) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n.id]);
    const byId = new Map(raw.map((n) => [n.id, n]));
    const usersBehind = (id: string, seen = new Set<string>()): Set<string> => {
      if (seen.has(id)) return new Set();
      seen.add(id);
      const node = byId.get(id)!;
      const users = new Set(node.evidence.filter(interviewed).map((e) => e.sessionId));
      for (const child of children.get(id) ?? []) for (const u of usersBehind(child, seen)) users.add(u);
      return users;
    };
    const heard = (id: string) => new Set(byId.get(id)?.evidence.filter(interviewed).map((e) => e.sessionId) ?? []).size;
    const others = (id: string) => open.flatMap((c) => (c.nodeId === id ? [c.otherNodeId] : c.otherNodeId === id ? [c.nodeId] : []));
    const nodes: TreeNode[] = raw.map((n) => {
      const heardFrom = heard(n.id);
      // CHG-008b: a suspected pain is contradicted only when the other side of an open pair has a user.
      const contradicted = others(n.id).some((o) => heard(o) > 0);
      const suspectedState: SuspectedState | null = n.wasSuspected ? (contradicted ? "contradicted" : heardFrom > 0 ? "heard" : "not-heard") : null;
      return {
        ...n,
        evidence: n.evidence.map((e) => (fromTest.has(e.sessionId) ? { ...e, fromTest: true } : e)),
        counter: n.kind === "opportunity" ? { users: usersBehind(n.id).size, of: userSessions } : null,
        suspectedState,
        heardFrom,
        inConflict: others(n.id).length > 0,
      };
    });
    return { productId, nodes, userSessions, conflicts, coverage: this.coverage(raw, sessions) };
  }

  /**
   * CHG-008b: Block B sessions held with each user type, whatever their merge state.
   * CHG-025: a session with no user type set counts for its round's group: the node the round's
   * step 6 card became once merged, or, until then, the group's text.
   */
  private coverage(raw: { id: string; kind: NodeKind; text: string; evidence: { cardId: string }[] }[], sessions: SessionSummary[]): Coverage {
    const users = sessions.filter((s) => s.source !== "test" && (s.entryBlock === "B" || this.store.listCards(s.id).some((c) => roleOf(c) === "user")));
    const typeNodes = raw.filter((n) => n.kind === "user_type");
    const known = new Set(typeNodes.map((n) => n.id));
    const groups = new Map<string, { text: string; sessions: number }>();
    const nodeOf = new Map<string, string>();
    for (const s of users) {
      if (s.userTypeNodeId && known.has(s.userTypeNodeId)) {
        nodeOf.set(s.id, s.userTypeNodeId);
        continue;
      }
      const round = roundOf(s);
      const card = round ? groupCardOf(this.store, round) : null;
      if (!card) continue;
      const node = typeNodes.find((n) => n.evidence.some((e) => e.cardId === card.id));
      if (node) {
        nodeOf.set(s.id, node.id);
        continue;
      }
      const text = groupText(card);
      const key = normaliseGroup(text);
      const group = groups.get(key) ?? { text, sessions: 0 };
      group.sessions += 1;
      groups.set(key, group);
    }
    const types = typeNodes.map((n) => ({ nodeId: n.id, text: n.text, sessions: users.filter((s) => nodeOf.get(s.id) === n.id).length }));
    const grouped = [...groups.values()].reduce((sum, g) => sum + g.sessions, 0);
    return { types, untyped: users.length - nodeOf.size - grouped, groups: [...groups.values()] };
  }

  /** CHG-008b: the user type a session was held with: a user_type node of the same product, or none. */
  setUserType(sessionId: string, nodeId: string | null): SessionSummary {
    const s = this.requireSession(sessionId);
    if (nodeId !== null) {
      const node = this.store.tree.getNode(s.productId, nodeId);
      if (!node || node.kind !== "user_type") throw new EngineError(400, "Choose a user type of this product's tree");
    }
    this.store.setUserType(sessionId, nodeId);
    return this.summary(sessionId);
  }

  /** CHG-008b: closes or reopens a contradiction; both nodes always stay. */
  resolveConflict(conflictId: string, resolved: boolean): ProductTree {
    const productId = this.store.tree.getConflictProduct(conflictId);
    if (!productId) throw new EngineError(404, "Contradiction not found");
    this.store.tree.setConflictResolved(conflictId, resolved);
    return this.tree(productId);
  }

  /** The Scribe's input: this product's tree and this session's cards only (AC-11). */
  mergeInput(sessionId: string): MergeInput {
    const s = this.requireSession(sessionId);
    const tree = this.store.tree.listNodes(s.productId).map((n) => ({ id: n.id, kind: n.kind, text: n.text, parentId: n.parentId }));
    const cards = this.ownCards(sessionId).map((c, i) => ({
      position: i + 1,
      step: c.step,
      stepName: stepDef(c.step).name,
      nodeKind: nodeKindOf(c),
      kind: c.kind,
      asked: c.asked,
      answer: c.answer,
      tag: c.tag,
      quote: c.quote,
    }));
    return { tree, cards };
  }

  private async callScribe(input: MergeInput) {
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      const provider = this.registry.get(providerId);
      const once = () => withTimeout(provider.proposeMerge(input, callOptions), this.timeoutMs);
      try {
        return await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
        return await once();
      }
    } catch (err) {
      outcome = err instanceof ProviderError ? err.code : "unavailable";
      return allNew(input, SCRIBE_FAILED);
    } finally {
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step: -1, purpose: "merge", durationMs: Date.now() - started, outcome });
    }
  }

  private checkPlacement(productId: string, sessionId: string, cardId: string, p: MergePlacement): void {
    if (p.proposal === "same" || p.proposal === "conflict") {
      if (!p.targetNodeId || !this.store.tree.getNode(productId, p.targetNodeId)) throw new EngineError(400, "That node is not in this product's tree");
      return;
    }
    if (p.proposal === "child") {
      if (p.parentNodeId) {
        if (!this.store.tree.getNode(productId, p.parentNodeId)) throw new EngineError(400, "That parent is not in this product's tree");
        return;
      }
      if (!p.parentCardId || p.parentCardId === cardId || !this.store.getCard(sessionId, p.parentCardId)) {
        throw new EngineError(400, "The parent must be a node of this product or another card of this session");
      }
    }
  }

  private summary(sessionId: string): SessionSummary {
    const { currentStep: _currentStep, ...summary } = this.requireSession(sessionId);
    return summary;
  }

  private requireSession(sessionId: string) {
    const s = this.store.getSession(sessionId);
    if (!s) throw new EngineError(404, "Session not found");
    return s;
  }
}

/**
 * CHG-029: a pain the top pain's reason covers is proposed under the top pain (a child of that
 * card), unless the Scribe placed it on an existing node (same or conflict). The PM decides.
 */
function placeUnderTopPain(items: MergeProposalItem[], cards: readonly Card[], all: readonly Card[]): MergeProposalItem[] {
  // The top pain is read from every card (Prioritize ones included); positions are those of the merged cards.
  const top = topPainOf(all);
  if (!top) return items;
  const position = (card: Card) => cards.findIndex((c) => c.id === card.id) + 1;
  const topPosition = position(top.top);
  if (topPosition === 0) return items;
  const covered = new Set(top.covered.map(position));
  return items.map((i) =>
    covered.has(i.position) && i.proposal !== "same" && i.proposal !== "conflict"
      ? { ...i, proposal: "child", targetNodeId: null, parentNodeId: null, parentCard: topPosition, reason: "The top pain's reason names it: it would improve too if the top pain is solved." }
      : i,
  );
}

/**
 * CHG-040a: on a board's cards, an opportunity and what the user said are proposed under their
 * stage (a child of that stage's card), unless the Scribe placed them on an existing node (same or
 * conflict). The PM decides.
 */
function placeUnderStage(items: MergeProposalItem[], cards: readonly Card[]): MergeProposalItem[] {
  const stagePosition = new Map<string, number>();
  cards.forEach((c, i) => {
    if (c.step === JOURNEY_STEP && c.kind === "proposal" && c.meta?.board) stagePosition.set(c.asked, i + 1);
  });
  if (stagePosition.size === 0) return items;
  return items.map((i) => {
    const card = cards[i.position - 1];
    const stage = card?.meta?.board && card.meta.stage ? stagePosition.get(card.meta.stage) : undefined;
    if (!stage || i.proposal === "same" || i.proposal === "conflict") return i;
    return { ...i, proposal: "child", targetNodeId: null, parentNodeId: null, parentCard: stage, reason: card!.meta!.fact ? "What the user said in this stage." : "An opportunity the trio found in this stage." };
  });
}

function normalise(p: MergePlacement): MergePlacement {
  if (p.proposal === "same" || p.proposal === "conflict") return { proposal: p.proposal, targetNodeId: p.targetNodeId, parentNodeId: null, parentCardId: null };
  if (p.proposal === "child") return { proposal: "child", targetNodeId: null, parentNodeId: p.parentNodeId ?? null, parentCardId: p.parentNodeId ? null : p.parentCardId };
  return { proposal: "new", targetNodeId: null, parentNodeId: null, parentCardId: null };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `The Scribe did not answer in ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
