import {
  TEST_TYPES,
  VERDICTS,
  LEARNING_DECISIONS,
  type LearningDecision,
  type AssumptionTest,
  type CompareColumn,
  type SolutionDecision,
  type SuccessCriterion,
  type SuggestTestsInput,
  type TestIdea,
  type TestingItem,
  type TestingPage,
  type TestingState,
  type TestType,
  type Verdict,
} from "../../shared/types.ts";
import { TEST_TYPE_LABEL, criterionMet, expectedVerdict } from "../../shared/testing.ts";
import { FIRST_STEP_OF_BLOCK, PAINS_STEP } from "../../shared/steps.ts";

/** CHG-015b: at most this many statements per person and test. */
const MAX_TEST_STATEMENTS = 10;
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { StoredTest } from "../storage/testing-store.ts";
import type { Store } from "../storage/store.ts";
import type { IdeationEngine } from "./ideation-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";

export interface TestingEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

export interface TestCardInput {
  type: TestType;
  plan: string;
  participants: string;
  criterion: SuccessCriterion;
}

/**
 * CHG-013b: assumption testing. Process in code: test cards for test-first assumptions, the
 * criterion fixed once a test starts, criterion met computed from the numbers, the verdict left
 * to the PM, Guide ideas generated once per assumption, Compare, and the solution decision
 * (never blocked). Results never call a model.
 */
export class TestingEngine {
  private readonly errors = new Map<string, string>();
  private readonly timeoutMs: number;
  /** A warning from the latest choice, shown once on the page that answers it. */
  private warning: string | null = null;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly ideation: IdeationEngine,
    private readonly options: TestingEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  /** AC-01: the test-first assumptions of the chosen solutions, per solution or all. */
  page(productId: string, solutionId: string | null): TestingPage {
    const solutions = this.chosen(productId);
    if (solutionId && !solutions.some((s) => s.id === solutionId)) throw new EngineError(404, "That solution is not chosen in this product");
    const chosenIds = new Set(solutions.map((s) => s.id));
    const positions = this.store.assumptions.positions(productId);
    const tests = this.store.testing.list(productId);
    // Test first, or already tested (CHG-015a: Move to Some evidence leaves the test-first quadrant).
    const tested = new Set(tests.map((t) => t.assumptionId));
    const testFirst = this.store.assumptions
      .list(productId)
      .filter((a) => (positions.get(a.id)?.testFirst || tested.has(a.id)) && a.solutionIds.some((id) => chosenIds.has(id)))
      .map((a) => ({ ...a, solutionIds: a.solutionIds.filter((id) => chosenIds.has(id)) }));

    const itemOf = (a: (typeof testFirst)[number]): TestingItem => {
      const own = tests.filter((t) => t.assumptionId === a.id).map(toTest);
      return {
        assumption: a,
        ...stateOf(own),
        tests: own,
        ideas: this.store.testing.ideas(a.id),
        ideasError: this.errors.get(a.id) ?? null,
        evidence: positions.get(a.id)?.evidence ?? null,
      };
    };
    const items = testFirst.filter((a) => !solutionId || a.solutionIds.includes(solutionId)).map(itemOf);

    // AC-09: an assumption's verdict counts for every solution it is linked to.
    const compare: CompareColumn[] = solutions.map((s) => {
      const assumptions = testFirst
        .filter((a) => a.solutionIds.includes(s.id))
        .map((a) => {
          const { state, verdict } = itemOf(a);
          return { id: a.id, text: a.text, state, verdict };
        });
      const supported = assumptions.filter((a) => a.verdict === "supported").length;
      const refuted = assumptions.filter((a) => a.verdict === "refuted").length;
      return { solutionId: s.id, text: s.text, assumptions, supported, refuted, open: assumptions.length - supported - refuted, dropped: s.dropped };
    });

    const decisions = this.decisions(productId);
    const warning = this.warning;
    this.warning = null;
    const target = this.ideation.board(productId).target;
    return {
      productId,
      solutions: solutions.map(({ id, text }) => ({ id, text })),
      solutionId,
      items,
      compare,
      current: decisions.find((d) => !d.supersededBy) ?? null,
      decisions,
      warning,
      // CHG-015a, AC-06: every chosen solution dropped: the way back to ideation is shown, nothing is decided.
      allDropped: solutions.length > 0 && solutions.every((s) => s.dropped),
      questioning: target ? this.store.testing.questioning(target.nodeId) : [],
    };
  }

