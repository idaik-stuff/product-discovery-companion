import { randomUUID } from "node:crypto";
import type { CardTag, Conflict, Evidence, MergeDecision, MergePlacement, MergeProposal, NodeKind, TreeNode } from "../../shared/types.ts";
import type { Db } from "./db.ts";

/** CHG-008a: a merge item as stored, before the card is attached. */
export interface StoredMergeItem extends MergePlacement {
  cardId: string;
  position: number;
  reason: string;
  decision: MergeDecision;
  moved: MergePlacement | null;
}

interface NodeRow {
  id: string;
  parent_id: string | null;
  kind: NodeKind;
  text: string;
  tag: CardTag | null;
  status: "active" | "orphaned";
  was_suspected: number;
}

interface EvidenceRow {
  id: string;
  node_id: string;
  session_id: string;
  card_id: string;
  quote: string;
  person: string;
  role: "stakeholder" | "user";
  /** CHG-032: the column stays; it is always "answered" now that every card has an answer. */
  mark: string;
}

interface MergeItemRow {
  card_id: string;
  position: number;
  proposal: MergeProposal;
  target_node_id: string | null;
  parent_node_id: string | null;
  parent_card_id: string | null;
  reason: string;
  decision: MergeDecision;
  moved_proposal: MergeProposal | null;
  moved_target_node_id: string | null;
  moved_parent_node_id: string | null;
  moved_parent_card_id: string | null;
}

