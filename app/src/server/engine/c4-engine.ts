import { CATEGORIES, CATEGORY_QUESTION, METS, type AssumptionCategory, type C4Board, type C4Experiment, type EvidenceLevel, type Importance, type Met, type SuccessCriterion } from "../../shared/types.ts";
import { type CriticalPickInput, MAX_CRITICAL } from "../providers/c4.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import type { AssumptionsEngine } from "./assumptions-engine.ts";
import type { IdeationEngine } from "./ideation-engine.ts";
import type { MappingEngine } from "./mapping-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";
import type { TestingEngine } from "./testing-engine.ts";

export interface C4EngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

/**
 * CHG-043: C4, the assumptions and experiments for the three options, built on what exists:
 * assumptions (CHG-011), their place on the map (CHG-012) and tests (CHG-013b). The table only
 * writes; the matrix chooses (one or two per option, in "test first"; the model's pick comes
 * ticked); each critical assumption gets one quick experiment and its result; one solution goes
 * forward as the MVP (CHG-030).
 */
export class C4Engine {
  private readonly pickErrors = new Map<string, string>();
  private readonly timeoutMs: number;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly ideation: IdeationEngine,
    private readonly assumptions: AssumptionsEngine,
    private readonly mapping: MappingEngine,
    private readonly testing: TestingEngine,
    private readonly options: C4EngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  board(productId: string): C4Board {
    const ideas = this.ideation.board(productId);
    const chosen = ideas.ideas.filter((i) => i.chosen && i.solutionId);
    const ids = new Set(chosen.map((i) => i.solutionId!));
    const all = this.store.assumptions.list(productId).filter((a) => a.solutionIds.some((id) => ids.has(id)));
    // CHG-053: the Explorer's riskiest assumption is offered until the trio has added it.
    const has = (solutionId: string, text: string) => all.some((a) => a.solutionIds.includes(solutionId) && same(a.text, text));
    const solutions = chosen.map((i) => {
      const s = this.store.ideation.getSolution(i.solutionId!);
      return { id: i.solutionId!, text: i.text, impact: s?.impact ?? null, effort: s?.effort ?? null, riskiest: i.riskiest && !has(i.solutionId!, i.riskiest) ? i.riskiest : null };
    });
    const positions = this.store.assumptions.positions(productId);
    const tests = this.store.testing.list(productId);
    const latest = new Map<string, (typeof tests)[number]>();
    for (const t of tests) latest.set(t.assumptionId, t);
    const table = CATEGORIES.map((category) => ({
      category,
      question: CATEGORY_QUESTION[category],
      cells: Object.fromEntries(solutions.map((s) => [s.id, all.filter((a) => a.category === category && a.solutionIds.includes(s.id)).map((a) => ({ id: a.id, text: a.text }))])),
    }));
    const map = all.map((a) => {
      const p = positions.get(a.id);
      return { id: a.id, text: a.text, category: a.category, solutionIds: a.solutionIds.filter((id) => ids.has(id)), importance: p?.importance ?? null, evidence: p?.evidence ?? null, testFirst: p?.testFirst ?? false, met: latest.get(a.id)?.met ?? null };
    });
    const page = this.testing.page(productId, null);
    const errors = new Map(page.items.map((i) => [i.assumption.id, i.ideasError]));
    const experiments: C4Experiment[] = map
      .filter((a) => a.testFirst)
      .map((a) => {
        const t = latest.get(a.id);
        return {
          assumptionId: a.id,
          text: a.text,
          solutionIds: a.solutionIds,
          test: t ? { id: t.id, plan: t.plan, criterion: t.criterion, originalCriterion: t.originalCriterion, suggested: t.origin === "guide" && !t.edited, outcome: t.outcome, met: t.met } : null,
          error: errors.get(a.id) ?? null,
        };
      });
    const pick = this.store.getC4Pick(productId);
    const pickPending = solutions.some(
      (s) => !(pick?.bySolution[s.id]?.length) && !map.some((a) => a.testFirst && a.solutionIds.includes(s.id)) && map.some((a) => a.solutionIds.includes(s.id) && a.importance === "high" && a.evidence === "little"),
    );
    // CHG-053: one suggestion per cell, and each solution's help state.
    const suggestions: C4Board["suggestions"] = {};
    const help: C4Board["help"] = {};
    for (const s of solutions) {
      const panel = this.assumptions.board(productId, s.id);
      help[s.id] = { asked: panel.suggestions !== null, error: panel.panelError, premortem: panel.devilAvailable };
      const cells: C4Board["suggestions"][string] = {};
      for (const c of this.candidates(productId, s.id)) if (!cells[c.category]) cells[c.category] = { text: c.text, origin: c.origin };
      suggestions[s.id] = cells;
    }
    return {
      productId,
      target: ideas.target?.text ?? null,
      productGoal: ideas.goals.length ? ideas.goals.join(" · ") : null,
      solutions,
      table,
      suggestions,
      help,
      map,
      pick,
      pickError: this.pickErrors.get(productId) ?? null,
      pickPending,
      experiments,
      mvpSolutionId: ideas.mvp?.solutionId ?? null,
    };
  }