  /** AC-02: a new Planned card for a test-first assumption; N and M are required, 0 < N ≤ M. */
  addTest(assumptionId: string, card: TestCardInput, solutionId: string | null): TestingPage {
    const a = this.requireTestFirst(assumptionId);
    const valid = validCard(card);
    this.store.tx(() => this.store.testing.add(assumptionId, { ...valid, origin: "team" }));
    return this.page(a.product_id, solutionId);
  }

  /** AC-06: a Guide idea becomes a Planned card only on Use; it stays "suggested" until edited. */
  useIdea(assumptionId: string, index: number, solutionId: string | null): TestingPage {
    const a = this.requireTestFirst(assumptionId);
    const idea = this.store.testing.ideas(assumptionId)?.[index];
    if (!idea) throw new EngineError(404, "That idea is not there any more");
    this.store.tx(() => this.store.testing.add(assumptionId, { ...idea, origin: "guide" }));
    return this.page(a.product_id, solutionId);
  }

  /**
   * AC-03: before the test starts, every field can change. Once it runs, the criterion is fixed:
   * changing it needs `changeCriterion`, which keeps the one agreed before (the first time).
   */
  updateTest(testId: string, card: TestCardInput, changeCriterion: boolean, solutionId: string | null): TestingPage {
    const t = this.requireTest(testId);
    const valid = validCard(card);
    const criterionChanged = !sameCriterion(valid.criterion, t.criterion);
    if (criterionChanged && t.state !== "planned" && !changeCriterion) throw new EngineError(409, "The criterion is fixed once the test has started. Use Change criterion to change it.");
    const originalCriterion = criterionChanged && t.state !== "planned" ? (t.originalCriterion ?? t.criterion) : t.originalCriterion;
    const edited = t.edited || valid.type !== t.type || valid.plan !== t.plan || valid.participants !== t.participants || criterionChanged;
    this.store.tx(() => this.store.testing.update(testId, { ...valid, originalCriterion, edited }));
    return this.page(t.productId, solutionId);
  }

  start(testId: string, solutionId: string | null): TestingPage {
    const t = this.requireTest(testId);
    if (t.state !== "planned") throw new EngineError(409, "This test has already started");
    this.store.tx(() => this.store.testing.start(testId));
    return this.page(t.productId, solutionId);
  }

  /**
   * AC-07, AC-08: the result and what was learned; the verdict is the PM's. CHG-015a: it ends with
   * the team's decision (required); Drop drops the chosen solutions the assumption belongs to; a
   * result may question the opportunity itself, with a reason.
   */
  learn(
    testId: string,
    result: { n: number; m: number; learning: string; verdict: Verdict; decision?: LearningDecision | null; questionsReason?: string | null },
    solutionId: string | null,
  ): TestingPage {
    const t = this.requireTest(testId);
    if (t.state !== "running") throw new EngineError(409, "Start the test before recording what you learned");
    if (!Number.isInteger(result.n) || !Number.isInteger(result.m) || result.m < 1 || result.n < 0 || result.n > result.m) {
      throw new EngineError(400, "The result needs whole numbers: how many of how many (0 ≤ N ≤ M, M at least 1)");
    }
    const learning = result.learning.trim();
    if (!learning) throw new EngineError(400, "Write what you learned");
    if (!VERDICTS.includes(result.verdict)) throw new EngineError(400, "Choose a verdict");
    const decision = result.decision ?? null;
    if (!decision || !LEARNING_DECISIONS.includes(decision)) throw new EngineError(400, "Choose what you will do: continue, adjust or drop");
    const questions = result.questionsReason === undefined || result.questionsReason === null ? null : result.questionsReason.trim();
    if (questions === "") throw new EngineError(400, "Say why this result questions the opportunity");
    this.store.tx(() => {
      this.store.testing.learn(testId, result.n, result.m, learning, result.verdict, decision, questions);
      if (decision === "drop") this.dropFor(t.assumptionId, t.productId);
    });
    return this.page(t.productId, solutionId);
  }

