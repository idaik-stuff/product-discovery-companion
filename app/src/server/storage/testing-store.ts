import type { SpellingStore } from "./spelling-store.ts";
import { randomUUID } from "node:crypto";
import type { SuccessCriterion as Criterion, LearningDecision, Met, TestIdea, TestState, TestType, Verdict } from "../../shared/types.ts";
import type { Db } from "./db.ts";

/** CHG-013b: a test as stored; the engine adds what is computed (criterion met, and so on). */
export interface StoredTest {
  id: string;
  assumptionId: string;
  type: TestType;
  plan: string;
  participants: string;
  criterion: Criterion;
  originalCriterion: Criterion | null;
  state: TestState;
  origin: "team" | "guide";
  edited: boolean;
  resultN: number | null;
  resultM: number | null;
  learning: string | null;
  verdict: Verdict | null;
  verdictHistory: { verdict: Verdict; at: string }[];
  decision: LearningDecision | null;
  questionsOpportunity: boolean;
  questionsReason: string | null;
  createdAt: string;
  startedAt: string | null;
  learnedAt: string | null;
  /** CHG-043 */
  outcome: string | null;
  met: Met | null;
}

export interface StoredSolutionDecision {
  id: string;
  nodeId: string;
  solutionId: string | null;
  reason: string;
  createdAt: string;
  supersededBy: string | null;
  supersededAt: string | null;
}

interface Row {
  id: string;
  assumption_id: string;
  type: TestType;
  plan: string;
  participants: string;
  criterion_text: string;
  criterion_n: number;
  criterion_m: number;
  original_criterion: string | null;
  state: TestState;
  origin: "team" | "guide";
  edited: number;
  result_n: number | null;
  result_m: number | null;
  learning: string | null;
  verdict: Verdict | null;
  verdict_history: string;
  decision: LearningDecision | null;
  questions_opportunity: number;
  questions_reason: string | null;
  created_at: string;
  started_at: string | null;
  learned_at: string | null;
  outcome: string | null;
  met: Met | null;
}

const COLUMNS =
  "t.id, t.assumption_id, t.type, t.plan, t.participants, t.criterion_text, t.criterion_n, t.criterion_m, t.original_criterion, t.state, t.origin, t.edited, t.result_n, t.result_m, t.learning, t.verdict, t.verdict_history, t.decision, t.questions_opportunity, t.questions_reason, t.created_at, t.started_at, t.learned_at, t.outcome, t.met";

function toTest(r: Row): StoredTest {
  return {
    id: r.id,
    assumptionId: r.assumption_id,
    type: r.type,
    plan: r.plan,
    participants: r.participants,
    criterion: { text: r.criterion_text, n: r.criterion_n, m: r.criterion_m },
    originalCriterion: r.original_criterion ? (JSON.parse(r.original_criterion) as Criterion) : null,
    state: r.state,
    origin: r.origin,
    edited: r.edited === 1,
    resultN: r.result_n,
    resultM: r.result_m,
    learning: r.learning,
    verdict: r.verdict,
    verdictHistory: JSON.parse(r.verdict_history) as { verdict: Verdict; at: string }[],
    decision: r.decision,
    questionsOpportunity: r.questions_opportunity === 1,
    questionsReason: r.questions_reason,
    createdAt: r.created_at,
    startedAt: r.started_at,
    learnedAt: r.learned_at,
    outcome: r.outcome ?? null,
    met: r.met ?? null,
  };
}

