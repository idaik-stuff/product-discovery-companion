import {
  CATEGORIES,
  type AssumptionCategory,
  type AssumptionExercise,
  type AssumptionSuggestions,
  type AssumptionsBoard,
  type NodeKind,
  type PreMortemInput,
  type SuggestAssumptionsInput,
  type TreeNode,
} from "../../shared/types.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import type { IdeationEngine } from "./ideation-engine.ts";
import type { MergeEngine } from "./merge-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";

/**
 * CHG-032: the step 4 "no data" card (CHG-031) names the beliefs with nothing behind them; its
 * node is offered as one strategy assumption, a viability one.
 */
const STRATEGY_CATEGORY: AssumptionCategory = "viability";

const QUESTIONS: Record<AssumptionCategory, string> = {
  desirability: "What must be true for people to want",
  usability: "What must be true for people to manage to use",
  feasibility: "What must be true for us to build and run",
  viability: "What must be true for the business to gain from",
  ethics: "What would have to go right for nobody to be harmed by",
};

export interface AssumptionsEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

/**
 * CHG-011: assumption ideation for the chosen solutions. Process in code: categories, exercises,
 * nothing added without the PM, the Devil's Advocate only after the team's round, merges that keep
 * links, coverage per solution, and the isolation of both agents (inputs built here).
 */
export class AssumptionsEngine {
  private readonly suggestions = new Map<string, AssumptionSuggestions>();
  private readonly devil = new Map<string, { text: string; category: AssumptionCategory }[]>();
  private readonly errors = new Map<string, string>();
  private readonly timeoutMs: number;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly merge: MergeEngine,
    private readonly ideation: IdeationEngine,
    private readonly options: AssumptionsEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  board(productId: string, solutionId: string | null): AssumptionsBoard {
    const solutions = this.chosen(productId);
    const current = solutionId ? solutions.find((s) => s.id === solutionId) : solutions[0];
    if (solutionId && !current) throw new EngineError(404, "That solution is not chosen in this product");
    const all = this.store.assumptions.list(productId);
    const tree = this.merge.tree(productId);
    const added = new Set(all.map((a) => a.sourceNodeId).filter(Boolean));
    const strategyOffers = tree.nodes
      .filter((n) => this.isNoDataNode(n) && !added.has(n.id))
      .map((n) => ({ nodeId: n.id, kind: n.kind, text: n.text }));
    const coverage = solutions.map((s) => ({
      solutionId: s.id,
      missing: CATEGORIES.filter((c) => !all.some((a) => a.solutionIds.includes(s.id) && a.category === c)),
    }));
    if (!current) {
      return { productId, solutions: [], current: null, assumptions: [], strategyOffers, coverage, thinkingPrompts: [], devilAvailable: false, suggestions: null, devilReasons: null, panelError: null };
    }
    const sol = this.store.ideation.getSolution(current.id)!;
    const steps = this.store.ideation.listSteps(current.id).map((s) => ({ id: s.id, text: s.text }));
    const mine = all.filter((a) => a.solutionIds.includes(current.id));
    return {
      productId,
      solutions,
      current: { id: current.id, text: current.text, howItSolves: sol.howItSolves, steps },
      assumptions: mine,
      strategyOffers,
      coverage,
      thinkingPrompts: CATEGORIES.map((c) => ({ category: c, question: `${QUESTIONS[c]} “${current.text}”?` })),
      devilAvailable: mine.some((a) => a.exercise === "premortem" && a.origin === "team"),
      suggestions: this.suggestions.get(current.id) ?? null,
      devilReasons: this.devil.get(current.id) ?? null,
      panelError: this.errors.get(current.id) ?? null,
    };
  }

