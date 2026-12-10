import type { SpellingStore } from "./spelling-store.ts";
import { randomUUID } from "node:crypto";
import type { Criterion, EvidenceSnapshot, RatingValue } from "../../shared/types.ts";
import type { Db } from "./db.ts";

/** CHG-009: a decision as stored (the node text is joined in by the engine). */
export interface StoredDecision {
  id: string;
  kind: "target_opportunity";
  nodeId: string;
  reason: string;
  snapshot: EvidenceSnapshot;
  createdAt: string;
  supersededBy: string | null;
  /** CHG-050: when it was superseded (null for decisions superseded before CHG-050). */
  supersededAt: string | null;
}

/** CHG-050: superseded_by of a decision set aside by Go back, with no newer decision. */
export const GO_BACK = "go-back";

/** CHG-009: SQL for ratings and the decision log. Call writes inside Store.tx(). */
export class PrioritizationStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
    /** CHG-022: told when the team saves a text, so its spelling is checked. */
    private readonly spelling: SpellingStore | null = null,
  ) {}

  ratingsOf(nodeIds: string[]): Map<string, Partial<Record<Criterion, RatingValue>>> {
    const out = new Map<string, Partial<Record<Criterion, RatingValue>>>();
    if (nodeIds.length === 0) return out;
    const rows = this.db
      .prepare(`SELECT node_id, criterion, value FROM ratings WHERE node_id IN (${nodeIds.map(() => "?").join(",")})`)
      .all(...nodeIds) as { node_id: string; criterion: Criterion; value: RatingValue }[];
    for (const r of rows) out.set(r.node_id, { ...(out.get(r.node_id) ?? {}), [r.criterion]: r.value });
    return out;
  }

  setRating(nodeId: string, criterion: Criterion, value: RatingValue | null): void {
    if (value === null) {
      this.db.prepare("DELETE FROM ratings WHERE node_id = ? AND criterion = ?").run(nodeId, criterion);
      return;
    }
    this.db
      .prepare(
        "INSERT INTO ratings (node_id, criterion, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(node_id, criterion) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      )
      .run(nodeId, criterion, value, this.now());
  }

  /** Newest first. */
  listDecisions(productId: string): StoredDecision[] {
    const rows = this.db
      .prepare("SELECT id, kind, node_id, reason, evidence_snapshot, created_at, superseded_by, superseded_at FROM decisions WHERE product_id = ? AND kind = 'target_opportunity' ORDER BY created_at DESC, rowid DESC")
      .all(productId) as { id: string; kind: "target_opportunity"; node_id: string; reason: string; evidence_snapshot: string; created_at: string; superseded_by: string | null; superseded_at: string | null }[];
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      nodeId: r.node_id,
      reason: r.reason,
      snapshot: JSON.parse(r.evidence_snapshot) as EvidenceSnapshot,
      createdAt: r.created_at,
      supersededBy: r.superseded_by,
      supersededAt: r.superseded_at,
    }));
  }

  /** Adds a target decision; the current one, if any, is marked superseded by it. */
  addTarget(productId: string, nodeId: string, reason: string, snapshot: EvidenceSnapshot): string {
    const id = randomUUID();
    this.db
      .prepare("UPDATE decisions SET superseded_by = ?, superseded_at = ? WHERE product_id = ? AND kind = 'target_opportunity' AND superseded_by IS NULL")
      .run(id, this.now(), productId);
    this.db
      .prepare("INSERT INTO decisions (id, product_id, kind, node_id, reason, evidence_snapshot, created_at, superseded_by) VALUES (?, ?, 'target_opportunity', ?, ?, ?, ?, NULL)")
      .run(id, productId, nodeId, reason, JSON.stringify(snapshot), this.now());
    this.spelling?.saved("decision.reason", id, reason);
    return id;
  }

  /** CHG-050: Go back to C2: the current target is superseded with no new one in its place. */
  supersedeTarget(productId: string): void {
    this.db.prepare("UPDATE decisions SET superseded_by = ?, superseded_at = ? WHERE product_id = ? AND kind = 'target_opportunity' AND superseded_by IS NULL").run(GO_BACK, this.now(), productId);
  }

  /** Deleting a product deletes its ratings and decisions. */
  deleteProduct(productId: string): void {
    this.db.prepare("DELETE FROM ratings WHERE node_id IN (SELECT id FROM tree_nodes WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM decisions WHERE product_id = ?").run(productId);
  }
}