/** CHG-008a: SQL for the product tree, its evidence and the merge review. Call writes inside Store.tx(). */
export class TreeStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  // Nodes and evidence

  /** The product's nodes with their evidence; counters are computed by the caller. */
  listNodes(productId: string): Omit<TreeNode, "counter" | "assumption" | "suspectedState" | "heardFrom" | "inConflict">[] {
    const nodes = this.db
      .prepare("SELECT id, parent_id, kind, text, tag, status, was_suspected FROM tree_nodes WHERE product_id = ? AND removed_at IS NULL ORDER BY created_at, rowid")
      .all(productId) as unknown as NodeRow[];
    const evidence = this.db
      .prepare(
        "SELECT e.id, e.node_id, e.session_id, e.card_id, e.quote, e.person, e.role, e.mark FROM evidence e JOIN tree_nodes n ON n.id = e.node_id WHERE n.product_id = ? AND n.removed_at IS NULL ORDER BY e.created_at, e.rowid",
      )
      .all(productId) as unknown as EvidenceRow[];
    return nodes.map((n) => ({
      id: n.id,
      parentId: n.parent_id,
      kind: n.kind,
      text: n.text,
      tag: n.tag,
      status: n.status,
      wasSuspected: n.was_suspected === 1,
      evidence: evidence.filter((e) => e.node_id === n.id).map(toEvidence),
    }));
  }

  /** The node, if it belongs to this product (products never mix) and is in the tree (CHG-050). */
  getNode(productId: string, nodeId: string): { id: string; kind: NodeKind; text: string } | null {
    const r = this.db.prepare("SELECT id, kind, text FROM tree_nodes WHERE id = ? AND product_id = ? AND removed_at IS NULL").get(nodeId, productId) as
      | { id: string; kind: NodeKind; text: string }
      | undefined;
    return r ?? null;
  }

  /** CHG-050: a node's text, also once it left the tree (for history: decisions, the log). */
  nodeText(nodeId: string): string | null {
    const r = this.db.prepare("SELECT text FROM tree_nodes WHERE id = ?").get(nodeId) as { text: string } | undefined;
    return r?.text ?? null;
  }

  /** CHG-050: an undone merge's node leaves the tree; the row stays for what points at it. */
  removeNode(nodeId: string): void {
    this.db.prepare("UPDATE tree_nodes SET removed_at = ? WHERE id = ?").run(this.now(), nodeId);
  }

  /** CHG-009: a node's product and kind, whatever its product. */
  findNode(nodeId: string): { productId: string; kind: NodeKind } | null {
    const r = this.db.prepare("SELECT product_id, kind FROM tree_nodes WHERE id = ?").get(nodeId) as { product_id: string; kind: NodeKind } | undefined;
    return r ? { productId: r.product_id, kind: r.kind } : null;
  }

  addNode(productId: string, node: { parentId: string | null; kind: NodeKind; text: string; tag: CardTag | null }): string {
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO tree_nodes (id, product_id, parent_id, kind, text, tag, status, created_at, was_suspected) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)")
      .run(id, productId, node.parentId, node.kind, node.text, node.tag, this.now(), node.kind === "suspected" ? 1 : 0);
    return id;
  }

  /** CHG-008b: a suspected pain confirmed by a user becomes an opportunity; was_suspected stays. */
  setKind(nodeId: string, kind: NodeKind): void {
    this.db.prepare("UPDATE tree_nodes SET kind = ? WHERE id = ?").run(kind, nodeId);
  }

  getParent(nodeId: string): string | null {
    const r = this.db.prepare("SELECT parent_id FROM tree_nodes WHERE id = ?").get(nodeId) as { parent_id: string | null } | undefined;
    return r?.parent_id ?? null;
  }

  // Conflicts (CHG-008b)

  addConflict(productId: string, nodeId: string, otherNodeId: string): void {
    this.db
      .prepare("INSERT INTO conflicts (id, product_id, node_id, other_node_id, resolved, created_at) VALUES (?, ?, ?, ?, 0, ?)")
      .run(randomUUID(), productId, nodeId, otherNodeId, this.now());
  }

  listConflicts(productId: string): Conflict[] {
    const rows = this.db
      .prepare(
        "SELECT c.id, c.node_id, c.other_node_id, c.resolved FROM conflicts c WHERE c.product_id = ? AND NOT EXISTS (SELECT 1 FROM tree_nodes n WHERE n.id IN (c.node_id, c.other_node_id) AND n.removed_at IS NOT NULL) ORDER BY c.created_at, c.rowid",
      )
      .all(productId) as { id: string; node_id: string; other_node_id: string; resolved: number }[];
    return rows.map((r) => ({ id: r.id, nodeId: r.node_id, otherNodeId: r.other_node_id, resolved: r.resolved === 1 }));
  }

  /** The conflict's product, so callers can check it exists. */
  getConflictProduct(conflictId: string): string | null {
    const r = this.db.prepare("SELECT product_id FROM conflicts WHERE id = ?").get(conflictId) as { product_id: string } | undefined;
    return r?.product_id ?? null;
  }

  setConflictResolved(conflictId: string, resolved: boolean): void {
    this.db.prepare("UPDATE conflicts SET resolved = ? WHERE id = ?").run(resolved ? 1 : 0, conflictId);
  }

  setParent(nodeId: string, parentId: string | null): void {
    this.db.prepare("UPDATE tree_nodes SET parent_id = ? WHERE id = ?").run(parentId, nodeId);
  }

  addEvidence(nodeId: string, e: Omit<Evidence, "id">): void {
    this.db
      .prepare("INSERT INTO evidence (id, node_id, session_id, card_id, quote, person, role, mark, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(randomUUID(), nodeId, e.sessionId, e.cardId, e.quote, e.person, e.role, "answered", this.now());
    this.db.prepare("UPDATE tree_nodes SET status = 'active' WHERE id = ?").run(nodeId);
  }

  /** Removes a session's evidence; nodes left with none are flagged, never deleted (AC-08). */
  removeSessionEvidence(sessionId: string): void {
    const nodeIds = (this.db.prepare("SELECT DISTINCT node_id FROM evidence WHERE session_id = ?").all(sessionId) as { node_id: string }[]).map((r) => r.node_id);
    this.db.prepare("DELETE FROM evidence WHERE session_id = ?").run(sessionId);
    const orphan = this.db.prepare("UPDATE tree_nodes SET status = 'orphaned' WHERE id = ? AND NOT EXISTS (SELECT 1 FROM evidence WHERE node_id = ?)");
    for (const id of nodeIds) orphan.run(id, id);
    this.db.prepare("DELETE FROM merge_items WHERE session_id = ?").run(sessionId);
  }

  /** Deletes a product's whole tree. */
  deleteProductTree(productId: string): void {
    this.db.prepare("DELETE FROM conflicts WHERE product_id = ?").run(productId);
    this.db.prepare("DELETE FROM evidence WHERE node_id IN (SELECT id FROM tree_nodes WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM tree_nodes WHERE product_id = ?").run(productId);
  }

  // Merge items

  hasMergeItems(sessionId: string): boolean {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM merge_items WHERE session_id = ?").get(sessionId) as { n: number };
    return r.n > 0;
  }

  saveMergeItems(sessionId: string, items: Omit<StoredMergeItem, "decision" | "moved">[]): void {
    const insert = this.db.prepare(
      "INSERT INTO merge_items (session_id, card_id, position, proposal, target_node_id, parent_node_id, parent_card_id, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const i of items) insert.run(sessionId, i.cardId, i.position, i.proposal, i.targetNodeId, i.parentNodeId, i.parentCardId, i.reason);
  }

  listMergeItems(sessionId: string): StoredMergeItem[] {
    const rows = this.db.prepare("SELECT * FROM merge_items WHERE session_id = ? ORDER BY position").all(sessionId) as unknown as MergeItemRow[];
    return rows.map((r) => ({
      cardId: r.card_id,
      position: r.position,
      proposal: r.proposal,
      targetNodeId: r.target_node_id,
      parentNodeId: r.parent_node_id,
      parentCardId: r.parent_card_id,
      reason: r.reason,
      decision: r.decision,
      moved: r.moved_proposal
        ? { proposal: r.moved_proposal, targetNodeId: r.moved_target_node_id, parentNodeId: r.moved_parent_node_id, parentCardId: r.moved_parent_card_id }
        : null,
    }));
  }

  setDecision(sessionId: string, cardId: string, decision: MergeDecision, moved: MergePlacement | null): void {
    this.db
      .prepare(
        "UPDATE merge_items SET decision = ?, moved_proposal = ?, moved_target_node_id = ?, moved_parent_node_id = ?, moved_parent_card_id = ? WHERE session_id = ? AND card_id = ?",
      )
      .run(decision, moved?.proposal ?? null, moved?.targetNodeId ?? null, moved?.parentNodeId ?? null, moved?.parentCardId ?? null, sessionId, cardId);
  }
}

function toEvidence(r: EvidenceRow): Evidence {
  return { id: r.id, sessionId: r.session_id, cardId: r.card_id, quote: r.quote, person: r.person, role: r.role };
}