  /** Adds an assumption for a chosen solution: the team's own, or one the PM took from a panel. */
  add(
    productId: string,
    a: { solutionId: string; text: string; category: AssumptionCategory; origin: "team" | "guide" | "devil"; exercise: Exclude<AssumptionExercise, "strategy">; stepId?: string | null },
  ): { board: AssumptionsBoard; addedId: string } {
    this.requireChosen(productId, a.solutionId);
    const text = a.text.trim();
    if (!text) throw new EngineError(400, "Write the assumption first");
    if (a.stepId && !this.store.ideation.listSteps(a.solutionId).some((s) => s.id === a.stepId)) throw new EngineError(400, "That step is not in this solution's story map");
    if (a.exercise === "walk" && !a.stepId) throw new EngineError(400, "A story map assumption belongs to a step");
    let addedId = "";
    this.store.tx(() => {
      addedId = this.store.assumptions.add(productId, { text, category: a.category, origin: a.origin, exercise: a.exercise, storyStepId: a.exercise === "walk" ? a.stepId : null }, a.solutionId);
    });
    return { board: this.board(productId, a.solutionId), addedId };
  }

  /** CHG-032: the step 4 "no data" node becomes an assumption, linked to the node. */
  addStrategy(productId: string, solutionId: string, nodeId: string): AssumptionsBoard {
    this.requireChosen(productId, solutionId);
    const node = this.merge.tree(productId).nodes.find((n) => n.id === nodeId);
    if (!node || !this.isNoDataNode(node)) throw new EngineError(400, "Only the step 4 beliefs with no data can be added here");
    this.store.tx(() => this.store.assumptions.add(productId, { text: node.text, category: STRATEGY_CATEGORY, origin: "strategy", exercise: "strategy", sourceNodeId: node.id }, solutionId));
    return this.board(productId, solutionId);
  }

  /** CHG-032: a node made from the step 4 "no data" card (CHG-031). */
  private isNoDataNode(n: TreeNode): boolean {
    return n.evidence.some((e) => this.store.getCard(e.sessionId, e.cardId)?.meta?.noData === true);
  }

  update(id: string, text: string, category: AssumptionCategory, solutionId: string | null): AssumptionsBoard {
    const a = this.requireAssumption(id);
    if (!text.trim()) throw new EngineError(400, "The assumption is empty");
    this.store.tx(() => this.store.assumptions.update(id, text.trim(), category));
    return this.board(a.product_id, solutionId);
  }

  delete(id: string, solutionId: string | null, confirmed = false): AssumptionsBoard {
    const a = this.requireAssumption(id);
    // CHG-013b: an assumption with tests is deleted only once the PM confirms, told how many.
    const tests = this.store.testing.countFor(id);
    if (tests > 0 && !confirmed) throw new EngineError(409, `This assumption has ${tests === 1 ? "1 test" : `${tests} tests`}. Delete it and its tests?`);
    this.store.tx(() => this.store.assumptions.delete(id));
    return this.board(a.product_id, solutionId);
  }

  /** "Also for…": link or unlink another chosen solution; two or more = test once. */
  link(id: string, solutionId: string, linked: boolean, currentSolutionId: string | null): AssumptionsBoard {
    const a = this.requireAssumption(id);
    this.requireChosen(a.product_id, solutionId);
    this.store.tx(() => (linked ? this.store.assumptions.link(id, solutionId) : this.store.assumptions.unlink(id, solutionId)));
    return this.board(a.product_id, currentSolutionId);
  }

  /** AC-07: merges a duplicate into the kept assumption; links move over, the duplicate is hidden. */
  mergeInto(duplicateId: string, keptId: string, solutionId: string | null): AssumptionsBoard {
    const dup = this.requireAssumption(duplicateId);
    const kept = this.requireAssumption(keptId);
    if (dup.id === kept.id || dup.product_id !== kept.product_id || dup.merged_into || kept.merged_into) throw new EngineError(400, "Merge two different live assumptions of the same product");
    this.store.tx(() => this.store.assumptions.merge(duplicateId, keptId));
    return this.board(dup.product_id, solutionId);
  }