  /** CHG-015a, AC-08: a decision added to (or changed on) a learning card. */
  setDecision(testId: string, decision: LearningDecision, solutionId: string | null): TestingPage {
    const t = this.requireTest(testId);
    if (t.state !== "learned") throw new EngineError(409, "Record the result first");
    if (!LEARNING_DECISIONS.includes(decision)) throw new EngineError(400, "Choose what you will do: continue, adjust or drop");
    this.store.tx(() => {
      this.store.testing.setDecision(testId, decision);
      if (decision === "drop" && t.decision !== "drop") this.dropFor(t.assumptionId, t.productId);
    });
    return this.page(t.productId, solutionId);
  }

  /** CHG-015a, AC-07: the result questions the opportunity (with a reason), or no longer does (null). */
  setQuestions(testId: string, reason: string | null, solutionId: string | null): TestingPage {
    const t = this.requireTest(testId);
    if (t.state !== "learned") throw new EngineError(409, "Record the result first");
    const why = reason === null ? null : reason.trim();
    if (why === "") throw new EngineError(400, "Say why this result questions the opportunity");
    this.store.tx(() => this.store.testing.setQuestions(testId, why));
    return this.page(t.productId, solutionId);
  }

  /** CHG-015a, AC-04: after the PM confirms, a Supported assumption the team continues with moves to Some evidence. */
  moveToSomeEvidence(testId: string, solutionId: string | null): TestingPage {
    const t = this.requireTest(testId);
    if (t.state !== "learned" || t.verdict !== "supported" || t.decision !== "continue") throw new EngineError(409, "Only a Supported result the team continues with moves on the map");
    const p = this.store.assumptions.positions(t.productId).get(t.assumptionId);
    this.store.tx(() => this.store.assumptions.place(t.assumptionId, p?.importance ?? "high", "some"));
    return this.page(t.productId, solutionId);
  }

  /**
   * CHG-015b, AC-09: what one person said during a learned test becomes a closed test session (a
   * Block B session with one opportunity card per statement, their exact words as the answer),
   * waiting for the normal merge review. Nothing reaches the tree before the PM decides there.
   */
  addToTree(testId: string, person: string, statements: { statement: string; quote: string }[]): { sessionId: string } {
    const t = this.requireTest(testId);
    if (t.state !== "learned") throw new EngineError(409, "Record what you learned first");
    const who = person.trim();
    if (!who) throw new EngineError(400, "Say who said it");
    const rows = statements.map((s) => ({ statement: s.statement.trim(), quote: s.quote.trim() }));
    if (rows.length === 0 || rows.length > MAX_TEST_STATEMENTS) throw new EngineError(400, `Add one to ${MAX_TEST_STATEMENTS} things people said`);
    if (rows.some((r) => !r.statement)) throw new EngineError(400, "Each one needs what it means for them (the opportunity)");
    if (rows.some((r) => !r.quote)) throw new EngineError(400, "Each one needs their exact words");
    const name = `${TEST_TYPE_LABEL[t.type]}: ${t.participants}`;
    const sessionId = this.store.tx(() => {
      const s = this.store.createSession(t.productId, who, name, "B", FIRST_STEP_OF_BLOCK.B);
      this.store.setTestSource(s.id, testId);
      // CHG-022: the team typed these; their spelling is checked like a session's cards.
      for (const r of rows) this.store.spelling.savedCard(s.id, this.store.addCard(s.id, PAINS_STEP, r.statement, r.quote, "own", false, "proposal").id);
      this.store.setMergeState(s.id, "pending");
      return s.id;
    });
    return { sessionId };
  }

  /** CHG-015a, AC-03: a dropped solution can be restored; nothing else changes. */
  restore(productId: string, solutionId: string): TestingPage {
    if (!this.chosen(productId).some((s) => s.id === solutionId)) throw new EngineError(404, "That solution is not chosen in this product");
    this.store.tx(() => this.store.ideation.setDropped(solutionId, false));
    return this.page(productId, null);
  }

