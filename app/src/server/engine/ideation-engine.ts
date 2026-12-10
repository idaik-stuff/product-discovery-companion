import type { IntentExperiment } from "../../shared/intent.ts";
import { CATEGORIES, LEVELS, LEVERS, type IdeaAnswer, type Lever, type OptionRow, type AssumptionCategory, type BlockCProgress, type ComparisonRow, type DescribeInput, type DraftMvpInput, type ExploreInput, type Idea, type IdeaType, type IdeationBoard, type Level, type MvpItemKind, type MvpView, type ProductTree, type Solution, type TreeNode, type WallView } from "../../shared/types.ts";
import { buildWall, segmentsBehind } from "./wall.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { guardrailWarning, type CritiqueInput, type HmwInput, type PickIdeasInput } from "../providers/ideation.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import type { MergeEngine } from "./merge-engine.ts";
import type { PrioritizationEngine } from "./prioritization-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";

export const MAX_CHOSEN = 3;
const MAX_QUOTES = 3;
const MAX_EVIDENCE = 8;
/** CHG-010: a goal that reads as a limit is a guardrail (Block A step 2 offers one as a goal). */
const GUARDRAIL = /^\s*guardrail\b|\bmust not\b|\bmustn't\b|\bnever\b|\bshould not\b|\bshouldn't\b|\bcannot\b|\bcan't\b|\bwithout harming\b/i;

/**
 * CHG-046: the experiments of one solution: its test-first assumptions with their latest test
 * (owner's exception to CHG-013b: these results reach the MVP and intent.md drafts only).
 */
export function experimentsOf(store: Store, productId: string, solutionId: string): IntentExperiment[] {
  const positions = store.assumptions.positions(productId);
  const latest = new Map<string, ReturnType<Store["testing"]["list"]>[number]>();
  for (const t of store.testing.list(productId)) latest.set(t.assumptionId, t);
  return store.assumptions
    .list(productId)
    .filter((a) => a.solutionIds.includes(solutionId) && positions.get(a.id)?.testFirst)
    .map((a) => {
      const t = latest.get(a.id);
      return {
        assumption: a.text,
        plan: t?.plan ?? "",
        criterion: t?.criterion.text ?? "",
        originalCriterion: t?.originalCriterion?.text ?? null,
        ran: !!t && (t.state !== "planned" || !!t.outcome || !!t.met),
        outcome: t?.outcome ?? null,
        met: t?.met ?? null,
      };
    });
}

export function guardrailsOf(tree: ProductTree): string[] {
  return tree.nodes.filter((n) => n.kind === "goal" && GUARDRAIL.test(n.text)).map((n) => n.text);
}

export interface IdeationEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

/**
 * CHG-010: solution ideation for the product's target opportunity. Process in code: seeds from the
 * tree never pre-selected, at most three chosen, a type warning, drafts tagged suggested until
 * edited, and isolation of each model call (built here).
 */
export class IdeationEngine {
  private readonly explorerErrors = new Map<string, string>();
  private readonly draftErrors = new Map<string, string>();
  /** CHG-030: why the last MVP draft failed, by MVP. */
  private readonly mvpErrors = new Map<string, string>();
  /** CHG-042a: why the last How-might-we line or pick failed, by target. */
  private readonly hmwErrors = new Map<string, string>();
  private readonly pickErrors = new Map<string, string>();
  /** CHG-042b: why the critic's last check failed, by target. */
  private readonly criticErrors = new Map<string, string>();
  private readonly timeoutMs: number;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly merge: MergeEngine,
    private readonly priorities: PrioritizationEngine,
    private readonly options: IdeationEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  board(productId: string): IdeationBoard {
    const tree = this.merge.tree(productId);
    const target = this.targetNode(productId, tree);
    const goals = tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text);
    const guardrails = guardrailsOf(tree);
    if (!target) return { productId, target: null, goals, guardrails, ideas: [], typeWarning: null, thinkingPrompts: [], explorerError: null, comparison: [], mvp: null, mvpHistory: [], evidence: [], hmw: null, hmwError: null, explored: false, pick: null, pickError: null, options: [], criticError: null, independence: null };