  /** The Guide panel: suggestions per step and the two line checks, kept until the PM adds some. */
  async suggest(productId: string, solutionId: string): Promise<AssumptionsBoard> {
    const input = this.suggestInput(productId, solutionId);
    try {
      const result = await this.callModel("suggest-assumptions", () => this.provider().suggestAssumptions(input, this.settings.callOptions()));
      const steps = this.store.ideation.listSteps(solutionId);
      this.suggestions.set(solutionId, { steps: result.steps.map((s, i) => ({ stepId: steps[i]!.id, ...s })), checks: result.checks });
      this.errors.delete(solutionId);
    } catch (err) {
      this.errors.set(solutionId, err instanceof ProviderError ? err.message : "The Guide could not answer.");
    }
    return this.board(productId, solutionId);
  }

  /** The Devil's Advocate panel, only after the team's own pre-mortem round (AC-05). */
  async preMortem(productId: string, solutionId: string): Promise<AssumptionsBoard> {
    if (!this.board(productId, solutionId).devilAvailable) throw new EngineError(409, "Write the team's own pre-mortem reasons first");
    const input = this.preMortemInput(productId, solutionId);
    try {
      const reasons = await this.callModel("pre-mortem", () => this.provider().preMortem(input, this.settings.callOptions()));
      this.devil.set(solutionId, reasons);
      this.errors.delete(solutionId);
    } catch (err) {
      this.errors.set(solutionId, err instanceof ProviderError ? err.message : "The Devil's Advocate could not answer.");
    }
    return this.board(productId, solutionId);
  }

  /** AC-09: this solution, its story map, the target and goals; never a written assumption or another solution. */
  suggestInput(productId: string, solutionId: string): SuggestAssumptionsInput {
    const { solution, steps, target, tree } = this.context(productId, solutionId);
    if (steps.length === 0) throw new EngineError(409, "Write the solution's story map first");
    return { solution: solution.text, howItSolves: this.store.ideation.getSolution(solutionId)!.howItSolves, steps, opportunity: target.text, goals: tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text) };
  }

  /** AC-02: the solution, its story map and the target's evidence rows; never the team's or the Guide's work. */
  preMortemInput(productId: string, solutionId: string): PreMortemInput {
    const { solution, steps, target } = this.context(productId, solutionId);
    return { solution: solution.text, steps, evidence: target.evidence.map((e) => ({ quote: e.quote, person: e.person, role: e.role })) };
  }

  private context(productId: string, solutionId: string) {
    const solution = this.requireChosen(productId, solutionId);
    const idea = this.store.ideation.getIdea(this.store.ideation.getSolution(solutionId)!.ideaId)!;
    const tree = this.merge.tree(productId);
    const target = tree.nodes.find((n) => n.id === idea.opportunityId);
    if (!target) throw new EngineError(409, "The opportunity of this solution is no longer in the tree");
    return { solution, steps: this.store.ideation.listSteps(solutionId).map((s) => s.text), target, tree };
  }

  /** The chosen solutions of the current target, in board order; CHG-030: the MVP first. */
  private chosen(productId: string): { id: string; text: string }[] {
    const board = this.ideation.board(productId);
    const mvp = board.mvp?.solutionId;
    const list = board.ideas.filter((i) => i.chosen && i.solutionId).map((i) => ({ id: i.solutionId!, text: i.text }));
    return [...list.filter((s) => s.id === mvp), ...list.filter((s) => s.id !== mvp)];
  }

  private requireChosen(productId: string, solutionId: string): { id: string; text: string } {
    const s = this.chosen(productId).find((x) => x.id === solutionId);
    if (!s) throw new EngineError(400, "That solution is not chosen in this product");
    return s;
  }

  private requireAssumption(id: string) {
    const a = this.store.assumptions.get(id);
    if (!a) throw new EngineError(404, "Assumption not found");
    return a;
  }

  private provider() {
    return this.registry.get(this.settings.providerId());
  }

  private async callModel<T>(purpose: "suggest-assumptions" | "pre-mortem", call: () => Promise<T>): Promise<T> {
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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