  /** The table view: the trio writes an assumption in a category for one option. */
  addAssumption(productId: string, solutionId: string, category: AssumptionCategory, text: string): C4Board {
    if (!CATEGORIES.includes(category)) throw new EngineError(400, "Unknown category");
    this.assumptions.add(productId, { solutionId, text, category, origin: "team", exercise: "check" });
    return this.board(productId);
  }

  /**
   * CHG-053: the suggestions not added yet for one solution, in order: the Devil's Advocate's
   * reasons (they answer the trio's own "What could make it fail?"), then the Guide's per story
   * step and its line checks. Each keeps what `add` needs.
   */
  private candidates(productId: string, solutionId: string): { text: string; category: AssumptionCategory; origin: "guide" | "devil"; exercise: "walk" | "check" | "premortem"; stepId: string | null }[] {
    const panel = this.assumptions.board(productId, solutionId);
    const mine = panel.assumptions;
    const out = [
      ...(panel.devilReasons?.map((x) => ({ ...x, origin: "devil" as const, exercise: "premortem" as const, stepId: null })) ?? []),
      ...(panel.suggestions?.steps.flatMap((st) => st.suggestions.map((x) => ({ ...x, origin: "guide" as const, exercise: "walk" as const, stepId: st.stepId }))) ?? []),
      ...(panel.suggestions?.checks.map((x) => ({ ...x, origin: "guide" as const, exercise: "check" as const, stepId: null })) ?? []),
    ];
    return out.filter((c) => !mine.some((a) => same(a.text, c.text)));
  }

  /** CHG-053: the Guide once for each solution that has no suggestions yet (a solution with no story map is left out). */
  async suggestAll(productId: string, solutionId: string | null = null): Promise<C4Board> {
    const b = this.board(productId);
    for (const s of b.solutions) {
      if (solutionId ? s.id !== solutionId : b.help[s.id]!.asked || b.help[s.id]!.error) continue;
      try {
        await this.assumptions.suggest(productId, s.id);
      } catch (err) {
        if (!(err instanceof EngineError)) throw err; // e.g. no story map yet: the cells keep "+ add"
      }
    }
    return this.board(productId);
  }

  /** CHG-053: "+ add" on a cell's suggestion: it becomes the solution's assumption of that kind. */
  addSuggestion(productId: string, solutionId: string, category: AssumptionCategory): C4Board {
    if (!CATEGORIES.includes(category)) throw new EngineError(400, "Unknown category");
    const c = this.candidates(productId, solutionId).find((x) => x.category === category);
    if (!c) throw new EngineError(409, "No suggestion left in that cell");
    this.assumptions.add(productId, { solutionId, text: c.text, category, origin: c.origin, exercise: c.exercise, stepId: c.stepId });
    return this.board(productId);
  }

  /**
   * CHG-053: "What could make it fail?": the trio's own reason first (CHG-011: the Devil's Advocate
   * only after the team's round), then the model's reasons as suggestions in their cells.
   */
  async preMortem(productId: string, solutionId: string, text: string, category: AssumptionCategory): Promise<C4Board> {
    if (!CATEGORIES.includes(category)) throw new EngineError(400, "Unknown category");
    this.assumptions.add(productId, { solutionId, text, category, origin: "team", exercise: "premortem" });
    await this.assumptions.preMortem(productId, solutionId);
    return this.board(productId);
  }

  /** The matrix: the trio places an assumption (CHG-012). */
  place(productId: string, id: string, importance: Importance | null, evidence: EvidenceLevel | null): C4Board {
    this.mapping.place(id, importance, evidence, null);
    return this.board(productId);
  }

  /** The matrix: tick a critical assumption; only in "test first", at most two per option. */
  tick(productId: string, id: string, ticked: boolean): C4Board {
    if (ticked) {
      const b = this.board(productId);
      const a = b.map.find((x) => x.id === id);
      if (!a) throw new EngineError(404, "Assumption not found");
      for (const s of a.solutionIds) {
        if (b.map.filter((x) => x.testFirst && x.id !== id && x.solutionIds.includes(s)).length >= MAX_CRITICAL) throw new EngineError(409, `At most ${MAX_CRITICAL} per option`);
      }
    }
    this.mapping.testFirst(id, ticked, null);
    return this.board(productId);
  }

  /**
   * What C4 still needs, made once: the model's pick of critical assumptions, for an option with
   * test-first candidates, nothing ticked and no pick yet (ticked, owner 2026-11-13), and a
   * suggested experiment for each ticked one.
   */
  async prepare(productId: string): Promise<C4Board> {
    let b = this.board(productId);
    if (b.pickPending && !this.pickErrors.has(productId)) await this.pick(productId, false);
    b = this.board(productId);
    for (const e of b.experiments.filter((x) => !x.test && !x.error)) {
      await this.testing.suggest(e.assumptionId, null);
      if (this.store.testing.ideas(e.assumptionId)?.length) this.testing.useIdea(e.assumptionId, 0, null);
    }
    return this.board(productId);
  }