    this.syncSeeds(productId, target.id, tree);
    const ideas = this.store.ideation.listIdeas(target.id).map((i) => ({ ...i, solutionId: i.chosen ? i.solutionId : null }));
    const evidence = evidenceOf(tree, target);
    const meta = this.store.ideation.getMeta(target.id);
    const known = new Set(ideas.map((i) => i.id));
    return {
      productId,
      target: { nodeId: target.id, text: target.text, counter: target.counter, quotes: evidence.map((e) => e.text) },
      evidence,
      hmw: meta.hmw,
      hmwError: this.hmwErrors.get(target.id) ?? null,
      explored: meta.explored,
      pick: meta.pick ? { ...meta.pick, ideaIds: meta.pick.ideaIds.filter((id) => known.has(id)) } : null,
      pickError: this.pickErrors.get(target.id) ?? null,
      options: this.optionRows(ideas),
      criticError: this.criticErrors.get(target.id) ?? null,
      independence: independenceOf(ideas),
      goals,
      guardrails,
      ideas,
      typeWarning: typeWarning(ideas),
      thinkingPrompts: thinkingPrompts(target.text),
      explorerError: this.explorerErrors.get(target.id) ?? null,
      comparison: this.comparison(ideas),
      mvp: this.mvpView(target, tree),
      mvpHistory: this.store.ideation.supersededMvps(target.id).map((m) => ({
        solutionText: this.solutionText(m.solutionId),
        reason: m.reason,
        chosenAt: m.createdAt,
        supersededAt: m.supersededAt!,
      })),
    };
  }

  /** CHG-030: C1, the wall: the tree down to the pain points. */
  wall(productId: string): WallView {
    const tree = this.merge.tree(productId);
    return buildWall(this.store, tree, this.targetNode(productId, tree)?.text ?? null);
  }

  /** CHG-030: where the trio is in Block C (read from stored data only). */
  blockC(productId: string): BlockCProgress {
    const tree = this.merge.tree(productId);
    const target = this.targetNode(productId, tree);
    const ideas = target ? this.store.ideation.listIdeas(target.id) : [];
    const rated = this.comparison(ideas).filter((r) => r.impact && r.effort).length;
    return {
      hasPains: tree.nodes.some((n) => n.kind === "opportunity"),
      target: target !== null,
      compared: rated >= 2,
      mvp: target ? this.store.ideation.currentMvp(target.id) !== null : false,
    };
  }

  /** CHG-030: the PM sets a solution's user impact or effort; it is no longer suggested. */
  rate(solutionId: string, field: "impact" | "effort", level: Level, why: string): Solution {
    this.requireSolution(solutionId);
    if (!LEVELS.includes(level)) throw new EngineError(400, "Choose High, Medium or Low");
    this.store.tx(() => this.store.ideation.setRating(solutionId, field, { level, why: why.trim(), suggested: false }));
    return this.view(solutionId);
  }

  /**
   * CHG-030: C4. One compared option becomes the MVP (the first bet), with a reason; the current
   * MVP of this target is superseded, never deleted. The closing line is built in code; one Guide
   * call drafts the core features, v1 exclusions and risks, all suggested.
   */
  async chooseMvp(productId: string, solutionId: string, reason: string): Promise<IdeationBoard> {
    const tree = this.merge.tree(productId);
    const target = this.targetNode(productId, tree);
    if (!target) throw new EngineError(409, "Choose a target opportunity first");
    const idea = this.store.ideation.listIdeas(target.id).find((i) => i.chosen && i.solutionId === solutionId);
    if (!idea) throw new EngineError(400, "The MVP must be one of the options chosen for this target");
    const why = reason.trim();
    if (!why) throw new EngineError(400, "Say in one sentence why this is the first bet");
    const segment = segmentsBehind(this.store, tree, target)[0] ?? null;
    let mvpId = "";
    this.store.tx(() => {
      mvpId = this.store.ideation.addMvp({ productId, opportunityId: target.id, solutionId, reason: why, segment, closingLine: closingLine(segment, target.text, idea.text) });
    });
    await this.draftMvp(mvpId);
    return this.board(productId);
  }

  /** CHG-030: drafts again; only the items still suggested are replaced. */
  async draftMvpAgain(mvpId: string): Promise<IdeationBoard> {
    const mvp = this.requireCurrentMvp(mvpId);
    await this.draftMvp(mvpId);
    return this.board(mvp.productId);
  }

  /** CHG-030 AC-11: the segment the closing line names; the line follows unless the PM edited it. */
  setMvpSegment(mvpId: string, segment: string): IdeationBoard {
    const mvp = this.requireCurrentMvp(mvpId);
    const text = segment.trim() || null;
    this.store.tx(() => {
      this.store.ideation.setMvpSegment(mvpId, text);
      if (!mvp.closingEdited) this.store.ideation.setClosingLine(mvpId, this.lineOf(mvpId), false);
    });
    return this.board(mvp.productId);
  }

  /** CHG-030: the PM edits the closing line; an empty line goes back to the built one. */
  editClosingLine(mvpId: string, text: string): IdeationBoard {
    const mvp = this.requireCurrentMvp(mvpId);
    const line = text.trim();
    this.store.tx(() => this.store.ideation.setClosingLine(mvpId, line || this.lineOf(mvpId), line.length > 0));
    return this.board(mvp.productId);
  }

  addMvpItem(mvpId: string, item: { kind: MvpItemKind; text: string; mitigation?: string | null }): IdeationBoard {
    const mvp = this.requireCurrentMvp(mvpId);
    const text = item.text.trim();
    if (!text) throw new EngineError(400, "Write it first");
    const mitigation = item.kind === "risk" ? item.mitigation?.trim() || null : null;
    this.store.tx(() => this.store.ideation.addMvpItem(mvpId, { kind: item.kind, text, mitigation }));
    return this.board(mvp.productId);
  }

  editMvpItem(itemId: string, text: string, mitigation?: string | null): IdeationBoard {
    const item = this.requireMvpItem(itemId);
    const t = text.trim();
    if (!t) throw new EngineError(400, "It is empty");
    this.store.tx(() => this.store.ideation.editMvpItem(itemId, t, item.kind === "risk" ? (mitigation ?? item.mitigation ?? "").trim() || null : null));
    return this.board(this.requireMvp(item.mvpId).productId);
  }

  deleteMvpItem(itemId: string): IdeationBoard {
    const item = this.requireMvpItem(itemId);
    this.store.tx(() => this.store.ideation.deleteMvpItem(itemId));
    return this.board(this.requireMvp(item.mvpId).productId);
  }

  /** CHG-030 AC-09: a risk of the MVP becomes the team's assumption of that solution, unplaced. */
  riskToAssumption(itemId: string, category: AssumptionCategory = "viability"): IdeationBoard {
    const item = this.requireMvpItem(itemId);
    if (item.kind !== "risk") throw new EngineError(400, "Only a risk can become an assumption");
    if (item.assumptionId) throw new EngineError(409, "This risk is already an assumption");
    if (!CATEGORIES.includes(category)) throw new EngineError(400, "Unknown category");
    const mvp = this.requireMvp(item.mvpId);
    this.store.tx(() => {
      const id = this.store.assumptions.add(mvp.productId, { text: item.text, category, origin: "team", exercise: "premortem" }, mvp.solutionId);
      this.store.ideation.setItemAssumption(itemId, id);
    });
    return this.board(mvp.productId);
  }

  /** CHG-030 AC-07: draftMvp's input: the MVP solution, its story map, the target, goals and guardrails only. */
  draftMvpInput(mvpId: string): DraftMvpInput {
    const mvp = this.requireMvp(mvpId);
    const solution = this.requireSolution(mvp.solutionId);
    const idea = this.store.ideation.getIdea(solution.ideaId)!;
    const tree = this.merge.tree(mvp.productId);
    const target = tree.nodes.find((n) => n.id === mvp.opportunityId);
    if (!target) throw new EngineError(409, "The target of this MVP is no longer in the tree");
    return {
      solution: { text: idea.text, type: idea.type },
      steps: this.store.ideation.listSteps(mvp.solutionId).map((s) => s.text),
      opportunity: target.text,
      quotes: quotesOf(target),
      goals: tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text),
      guardrails: guardrailsOf(tree),
      experiments: experimentsOf(this.store, mvp.productId, mvp.solutionId).map((e) => ({ assumption: e.assumption, criterion: e.criterion, ran: e.ran, outcome: e.outcome, met: e.met })),
    };
  }

  private async draftMvp(mvpId: string): Promise<void> {
    const input = this.draftMvpInput(mvpId);
    try {
      const draft = await this.callModel("draft-mvp", () => this.provider().draftMvp(input, this.settings.callOptions()));
      if (!this.store.ideation.getMvp(mvpId)) return;
      this.store.tx(() =>
        this.store.ideation.replaceSuggestedMvpItems(mvpId, [
          ...draft.coreFeatures.map((text) => ({ kind: "feature" as const, text, mitigation: null })),
          ...draft.exclusions.map((text) => ({ kind: "exclusion" as const, text, mitigation: null })),
          ...draft.risks.map((r) => ({ kind: "risk" as const, text: r.risk, mitigation: r.mitigation })),
        ]),
      );
      this.mvpErrors.delete(mvpId);
    } catch (err) {
      this.mvpErrors.set(mvpId, err instanceof ProviderError ? err.message : "The MVP could not be drafted.");
    }
  }

  /** CHG-042a: the ticked options, with how each solves the target and its story map, for the table. */
  private optionRows(ideas: Idea[]): OptionRow[] {
    return ideas
      .filter((i) => i.chosen && i.solutionId)
      .map((i) => {
        const s = this.store.ideation.getSolution(i.solutionId!);
        return {
          ideaId: i.id,
          solutionId: i.solutionId!,
          text: i.text,
          howItSolves: s?.howItSolves ?? "",
          steps: this.store.ideation.listSteps(i.solutionId!).map((x) => x.text),
          guardrailWarning: s?.guardrailWarning ?? null,
          draftError: this.draftErrors.get(i.solutionId!) ?? null,
          differs: i.critic?.differs ?? null,
        };
      });
  }

  private comparison(ideas: Idea[]): ComparisonRow[] {
    return ideas
      .filter((i) => i.chosen && i.solutionId)
      .map((i) => {
        const s = this.store.ideation.getSolution(i.solutionId!);
        return { ideaId: i.id, solutionId: i.solutionId!, text: i.text, type: i.type, impact: s?.impact ?? null, effort: s?.effort ?? null };
      });
  }

  private mvpView(target: TreeNode, tree: ProductTree): MvpView | null {
    const m = this.store.ideation.currentMvp(target.id);
    if (!m) return null;
    return {
      id: m.id,
      solutionId: m.solutionId,
      solutionText: this.solutionText(m.solutionId),
      reason: m.reason,
      segment: m.segment,
      segments: segmentsBehind(this.store, tree, target),
      closingLine: m.closingLine,
      closingEdited: m.closingEdited,
      items: this.store.ideation.listMvpItems(m.id),
      draftError: this.mvpErrors.get(m.id) ?? null,
    };
  }

  /** The closing line as built from the MVP's segment, its target and its solution. */
  private lineOf(mvpId: string): string {
    const m = this.requireMvp(mvpId);
    const target = this.merge.tree(m.productId).nodes.find((n) => n.id === m.opportunityId);
    return closingLine(m.segment, target?.text ?? "", this.solutionText(m.solutionId));
  }

  private solutionText(solutionId: string): string {
    const s = this.store.ideation.getSolution(solutionId);
    return s ? (this.store.ideation.getIdea(s.ideaId)?.text ?? "") : "";
  }

  private requireMvp(mvpId: string) {
    const m = this.store.ideation.getMvp(mvpId);
    if (!m) throw new EngineError(404, "MVP not found");
    return m;
  }

  /** CHG-050 AC-07: only the current MVP can change; a superseded one is read-only. */
  private requireCurrentMvp(mvpId: string) {
    const m = this.requireMvp(mvpId);
    if (m.supersededAt) throw new EngineError(409, "This MVP is an earlier one and is read-only");
    return m;
  }

  private requireMvpItem(itemId: string) {
    const i = this.store.ideation.getMvpItem(itemId);
    if (!i) throw new EngineError(404, "Item not found");
    this.requireCurrentMvp(i.mvpId); // CHG-050: a superseded MVP's items are read-only
    return i;
  }

  addIdea(productId: string, idea: { text: string; type: IdeaType | null; author?: string | null; lever?: Lever | null; answers?: number | null }): IdeationBoard {
    const target = this.requireTarget(productId);
    const text = idea.text.trim();
    if (!text) throw new EngineError(400, "Write the idea first");
    if (idea.lever && !LEVERS.includes(idea.lever)) throw new EngineError(400, "Unknown lever");
    const answer = this.answerAt(productId, target, idea.answers ?? null);
    this.store.tx(() => {
      this.store.ideation.addIdea(productId, target.id, { text, type: idea.type, origin: "team", author: idea.author?.trim() || null, lever: idea.lever ?? null, answer });
      this.markStale(target.id);
    });
    return this.board(productId);
  }

  /** CHG-042a: moves an idea to a column of the lever wall (any idea), or sets what it answers. */
  placeIdea(ideaId: string, fields: { lever?: Lever | null; answers?: number | null }): IdeationBoard {
    const idea = this.requireIdea(ideaId);
    if (fields.lever && !LEVERS.includes(fields.lever)) throw new EngineError(400, "Unknown lever");
    const tree = this.merge.tree(idea.productId);
    const target = tree.nodes.find((n) => n.id === idea.opportunityId);
    const answer = fields.answers !== undefined && target ? this.answerAt(idea.productId, target, fields.answers) : undefined;
    this.store.tx(() => this.store.ideation.updateIdea(ideaId, { ...(fields.lever !== undefined ? { lever: fields.lever } : {}), ...(answer !== undefined ? { answer } : {}) }));
    return this.board(idea.productId);
  }

  /** CHG-042a: the team rewrites the How-might-we line; it then shows as theirs. */
  setHmw(productId: string, text: string): IdeationBoard {
    const target = this.requireTarget(productId);
    const line = text.trim();
    if (!line) throw new EngineError(400, "Write the line first");
    const meta = this.store.ideation.getMeta(target.id);
    this.store.tx(() => this.store.ideation.saveMeta(target.id, { ...meta, hmw: { text: line, by: "team" } }));
    return this.board(productId);
  }

  /**
   * CHG-042a: what C3 still needs, made once and in order: the How-might-we line, the Explorer's
   * ideas (from the start, owner 2026-11-13), the model's pick of three (ticked when nothing is
   * ticked yet, owner 2026-11-13), and the drafts of the ticked options for the table.
   */
  async prepare(productId: string): Promise<IdeationBoard> {
    const tree = this.merge.tree(productId);
    const target = this.targetNode(productId, tree);
    if (!target) return this.board(productId);
    this.syncSeeds(productId, target.id, tree); // the interview ideas are on the wall before the critic and the pick
    let meta = this.store.ideation.getMeta(target.id);
    if (!meta.hmw && !this.hmwErrors.has(target.id)) await this.writeHmw(productId, target);
    meta = this.store.ideation.getMeta(target.id);
    if (!meta.explored && !this.explorerErrors.has(target.id)) await this.explore(productId);
    meta = this.store.ideation.getMeta(target.id);
    if (meta.criticStale && !this.criticErrors.has(target.id)) await this.critique(productId);
    meta = this.store.ideation.getMeta(target.id);
    if (!meta.pick && !this.pickErrors.has(target.id) && this.store.ideation.listIdeas(target.id).some((i) => i.origin === "team" || i.origin === "explorer")) await this.pick(productId, false);
    for (const i of this.store.ideation.listIdeas(target.id).filter((x) => x.chosen && x.solutionId)) {
      const s = this.store.ideation.getSolution(i.solutionId!);
      if (s && !s.howItSolves && !this.draftErrors.has(s.id)) await this.draft(s.id);
    }
    return this.board(productId);
  }

  /** CHG-042a: Retry or "Write again" for the How-might-we line (the team's own line is replaced only on their click). */
  async rewriteHmw(productId: string): Promise<IdeationBoard> {
    const target = this.requireTarget(productId);
    this.hmwErrors.delete(target.id);
    await this.writeHmw(productId, target);
    return this.board(productId);
  }

  /** CHG-042a: "Pick again" (the PM's action): a new pick, and its three become the ticked ones. */
  async pickAgain(productId: string): Promise<IdeationBoard> {
    const target = this.requireTarget(productId);
    this.pickErrors.delete(target.id);
    await this.pick(productId, true);
    return this.board(productId);
  }

  private async writeHmw(productId: string, target: TreeNode): Promise<void> {
    const provider = this.provider();
    if (!provider.howMightWe) return;
    const tree = this.merge.tree(productId);
    const input: HmwInput = { opportunity: target.text, quotes: evidenceOf(tree, target).map((e) => e.text), productGoal: goalOf(tree) };
    try {
      const line = await this.callModel("hmw", () => provider.howMightWe!(input, this.settings.callOptions()));
      const meta = this.store.ideation.getMeta(target.id);
      this.store.tx(() => this.store.ideation.saveMeta(target.id, { ...meta, hmw: { text: line, by: "model" } }));
      this.hmwErrors.delete(target.id);
    } catch (err) {
      this.hmwErrors.set(target.id, err instanceof ProviderError ? err.message : "The line could not be written.");
    }
  }

  /** The model's pick of three among the ideas on the wall; `retick` makes them the ticked ones. */
  private async pick(productId: string, retick: boolean): Promise<void> {
    const provider = this.provider();
    const target = this.requireTarget(productId);
    if (!provider.pickIdeas) {
      this.pickErrors.set(target.id, "This provider cannot pick: tick three yourself.");
      return;
    }
    const tree = this.merge.tree(productId);
    // Ideas said in interviews (seeds from the tree) are never pre-selected (CHG-010): the pick leaves them out.
    const ideas = this.store.ideation.listIdeas(target.id).filter((i) => !i.dropped && (i.origin === "team" || i.origin === "explorer"));
    if (ideas.length === 0) return;
    const input: PickIdeasInput = { opportunity: target.text, quotes: evidenceOf(tree, target).map((e) => e.text), productGoal: goalOf(tree), ideas: ideas.map((i) => ({ text: i.text, lever: i.lever, ...(i.critic ? { flags: i.critic.flags.map((f) => f.kind) } : {}) })) };
    try {
      const p = await this.callModel("pick-ideas", () => provider.pickIdeas!(input, this.settings.callOptions()));
      const ideaIds = p.ideas.map((n) => ideas[n - 1]!.id);
      const meta = this.store.ideation.getMeta(target.id);
      const ticked = ideas.filter((i) => i.chosen);
      this.store.tx(() => {
        this.store.ideation.saveMeta(target.id, { ...meta, pick: { ideaIds, why: p.why, wrongIf: p.wrongIf } });
        // The model's three come ticked (owner, 2026-11-13): when nothing is ticked yet, or on "Pick again".
        if (retick || ticked.length === 0) {
          for (const i of ticked) if (!ideaIds.includes(i.id)) this.store.ideation.updateIdea(i.id, { chosen: false });
          for (const id of ideaIds) {
            const idea = this.store.ideation.getIdea(id)!;
            this.store.ideation.updateIdea(id, { chosen: true });
            if (!idea.solutionId) this.store.ideation.createSolution(id);
          }
        }
      });
      this.pickErrors.delete(target.id);
    } catch (err) {
      this.pickErrors.set(target.id, err instanceof ProviderError ? err.message : "The model could not pick.");
    }
  }

  /** What a user said at a 1-based position of the target's evidence, or null. */
  private answerAt(productId: string, target: TreeNode, n: number | null): IdeaAnswer | null {
    if (n === null) return null;
    const evidence = evidenceOf(this.merge.tree(productId), target);
    const a = evidence[n - 1];
    if (!a) throw new EngineError(400, "Choose one of the target's quotes");
    return a;
  }

  /** Team ideas can be edited; seeds and Explorer ideas can only be retyped (and chosen). */
  updateIdea(ideaId: string, fields: { text?: string; type?: IdeaType | null; author?: string | null }): IdeationBoard {
    const idea = this.requireIdea(ideaId);
    if (idea.origin !== "team" && (fields.text !== undefined || fields.author !== undefined)) throw new EngineError(400, "Only the team's own ideas can be edited; this one can be retyped or chosen");
    if (fields.text !== undefined && !fields.text.trim()) throw new EngineError(400, "The idea is empty");
    this.store.tx(() => {
      this.store.ideation.updateIdea(ideaId, { ...fields, ...(fields.text !== undefined ? { text: fields.text.trim() } : {}) });
      if (fields.text !== undefined) this.markStale(idea.opportunityId);
    });
    return this.board(idea.productId);
  }

  deleteIdea(ideaId: string): IdeationBoard {
    const idea = this.requireIdea(ideaId);
    if (idea.origin === "user" || idea.origin === "stakeholder") throw new EngineError(400, "Ideas from the tree stay on the board; leave them unchosen");
    this.store.tx(() => {
      this.store.ideation.deleteIdea(ideaId);
      this.markStale(idea.opportunityId);
    });
    return this.board(idea.productId);
  }

  /** Choose (up to three) or unchoose; choosing makes a solution, kept if unchosen later. */
  choose(ideaId: string, chosen: boolean): IdeationBoard {
    const idea = this.requireIdea(ideaId);
    if (chosen && !idea.chosen) {
      const already = this.store.ideation.listIdeas(idea.opportunityId).filter((i) => i.chosen).length;
      if (already >= MAX_CHOSEN) throw new EngineError(409, `Choose at most ${MAX_CHOSEN} ideas`);
    }
    this.store.tx(() => {
      this.store.ideation.updateIdea(ideaId, { chosen });
      if (chosen && !idea.solutionId) this.store.ideation.createSolution(ideaId);
    });
    return this.board(idea.productId);
  }

  /** CHG-042b: Retry after the critic failed. */
  async recritique(productId: string): Promise<IdeationBoard> {
    const target = this.requireTarget(productId);
    this.criticErrors.delete(target.id);
    await this.critique(productId);
    return this.board(productId);
  }

  /**
   * CHG-042b: the critic checks every idea on the wall. An unplaced idea gets its proposed lever
   * and quote (the trio can change them). Its flags never block.
   */
  private async critique(productId: string): Promise<void> {
    const provider = this.provider();
    const target = this.requireTarget(productId);
    const ideas = this.store.ideation.listIdeas(target.id).filter((i) => !i.dropped);
    if (!provider.critiqueIdeas || ideas.length === 0) {
      this.store.tx(() => this.store.ideation.saveMeta(target.id, { ...this.store.ideation.getMeta(target.id), criticStale: false }));
      return;
    }
    const tree = this.merge.tree(productId);
    const evidence = evidenceOf(tree, target);
    const input: CritiqueInput = { opportunity: target.text, quotes: evidence.map((e) => e.text), ideas: ideas.map((i) => ({ text: i.text, lever: i.lever })) };
    try {
      const c = await this.callModel("critic", () => provider.critiqueIdeas!(input, this.settings.callOptions()));
      this.store.tx(() => {
        c.ideas.forEach((row, n) => {
          const idea = ideas[n]!;
          this.store.ideation.setCritic(idea.id, {
            flags: row.flags.map((f) => ({ kind: f.kind, of: f.of ? ideas[f.of - 1]!.id : null })),
            differs: row.differs,
            dependsOn: row.dependsOn.map((d) => ideas[d - 1]!.id),
          });
          if (!idea.lever && row.lever) this.store.ideation.updateIdea(idea.id, { lever: row.lever, ...(row.answers && !idea.answer ? { answer: evidence[row.answers - 1] ?? null } : {}) });
        });
        this.store.ideation.saveMeta(target.id, { ...this.store.ideation.getMeta(target.id), criticStale: false });
      });
      this.criticErrors.delete(target.id);
    } catch (err) {
      this.criticErrors.set(target.id, err instanceof ProviderError ? err.message : "The critic could not answer.");
    }
  }

  private markStale(opportunityId: string): void {
    this.store.ideation.saveMeta(opportunityId, { ...this.store.ideation.getMeta(opportunityId), criticStale: true });
  }

  /**
   * Calls the Solution Explorer once more for the target and adds its ideas.
   * CHG-042b: the critic checks them; an Explorer idea it flags is drafted again once (one more
   * Explorer call), and a failing one is then not shown.
   */
  async explore(productId: string): Promise<IdeationBoard> {
    await this.exploreRound(productId, true);
    return this.board(productId);
  }

  private async exploreRound(productId: string, redraft: boolean): Promise<void> {
    const tree = this.merge.tree(productId);
    const target = this.targetNode(productId, tree);
    if (!target) throw new EngineError(409, "Choose a target opportunity first");
    const input = this.exploreInput(tree, target);
    const before = new Set(this.store.ideation.listIdeas(target.id).map((i) => i.id));
    try {
      const ideas = await this.callModel("explore", () => this.provider().exploreSolutions(input, this.settings.callOptions()));
      this.explorerErrors.delete(target.id);
      const evidence = evidenceOf(tree, target);
      this.store.tx(() => {
        for (const i of ideas) {
          this.store.ideation.addIdea(productId, target.id, { text: i.text, type: i.type, origin: "explorer", lens: i.lens, lever: i.lever, answer: i.answers ? (evidence[i.answers - 1] ?? null) : null, mechanism: i.mechanism, differs: i.differs, riskiest: i.riskiest });
        }
        // CHG-042a: the Explorer runs from the start, once per target; again only on "Ask the Explorer".
        this.store.ideation.saveMeta(target.id, { ...this.store.ideation.getMeta(target.id), explored: true, criticStale: true });
      });
    } catch (err) {
      this.explorerErrors.set(target.id, err instanceof ProviderError ? err.message : "The Explorer could not answer.");
      return;
    }
    const added = new Set(this.store.ideation.listIdeas(target.id).filter((i) => !before.has(i.id)).map((i) => i.id));
    await this.critique(productId);
    const failing = this.store.ideation.listIdeas(target.id).filter((i) => added.has(i.id) && i.critic && i.critic.flags.length > 0);
    if (failing.length === 0) return;
    this.store.tx(() => {
      for (const i of failing) this.store.ideation.deleteIdea(i.id);
      this.markStale(target.id);
    });
    if (redraft) await this.exploreRound(productId, false);
    else await this.critique(productId);
  }

  /** The solution page; the first open drafts it (AC-04). */
  async solution(solutionId: string): Promise<Solution> {
    const s = this.requireSolution(solutionId);
    if (!s.howItSolves && this.store.ideation.listSteps(solutionId).length === 0 && !this.draftErrors.has(solutionId)) await this.draft(solutionId);
    return this.view(solutionId);
  }

  /** Drafts again: only the parts still marked suggested are replaced (AC-07). */
  async draftAgain(solutionId: string): Promise<Solution> {
    this.requireSolution(solutionId);
    await this.draft(solutionId);
    return this.view(solutionId);
  }

  editHow(solutionId: string, text: string): Solution {
    this.requireSolution(solutionId);
    this.store.tx(() => this.store.ideation.setHow(solutionId, text.trim(), false));
    return this.view(solutionId);
  }

  addStep(solutionId: string, text: string): Solution {
    this.requireSolution(solutionId);
    if (!text.trim()) throw new EngineError(400, "The step is empty");
    this.store.tx(() => this.store.ideation.addStep(solutionId, text.trim()));
    return this.view(solutionId);
  }

  editStep(stepId: string, text: string): Solution {
    const solutionId = this.requireStep(stepId);
    if (!text.trim()) throw new EngineError(400, "The step is empty");
    this.store.tx(() => this.store.ideation.editStep(stepId, text.trim()));
    return this.view(solutionId);
  }

  deleteStep(stepId: string): Solution {
    const solutionId = this.requireStep(stepId);
    this.store.tx(() => this.store.ideation.deleteStep(stepId));
    return this.view(solutionId);
  }

  reorderSteps(solutionId: string, ids: string[]): Solution {
    this.requireSolution(solutionId);
    const current = this.store.ideation.listSteps(solutionId).map((s) => s.id);
    if (ids.length !== current.length || ids.some((id) => !current.includes(id))) throw new EngineError(400, "Send every step of this solution once");
    this.store.tx(() => this.store.ideation.reorderSteps(solutionId, ids));
    return this.view(solutionId);
  }

  /** The Explorer's input: the target and its evidence, goals and guardrails, never any idea (AC-02). */
  exploreInput(tree: ProductTree, target: TreeNode): ExploreInput {
    return { opportunity: target.text, quotes: evidenceOf(tree, target).map((e) => e.text), goals: tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text), guardrails: guardrailsOf(tree) };
  }

  /** describeSolution's input: this solution and the target only (AC-09). */
  describeInput(solutionId: string): DescribeInput {
    const s = this.requireSolution(solutionId);
    const idea = this.store.ideation.getIdea(s.ideaId)!;
    const tree = this.merge.tree(idea.productId);
    const target = tree.nodes.find((n) => n.id === idea.opportunityId);
    if (!target) throw new EngineError(409, "The opportunity of this solution is no longer in the tree");
    return { solution: { text: idea.text, type: idea.type }, opportunity: target.text, quotes: quotesOf(target), guardrails: guardrailsOf(tree) };
  }

  private async draft(solutionId: string): Promise<void> {
    const input = this.describeInput(solutionId);
    try {
      const draft = await this.callModel("describe", () => this.provider().describeSolution(input, this.settings.callOptions()));
      const s = this.requireSolution(solutionId);
      this.store.tx(() => {
        // CHG-030: impact and effort follow the same rule: only a suggested one is replaced.
        if (!s.impact || s.impact.suggested) this.store.ideation.setRating(solutionId, "impact", { ...draft.impact, suggested: true });
        if (!s.effort || s.effort.suggested) this.store.ideation.setRating(solutionId, "effort", { ...draft.effort, suggested: true });
        if (!s.howItSolves || s.howSuggested) this.store.ideation.setHow(solutionId, draft.howItSolves, true);
        this.store.ideation.replaceSuggestedSteps(solutionId, draft.steps);
        this.store.ideation.setGuardrailWarning(solutionId, guardrailWarning(draft, input));
      });
      this.draftErrors.delete(solutionId);
    } catch (err) {
      this.draftErrors.set(solutionId, err instanceof ProviderError ? err.message : "The draft could not be written.");
    }
  }

  private view(solutionId: string): Solution {
    const s = this.requireSolution(solutionId);
    const idea = this.store.ideation.getIdea(s.ideaId)!;
    const tree = this.merge.tree(idea.productId);
    const target = tree.nodes.find((n) => n.id === idea.opportunityId);
    return {
      id: s.id,
      productId: idea.productId,
      idea,
      target: target ? { nodeId: target.id, text: target.text, counter: target.counter, quotes: quotesOf(target) } : null,
      howItSolves: s.howItSolves,
      howSuggested: s.howSuggested,
      guardrailWarning: s.guardrailWarning,
      steps: this.store.ideation.listSteps(solutionId),
      draftError: this.draftErrors.get(solutionId) ?? null,
      impact: s.impact,
      effort: s.effort,
    };
  }

  /** Seeds: idea nodes of the tree, labelled by who gave them; added once, never chosen (AC-01). */
  private syncSeeds(productId: string, opportunityId: string, tree: ProductTree): void {
    const present = new Set(this.store.ideation.listIdeas(opportunityId).map((i) => i.sourceNodeId).filter(Boolean));
    const seeds = tree.nodes.filter((n) => n.kind === "idea" && !present.has(n.id));
    if (seeds.length === 0) return;
    this.store.tx(() => {
      for (const n of seeds) {
        const origin = n.evidence.some((e) => e.role === "user") ? "user" : "stakeholder";
        this.store.ideation.addIdea(productId, opportunityId, { text: n.text, type: null, origin, sourceNodeId: n.id });
      }
    });
  }

  private targetNode(productId: string, tree: ProductTree): TreeNode | null {
    const target = this.priorities.log(productId).target;
    return target ? (tree.nodes.find((n) => n.id === target.nodeId) ?? null) : null;
  }

  private requireTarget(productId: string): TreeNode {
    const target = this.targetNode(productId, this.merge.tree(productId));
    if (!target) throw new EngineError(409, "Choose a target opportunity first");
    return target;
  }

  private requireIdea(ideaId: string) {
    const idea = this.store.ideation.getIdea(ideaId);
    if (!idea) throw new EngineError(404, "Idea not found");
    return idea;
  }

  private requireSolution(solutionId: string) {
    const s = this.store.ideation.getSolution(solutionId);
    if (!s) throw new EngineError(404, "Solution not found");
    return s;
  }

  private requireStep(stepId: string): string {
    const solutionId = this.store.ideation.stepSolution(stepId);
    if (!solutionId) throw new EngineError(404, "Step not found");
    return solutionId;
  }

  private provider() {
    return this.registry.get(this.settings.providerId());
  }

  /** One call with the usual timeout and log line; an invalid output is retried once, silently. */
  private async callModel<T>(purpose: "explore" | "describe" | "draft-mvp" | "hmw" | "pick-ideas" | "critic", call: () => Promise<T>): Promise<T> {
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      try {
        return await withTimeout(call(), this.timeoutMs);
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
        return await withTimeout(call(), this.timeoutMs);
      }
    } catch (err) {
      outcome = err instanceof ProviderError ? err.code : "unavailable";
      throw err;
    } finally {
      this.options.onProviderCall?.({ provider: this.settings.providerId(), model: this.settings.callOptions().model, step: -1, purpose, durationMs: Date.now() - started, outcome });
    }
  }
}

