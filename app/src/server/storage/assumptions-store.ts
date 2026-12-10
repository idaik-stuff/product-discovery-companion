import type { SpellingStore } from "./spelling-store.ts";
import { randomUUID } from "node:crypto";
import type { Assumption, AssumptionCategory, AssumptionExercise, AssumptionOrigin, EvidenceLevel, EvidenceRelation, Importance } from "../../shared/types.ts";
import type { Db } from "./db.ts";

/** CHG-012: a stored position; `hint` holds the picked evidence row ids and relations. */
export interface PositionRow {
  assumptionId: string;
  importance: Importance | null;
  evidence: EvidenceLevel | null;
  suggested: EvidenceLevel | null;
  hint: { evidenceId: string; relation: EvidenceRelation }[] | null;
  testFirst: boolean;
}

interface Row {
  id: string;
  text: string;
  category: AssumptionCategory;
  origin: AssumptionOrigin;
  exercise: AssumptionExercise;
  story_step_id: string | null;
  source_node_id: string | null;
  merged_into: string | null;
}

/** CHG-011: SQL for assumptions and their links to solutions. Call writes inside Store.tx(). */
export class AssumptionsStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
    /** CHG-022: told when the team saves a text, so its spelling is checked. */
    private readonly spelling: SpellingStore | null = null,
  ) {}

  /** Live (not merged) assumptions of a product, with the solutions each is linked to. */
  list(productId: string): Assumption[] {
    const rows = this.db
      .prepare("SELECT id, text, category, origin, exercise, story_step_id, source_node_id, merged_into FROM assumptions WHERE product_id = ? AND merged_into IS NULL ORDER BY created_at, rowid")
      .all(productId) as unknown as Row[];
    const links = this.db
      .prepare("SELECT l.assumption_id, l.solution_id FROM assumption_solutions l JOIN assumptions a ON a.id = l.assumption_id WHERE a.product_id = ?")
      .all(productId) as { assumption_id: string; solution_id: string }[];
    return rows.map((r) => ({
      id: r.id,
      text: r.text,
      category: r.category,
      origin: r.origin,
      exercise: r.exercise,
      storyStepId: r.story_step_id,
      sourceNodeId: r.source_node_id,
      solutionIds: links.filter((l) => l.assumption_id === r.id).map((l) => l.solution_id),
    }));
  }

  get(id: string): (Row & { product_id: string }) | null {
    const r = this.db.prepare("SELECT id, product_id, text, category, origin, exercise, story_step_id, source_node_id, merged_into FROM assumptions WHERE id = ?").get(id) as
      | (Row & { product_id: string })
      | undefined;
    return r ?? null;
  }

  add(
    productId: string,
    a: { text: string; category: AssumptionCategory; origin: AssumptionOrigin; exercise: AssumptionExercise; storyStepId?: string | null; sourceNodeId?: string | null },
    solutionId: string,
  ): string {
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO assumptions (id, product_id, text, category, origin, exercise, story_step_id, source_node_id, merged_into, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)")
      .run(id, productId, a.text, a.category, a.origin, a.exercise, a.storyStepId ?? null, a.sourceNodeId ?? null, this.now());
    // CHG-022: only what the team wrote; Guide and Devil's Advocate texts are drafted.
    if (a.origin === "team") this.spelling?.saved("assumption.text", id, a.text);
    this.link(id, solutionId);
    return id;
  }

  update(id: string, text: string, category: AssumptionCategory): void {
    const before = this.get(id);
    this.db.prepare("UPDATE assumptions SET text = ?, category = ? WHERE id = ?").run(text, category, id);
    this.spelling?.savedIfChanged("assumption.text", id, before?.text ?? null, text);
    // CHG-012 AC-09: a new text needs a new evidence hint.
    if (before && before.text !== text) {
      this.db.prepare("UPDATE assumption_positions SET hint = NULL, suggested = NULL, updated_at = ? WHERE assumption_id = ?").run(this.now(), id);
      // CHG-013b AC-05: and new test ideas.
      this.db.prepare("DELETE FROM test_suggestions WHERE assumption_id = ?").run(id);
    }
  }

  /** CHG-012: positions of a product's assumptions, by assumption id. */
  positions(productId: string): Map<string, PositionRow> {
    const rows = this.db
      .prepare("SELECT p.assumption_id, p.importance, p.evidence, p.suggested, p.hint, p.test_first FROM assumption_positions p JOIN assumptions a ON a.id = p.assumption_id WHERE a.product_id = ?")
      .all(productId) as { assumption_id: string; importance: Importance | null; evidence: EvidenceLevel | null; suggested: EvidenceLevel | null; hint: string | null; test_first: number }[];
    return new Map(
      rows.map((r) => [
        r.assumption_id,
        { assumptionId: r.assumption_id, importance: r.importance, evidence: r.evidence, suggested: r.suggested, hint: r.hint ? JSON.parse(r.hint) : null, testFirst: r.test_first === 1 },
      ]),
    );
  }

  private ensurePosition(id: string): void {
    this.db.prepare("INSERT OR IGNORE INTO assumption_positions (assumption_id, test_first, updated_at) VALUES (?, 0, ?)").run(id, this.now());
  }

  /** Places (or, with both null, unplaces) an assumption; leaving the top-left quadrant unticks test first. */
  place(id: string, importance: Importance | null, evidence: EvidenceLevel | null): void {
    this.ensurePosition(id);
    const keep = importance === "high" && evidence === "little";
    this.db
      .prepare(`UPDATE assumption_positions SET importance = ?, evidence = ?, ${keep ? "" : "test_first = 0, "}updated_at = ? WHERE assumption_id = ?`)
      .run(importance, evidence, this.now(), id);
  }

  setTestFirst(id: string, testFirst: boolean): void {
    this.db.prepare("UPDATE assumption_positions SET test_first = ?, updated_at = ? WHERE assumption_id = ?").run(testFirst ? 1 : 0, this.now(), id);
  }

  setHint(id: string, hint: { evidenceId: string; relation: EvidenceRelation }[], suggested: EvidenceLevel): void {
    this.ensurePosition(id);
    this.db.prepare("UPDATE assumption_positions SET hint = ?, suggested = ?, updated_at = ? WHERE assumption_id = ?").run(JSON.stringify(hint), suggested, this.now(), id);
  }

  link(assumptionId: string, solutionId: string): void {
    this.db.prepare("INSERT OR IGNORE INTO assumption_solutions (assumption_id, solution_id) VALUES (?, ?)").run(assumptionId, solutionId);
  }

  unlink(assumptionId: string, solutionId: string): void {
    this.db.prepare("DELETE FROM assumption_solutions WHERE assumption_id = ? AND solution_id = ?").run(assumptionId, solutionId);
  }

  /** Merges a duplicate into the kept one: links move over; the duplicate is hidden, not deleted. */
  merge(duplicateId: string, keptId: string): void {
    const links = this.db.prepare("SELECT solution_id FROM assumption_solutions WHERE assumption_id = ?").all(duplicateId) as { solution_id: string }[];
    for (const l of links) this.link(keptId, l.solution_id);
    this.db.prepare("UPDATE assumptions SET merged_into = ? WHERE id = ?").run(keptId, duplicateId);
    this.db.prepare("DELETE FROM assumption_positions WHERE assumption_id = ?").run(duplicateId);
    // CHG-013b: the duplicate's tests move to the kept one; its test ideas go.
    this.db.prepare("UPDATE tests SET assumption_id = ? WHERE assumption_id = ?").run(keptId, duplicateId);
    this.db.prepare("DELETE FROM test_suggestions WHERE assumption_id = ?").run(duplicateId);
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM tests WHERE assumption_id = ?").run(id);
    this.db.prepare("DELETE FROM test_suggestions WHERE assumption_id = ?").run(id);
    this.db.prepare("DELETE FROM assumption_solutions WHERE assumption_id = ?").run(id);
    this.db.prepare("DELETE FROM assumption_positions WHERE assumption_id = ?").run(id);
    this.db.prepare("UPDATE assumptions SET merged_into = NULL WHERE merged_into = ?").run(id);
    this.db.prepare("DELETE FROM assumptions WHERE id = ?").run(id);
  }

  deleteProduct(productId: string): void {
    this.db.prepare("DELETE FROM assumption_positions WHERE assumption_id IN (SELECT id FROM assumptions WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM assumption_solutions WHERE assumption_id IN (SELECT id FROM assumptions WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM assumptions WHERE product_id = ?").run(productId);
  }
}