  /** Drop: every chosen solution the assumption belongs to (a shared one counts for each). */
  private dropFor(assumptionId: string, productId: string): void {
    const linked = this.store.assumptions.list(productId).find((a) => a.id === assumptionId)?.solutionIds ?? [];
    const chosen = new Set(this.chosen(productId).map((s) => s.id));
    for (const id of linked) if (chosen.has(id)) this.store.ideation.setDropped(id, true);
  }

  /** A later change of verdict, kept in the history with its date. */
  setVerdict(testId: string, verdict: Verdict, solutionId: string | null): TestingPage {
    const t = this.requireTest(testId);
    if (t.state !== "learned") throw new EngineError(409, "Record the result first");
    if (!VERDICTS.includes(verdict)) throw new EngineError(400, "Choose a verdict");
    if (verdict !== t.verdict) this.store.tx(() => this.store.testing.setVerdict(testId, verdict));
    return this.page(t.productId, solutionId);
  }

  /** AC-05, AC-11: the Guide's ideas, generated once per assumption; a failure leaves Retry. */
  async suggest(assumptionId: string, solutionId: string | null): Promise<TestingPage> {
    const a = this.requireTestFirst(assumptionId);
    if (!this.store.testing.ideas(assumptionId)) {
      const input = this.suggestInput(assumptionId);
      try {
        const ideas = await this.callModel(() => this.provider().suggestTests(input, this.settings.callOptions()));
        this.store.tx(() => this.store.testing.setIdeas(assumptionId, ideas));
        this.errors.delete(assumptionId);
      } catch (err) {
        this.errors.set(assumptionId, err instanceof ProviderError ? err.message : "The Guide could not answer.");
      }
    }
    return this.page(a.product_id, solutionId);
  }

  /** AC-04: this assumption, its solution, its story step and the target only. */
  suggestInput(assumptionId: string): SuggestTestsInput {
    const a = this.requireTestFirst(assumptionId);
    const board = this.ideation.board(a.product_id);
    const linked = this.store.assumptions.list(a.product_id).find((x) => x.id === assumptionId)!.solutionIds;
    const chosen = board.ideas.filter((i) => i.chosen && i.solutionId);
    // A Strategy assumption may hang on no step; its first chosen solution is the context.
    const idea = chosen.find((i) => a.story_step_id && this.store.ideation.listSteps(i.solutionId!).some((s) => s.id === a.story_step_id)) ?? chosen.find((i) => linked.includes(i.solutionId!))!;
    const solution = this.store.ideation.getSolution(idea.solutionId!)!;
    const step = a.story_step_id ? (this.store.ideation.listSteps(solution.id).find((s) => s.id === a.story_step_id)?.text ?? null) : null;
    return {
      assumption: { text: a.text, category: a.category },
      solution: { text: idea.text, howItSolves: solution.howItSolves },
      step,
      opportunity: board.target?.text ?? "",
    };
  }

  /** AC-10: which solution goes forward (or none), with a reason; refuted or open assumptions warn, never block. */
  choose(productId: string, solutionId: string | null, reason: string): TestingPage {
    const why = reason.trim();
    if (!why) throw new EngineError(400, "Say why");
    const target = this.ideation.board(productId).target;
    if (!target) throw new EngineError(409, "Choose a target opportunity first");
    const picked = solutionId ? this.chosen(productId).find((s) => s.id === solutionId) : null;
    if (solutionId && !picked) throw new EngineError(404, "That solution is not chosen in this product");
    if (picked?.dropped) throw new EngineError(409, "That solution was dropped after a test; restore it first");
    const column = solutionId ? this.page(productId, null).compare.find((c) => c.solutionId === solutionId)! : null;
    this.store.tx(() => this.store.testing.addSolutionDecision(productId, target.nodeId, solutionId, why));
    if (column) {
      const refuted = column.assumptions.filter((a) => a.verdict === "refuted").map((a) => `“${a.text}”`);
      const open = column.assumptions.filter((a) => a.verdict !== "refuted" && a.verdict !== "supported").map((a) => `“${a.text}”`);
      const parts = [refuted.length ? `refuted: ${refuted.join(", ")}` : "", open.length ? `still open: ${open.join(", ")}` : ""].filter(Boolean);
      this.warning = parts.length ? `“${column.text}” goes forward with ${parts.join("; ")}.` : null;
    }
    return this.page(productId, null);
  }