  /** "Pick again" (the trio's action): a new pick, and its assumptions become the ticked ones. */
  async pickAgain(productId: string): Promise<C4Board> {
    this.pickErrors.delete(productId);
    await this.pick(productId, true);
    return this.prepare(productId);
  }

  private async pick(productId: string, retick: boolean): Promise<void> {
    const provider = this.registry.get(this.settings.providerId());
    if (!provider.pickCritical) {
      this.pickErrors.set(productId, "This provider cannot pick: tick them yourself.");
      return;
    }
    const b = this.board(productId);
    const cands = candidates(b);
    const byId = new Map(b.map.map((a) => [a.id, a]));
    const input: CriticalPickInput = {
      opportunity: b.target ?? "",
      solutions: b.solutions.map((s, i) => ({ text: s.text, assumptions: cands[i]!.map((id) => ({ text: byId.get(id)!.text, category: byId.get(id)!.category })) })),
    };
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      const once = () => withTimeout(provider.pickCritical!(input, this.settings.callOptions()), this.timeoutMs);
      let p;
      try {
        p = await once();
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
        p = await once();
      }
      const bySolution: Record<string, string[]> = {};
      const why: Record<string, string> = {};
      // What is already shown stays: without "Pick again", an option already picked or ticked keeps its pick.
      const settled = (id: string) => !retick && (!!b.pick?.bySolution[id]?.length || b.map.some((a) => a.testFirst && a.solutionIds.includes(id)));
      b.solutions.forEach((s, i) => {
        const keep = settled(s.id) && b.pick?.bySolution[s.id];
        bySolution[s.id] = keep ? b.pick!.bySolution[s.id]! : p.solutions[i]!.assumptions.map((n) => cands[i]![n - 1]!);
        why[s.id] = keep ? (b.pick!.why[s.id] ?? "") : p.solutions[i]!.why;
      });
      this.store.tx(() => {
        this.store.saveC4Pick(productId, { bySolution, why });
        for (const s of b.solutions) {
          const ticked = b.map.filter((a) => a.testFirst && a.solutionIds.includes(s.id));
          if (settled(s.id)) continue;
          for (const a of ticked) if (!bySolution[s.id]!.includes(a.id)) this.store.assumptions.setTestFirst(a.id, false);
          for (const id of bySolution[s.id]!) this.store.assumptions.setTestFirst(id, true);
        }
      });
      this.pickErrors.delete(productId);
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The model could not pick.");
      outcome = e.code;
      this.pickErrors.set(productId, e.message);
    } finally {
      this.options.onProviderCall?.({ provider: this.settings.providerId(), model: this.settings.callOptions().model, step: -1, purpose: "critical-pick", durationMs: Date.now() - started, outcome });
    }
  }

  /** The experiment's plan and "success if": suggested until the trio edits them; fixed once a result is written (the original kept). */
  setExperiment(productId: string, testId: string, plan: string, criterion: SuccessCriterion): C4Board {
    const t = this.requireTest(productId, testId);
    this.testing.updateTest(testId, { type: t.type, plan, participants: t.participants, criterion }, true, null);
    return this.board(productId);
  }

  /** What happened and whether it met its criterion, set by the trio; writing a result starts the test. */
  setOutcome(productId: string, testId: string, outcome: string | null, met: Met | null): C4Board {
    const t = this.requireTest(productId, testId);
    if (met !== null && !METS.includes(met)) throw new EngineError(400, "Met is yes, no or unclear");
    const text = outcome?.trim() || null;
    this.store.tx(() => {
      if ((text || met) && t.state === "planned") this.store.testing.start(testId);
      this.store.testing.setOutcome(testId, text, met);
    });
    return this.board(productId);
  }

  /**
   * One solution goes forward: it is the MVP (CHG-030), with the trio's reason. CHG-046: one
   * decision, so it is also the solution going forward (CHG-013b) that the intent.md is for.
   */
  async goForward(productId: string, solutionId: string, reason: string): Promise<C4Board> {
    if (!reason.trim()) throw new EngineError(400, "Say in one sentence why this solution");
    this.testing.choose(productId, solutionId, reason.trim());
    await this.ideation.chooseMvp(productId, solutionId, reason.trim());
    return this.board(productId);
  }

  private requireTest(productId: string, testId: string) {
    const t = this.store.testing.get(testId);
    if (!t || t.productId !== productId) throw new EngineError(404, "Experiment not found");
    return t;
  }
}

/** CHG-053: two texts are the same assumption when they match once case and spacing are ignored. */
function same(a: string, b: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
}

/** Per option, in order: its assumptions placed as important with little evidence (the "test first" quadrant). */
function candidates(b: C4Board): string[][] {
  return b.solutions.map((s) => b.map.filter((a) => a.solutionIds.includes(s.id) && a.importance === "high" && a.evidence === "little").map((a) => a.id));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