/** CHG-013b: SQL for tests, the Guide's test ideas and solution decisions. Call writes inside Store.tx(). */
export class TestingStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
    /** CHG-022: told when the team saves a text, so its spelling is checked. */
    private readonly spelling: SpellingStore | null = null,
  ) {}

  /** A product's tests, oldest first. */
  list(productId: string): StoredTest[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM tests t JOIN assumptions a ON a.id = t.assumption_id WHERE a.product_id = ? ORDER BY t.created_at, t.rowid`)
      .all(productId) as unknown as Row[];
    return rows.map(toTest);
  }

  get(id: string): (StoredTest & { productId: string }) | null {
    const r = this.db.prepare(`SELECT ${COLUMNS}, a.product_id FROM tests t JOIN assumptions a ON a.id = t.assumption_id WHERE t.id = ?`).get(id) as
      | (Row & { product_id: string })
      | undefined;
    return r ? { ...toTest(r), productId: r.product_id } : null;
  }

  add(assumptionId: string, t: { type: TestType; plan: string; participants: string; criterion: Criterion; origin: "team" | "guide" }): string {
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO tests (id, assumption_id, type, plan, participants, criterion_text, criterion_n, criterion_m, state, origin, edited, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, 0, ?)",
      )
      .run(id, assumptionId, t.type, t.plan, t.participants, t.criterion.text, t.criterion.n, t.criterion.m, t.origin, this.now());
    if (t.origin === "team") {
      this.spelling?.saved("test.plan", id, t.plan);
      this.spelling?.saved("test.criterion", id, t.criterion.text);
    }
    return id;
  }

  /** Writes the editable fields; `originalCriterion` is set once, by the engine, when changed after start. */
  update(id: string, t: { type: TestType; plan: string; participants: string; criterion: Criterion; originalCriterion: Criterion | null; edited: boolean }): void {
    const before = this.db.prepare("SELECT plan, criterion_text FROM tests WHERE id = ?").get(id) as { plan: string; criterion_text: string } | undefined;
    this.db
      .prepare("UPDATE tests SET type = ?, plan = ?, participants = ?, criterion_text = ?, criterion_n = ?, criterion_m = ?, original_criterion = ?, edited = ? WHERE id = ?")
      .run(t.type, t.plan, t.participants, t.criterion.text, t.criterion.n, t.criterion.m, t.originalCriterion ? JSON.stringify(t.originalCriterion) : null, t.edited ? 1 : 0, id);
    this.spelling?.savedIfChanged("test.plan", id, before?.plan ?? null, t.plan);
    this.spelling?.savedIfChanged("test.criterion", id, before?.criterion_text ?? null, t.criterion.text);
  }

  /** CHG-043: what happened in the C4 experiments table, and whether it met its criterion (the trio's). */
  setOutcome(id: string, outcome: string | null, met: Met | null): void {
    this.db.prepare("UPDATE tests SET outcome = ?, met = ? WHERE id = ?").run(outcome, met, id);
  }

  start(id: string): void {
    this.db.prepare("UPDATE tests SET state = 'running', started_at = ? WHERE id = ?").run(this.now(), id);
  }

  learn(id: string, resultN: number, resultM: number, learning: string, verdict: Verdict, decision: LearningDecision, questions: string | null): void {
    const at = this.now();
    this.db
      .prepare("UPDATE tests SET state = 'learned', result_n = ?, result_m = ?, learning = ?, verdict = ?, verdict_history = ?, learned_at = ?, decision = ?, questions_opportunity = ?, questions_reason = ? WHERE id = ?")
      .run(resultN, resultM, learning, verdict, JSON.stringify([{ verdict, at }]), at, decision, questions ? 1 : 0, questions, id);
    this.spelling?.saved("test.learning", id, learning);
    this.spelling?.saved("test.questions", id, questions);
  }

  /** CHG-015a: the learning card's decision, set or changed later. */
  setDecision(id: string, decision: LearningDecision): void {
    this.db.prepare("UPDATE tests SET decision = ? WHERE id = ?").run(decision, id);
  }

  /** CHG-015a: the result questions the opportunity (a reason), or no longer does (null). */
  setQuestions(id: string, reason: string | null): void {
    this.db.prepare("UPDATE tests SET questions_opportunity = ?, questions_reason = ? WHERE id = ?").run(reason ? 1 : 0, reason, id);
    this.spelling?.saved("test.questions", id, reason);
  }

  /** CHG-015a: learned tests on the solutions of an opportunity that question it. */
  questioning(opportunityId: string): { testId: string; assumption: string; reason: string }[] {
    return (
      this.db
        .prepare(
          "SELECT DISTINCT t.id, a.text, t.questions_reason FROM tests t JOIN assumptions a ON a.id = t.assumption_id JOIN assumption_solutions l ON l.assumption_id = a.id JOIN solutions s ON s.id = l.solution_id JOIN ideas i ON i.id = s.idea_id WHERE i.opportunity_id = ? AND t.state = 'learned' AND t.questions_opportunity = 1 ORDER BY t.learned_at",
        )
        .all(opportunityId) as { id: string; text: string; questions_reason: string | null }[]
    ).map((r) => ({ testId: r.id, assumption: r.text, reason: r.questions_reason ?? "" }));
  }

  /** A later change of verdict; the history keeps every verdict with its date. */
  setVerdict(id: string, verdict: Verdict): void {
    const t = this.get(id);
    if (!t) return;
    this.db.prepare("UPDATE tests SET verdict = ?, verdict_history = ? WHERE id = ?").run(verdict, JSON.stringify([...t.verdictHistory, { verdict, at: this.now() }]), id);
  }

  /** The verdict of each assumption's latest learned test. */
  latestVerdicts(productId: string): Map<string, Verdict> {
    const out = new Map<string, Verdict>();
    for (const t of this.list(productId)) if (t.state === "learned" && t.verdict) out.set(t.assumptionId, t.verdict);
    return out;
  }

  // The Guide's test ideas: generated once per assumption.

  ideas(assumptionId: string): TestIdea[] | null {
    const r = this.db.prepare("SELECT ideas FROM test_suggestions WHERE assumption_id = ?").get(assumptionId) as { ideas: string } | undefined;
    return r ? (JSON.parse(r.ideas) as TestIdea[]) : null;
  }

  setIdeas(assumptionId: string, ideas: TestIdea[]): void {
    this.db.prepare("INSERT OR REPLACE INTO test_suggestions (assumption_id, ideas, created_at) VALUES (?, ?, ?)").run(assumptionId, JSON.stringify(ideas), this.now());
  }

  clearIdeas(assumptionId: string): void {
    this.db.prepare("DELETE FROM test_suggestions WHERE assumption_id = ?").run(assumptionId);
  }

  // Assumption lifecycle: merging and deleting an assumption move or remove its tests in
  // AssumptionsStore, in the same transaction.

  countFor(assumptionId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM tests WHERE assumption_id = ?").get(assumptionId) as { n: number }).n;
  }

  deleteProduct(productId: string): void {
    this.db.prepare("DELETE FROM tests WHERE assumption_id IN (SELECT id FROM assumptions WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM test_suggestions WHERE assumption_id IN (SELECT id FROM assumptions WHERE product_id = ?)").run(productId);
  }

  // Which solution goes forward: decisions of kind 'solution' (the decision log, CHG-009).

  listSolutionDecisions(productId: string): StoredSolutionDecision[] {
    const rows = this.db
      .prepare("SELECT id, node_id, solution_id, reason, created_at, superseded_by, superseded_at FROM decisions WHERE product_id = ? AND kind = 'solution' ORDER BY created_at DESC, rowid DESC")
      .all(productId) as { id: string; node_id: string; solution_id: string | null; reason: string; created_at: string; superseded_by: string | null; superseded_at: string | null }[];
    return rows.map((r) => ({ id: r.id, nodeId: r.node_id, solutionId: r.solution_id, reason: r.reason, createdAt: r.created_at, supersededBy: r.superseded_by, supersededAt: r.superseded_at }));
  }

  /** CHG-050: Go back to C4: the solution going forward is superseded with no new one in its place. */
  supersedeSolutionDecision(productId: string): void {
    this.db.prepare("UPDATE decisions SET superseded_by = 'go-back', superseded_at = ? WHERE product_id = ? AND kind = 'solution' AND superseded_by IS NULL").run(this.now(), productId);
  }

  /** Adds a solution decision on the target's node; the current one, if any, is superseded by it. */
  addSolutionDecision(productId: string, nodeId: string, solutionId: string | null, reason: string): string {
    const id = randomUUID();
    this.db.prepare("UPDATE decisions SET superseded_by = ?, superseded_at = ? WHERE product_id = ? AND kind = 'solution' AND superseded_by IS NULL").run(id, this.now(), productId);
    this.db
      .prepare("INSERT INTO decisions (id, product_id, kind, node_id, reason, evidence_snapshot, created_at, superseded_by, solution_id) VALUES (?, ?, 'solution', ?, ?, '{}', ?, NULL, ?)")
      .run(id, productId, nodeId, reason, this.now(), solutionId);
    this.spelling?.saved("decision.reason", id, reason);
    return id;
  }
}