  private decisions(productId: string): SolutionDecision[] {
    const texts = new Map(this.store.ideation.listIdeasOfProduct(productId).filter((i) => i.solutionId).map((i) => [i.solutionId!, i.text]));
    return this.store.testing.listSolutionDecisions(productId).map((d) => ({
      id: d.id,
      solutionId: d.solutionId,
      solutionText: d.solutionId ? (texts.get(d.solutionId) ?? null) : null,
      reason: d.reason,
      createdAt: d.createdAt,
      supersededBy: d.supersededBy,
      supersededAt: d.supersededAt,
    }));
  }

  private chosen(productId: string): { id: string; text: string; dropped: boolean }[] {
    return this.ideation
      .board(productId)
      .ideas.filter((i) => i.chosen && i.solutionId)
      .map((i) => ({ id: i.solutionId!, text: i.text, dropped: i.dropped }));
  }

  private requireTestFirst(id: string) {
    const a = this.store.assumptions.get(id);
    if (!a || a.merged_into) throw new EngineError(404, "Assumption not found");
    if (!this.store.assumptions.positions(a.product_id).get(id)?.testFirst) throw new EngineError(409, "Only test-first assumptions are tested here; mark it on the map");
    return a;
  }

  private requireTest(id: string) {
    const t = this.store.testing.get(id);
    if (!t) throw new EngineError(404, "Test not found");
    return t;
  }

  private provider() {
    return this.registry.get(this.settings.providerId());
  }

  private async callModel<T>(call: () => Promise<T>): Promise<T> {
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
      this.options.onProviderCall?.({ provider: this.settings.providerId(), model: this.settings.callOptions().model, step: -1, purpose: "suggest-tests", durationMs: Date.now() - started, outcome });
    }
  }
}

/** AC-02: every field is required; the criterion's numbers are whole, with 0 < N ≤ M. */
function validCard(card: TestCardInput): TestCardInput {
  if (!TEST_TYPES.includes(card.type)) throw new EngineError(400, "Choose a test type");
  const plan = card.plan?.trim() ?? "";
  if (!plan) throw new EngineError(400, "Say what you will do");
  const participants = card.participants?.trim() ?? "";
  if (!participants) throw new EngineError(400, "Say who takes part");
  const text = card.criterion?.text?.trim() ?? "";
  if (!text) throw new EngineError(400, "Write the success criterion");
  const { n, m } = card.criterion;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1) throw new EngineError(400, "The criterion needs N: a whole number of at least 1");
  if (typeof m !== "number" || !Number.isInteger(m) || m < 1) throw new EngineError(400, "The criterion needs M: a whole number of at least 1");
  if (n > m) throw new EngineError(400, "N cannot be more than M");
  return { type: card.type, plan, participants, criterion: { text, n, m } };
}

function sameCriterion(a: SuccessCriterion, b: SuccessCriterion): boolean {
  return a.text === b.text && a.n === b.n && a.m === b.m;
}

function toTest(t: StoredTest): AssumptionTest {
  const learned = t.state === "learned" && t.resultN !== null && t.resultM !== null;
  const { met, fewerThanPlanned } = learned ? criterionMet(t.criterion, t.resultN!, t.resultM!) : { met: null, fewerThanPlanned: false };
  return {
    ...t,
    criterionMet: met,
    fewerThanPlanned,
    verdictDiffers: learned && t.verdict !== null && t.verdict !== expectedVerdict(met!),
  };
}

/** The latest test decides the state; the latest learned one gives the verdict. */
function stateOf(tests: AssumptionTest[]): { state: TestingState; verdict: Verdict | null } {
  const latest = tests.at(-1);
  const learned = tests.filter((t) => t.state === "learned").at(-1);
  return { state: latest ? latest.state : "none", verdict: learned?.verdict ?? null };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