/**
 * CHG-030: the skill's closing line, built in code (no model): "To summarize: I'd focus on
 * [target segment], specifically around the pain of [top pain point], and build [MVP] as the
 * first bet."
 */
export function closingLine(segment: string | null, pain: string, mvp: string): string {
  const clean = (t: string) => {
    const s = t.trim().replace(/[.!?]+$/, "");
    // Lowercase the first letter unless it starts an acronym ("NFC tags" stays as it is).
    return /^[A-Z](?![A-Z])/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s;
  };
  return `To summarize: I'd focus on ${segment ? clean(segment) : "the users we heard from"}, specifically around the pain of ${clean(pain)}, and build ${clean(mvp)} as the first bet.`;
}

/**
 * CHG-042a: what the target's users said, numbered. For an opportunity from an interview board,
 * the facts under its stage told by the same users (their words); otherwise its evidence quotes.
 */
export function evidenceOf(tree: ProductTree, target: TreeNode): IdeaAnswer[] {
  const users = target.evidence.filter((e) => e.role === "user" && !e.fromTest);
  const sessions = new Map(users.map((e) => [e.sessionId, e.person]));
  const facts = tree.nodes
    .filter((n) => n.kind === "context" && n.parentId !== null && n.parentId === target.parentId)
    .flatMap((n) => n.evidence.filter((e) => sessions.has(e.sessionId)).map((e) => ({ text: n.text, person: e.person })));
  const out = facts.length > 0 ? facts : users.map((e) => ({ text: e.quote, person: e.person }));
  const seen = new Set<string>();
  return out.filter((a) => !seen.has(a.text) && seen.add(a.text)).slice(0, MAX_EVIDENCE);
}

/** CHG-042b: whether the ticked options can each be built without the others (null until checked, or with fewer than two). */
function independenceOf(ideas: Idea[]): IdeationBoard["independence"] {
  const chosen = ideas.filter((i) => i.chosen);
  if (chosen.length < 2 || chosen.some((i) => !i.critic)) return null;
  for (const a of chosen) {
    const b = chosen.find((x) => x.id !== a.id && a.critic!.dependsOn.includes(x.id));
    if (b) return { ok: false, pair: [a.text, b.text] };
  }
  return { ok: true };
}

/** CHG-042a: the product goal(s), as one line, or null. */
function goalOf(tree: ProductTree): string | null {
  const goals = tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text);
  return goals.length ? goals.join("; ") : null;
}

function quotesOf(n: TreeNode): string[] {
  return n.evidence
    .filter((e) => e.role === "user")
    .slice(0, MAX_QUOTES)
    .map((e) => e.quote);
}

function typeWarning(ideas: Idea[]): string | null {
  const types = ideas.filter((i) => i.chosen && i.type).map((i) => i.type!);
  const repeated = types.find((t, i) => types.indexOf(t) !== i);
  return repeated ? `More than one chosen idea is ${repeated}. Compare different approaches before you commit.` : null;
}

/** Fixed patterns filled with the target's text: no model, nothing invented. */
function thinkingPrompts(opportunity: string): string[] {
  const o = opportunity.replace(/[.!?]+$/, "");
  return [
    `How might we make “${o}” disappear entirely?`,
    `How might we solve “${o}” for someone in a hurry?`,
    `How might we solve “${o}” before they arrive?`,
    "Another industry: who already solves something like this well, and how?",
    "Remove a constraint: what would we do if the obvious limit were gone?",
    "Invert the problem: what would make it impossible for this to happen at all?",
    "Change the business model: what if someone else paid, or paid at a different moment?",
  ];
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
