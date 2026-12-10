import type {
  Criterion,
  Decision,
  DecisionLog,
  EvidenceSnapshot,
  PrioritizationLevel,
  PriorityRow,
  ProductTree,
  RatingValue,
  ReviewNotice,
  TreeNode,
} from "../../shared/types.ts";
import { OPPORTUNITIES_STEP, PRIORITIZE_STEP } from "../../shared/steps.ts";
import { painFacts } from "./wall.ts";
import type { Store } from "../storage/store.ts";
import type { StoredDecision } from "../storage/prioritization-store.ts";
import type { MergeEngine } from "./merge-engine.ts";
import { EngineError } from "./session-engine.ts";

/** How many items a hint shows at most: whole quotes and node texts, never rewritten. */
const MAX_HINT_ITEMS = 2;

/**
 * CHG-009: opportunity prioritization. Process in code: one level of siblings at a time, hints
 * assembled only from tree data (no model), ratings without a score, a target that needs a user
 * quote, superseded decisions kept, and "review the decision?" when the evidence moved.
 */
export class PrioritizationEngine {
  constructor(
    private readonly store: Store,
    private readonly merge: MergeEngine,
  ) {}

  /** The level whose children are compared: parent = null for the top (root opportunities, plus moments to drill into). */
  level(productId: string, parentId: string | null): PrioritizationLevel {
    const tree = this.merge.tree(productId);
    const byId = new Map(tree.nodes.map((n) => [n.id, n]));
    if (parentId !== null) {
      const parent = byId.get(parentId);
      if (!parent || (parent.kind !== "moment" && parent.kind !== "opportunity")) throw new EngineError(400, "Choose a moment or an opportunity of this product");
    }
    const children = (id: string | null) => tree.nodes.filter((n) => n.parentId === id);
    // AC-04: a suspected pain no user confirmed yet is shown at the top level, never choosable.
    const comparable = (n: TreeNode) => n.kind === "opportunity" || n.kind === "suspected";
    const isRootOpportunity = (n: TreeNode) => comparable(n) && (!n.parentId || !byId.has(n.parentId));
    const siblings = parentId === null ? tree.nodes.filter(isRootOpportunity) : children(parentId).filter(comparable);
    const decisions = this.store.priorities.listDecisions(productId);
    const target = this.current(decisions, byId);
    const ratings = this.store.priorities.ratingsOf(siblings.map((n) => n.id));

    const rows: PriorityRow[] = siblings.map((n) => {
      const users = userSessions(n);
      const choosable = users.size > 0 && n.kind === "opportunity";
      return {
        nodeId: n.id,
        text: n.text,
        tag: n.tag,
        counter: n.counter,
        suspectedState: n.suspectedState,
        hasChildren: children(n.id).some((c) => c.kind === "opportunity"),
        hints: this.hints(n, tree, users),
        ratings: ratings.get(n.id) ?? {},
        choosable,
        notChoosableReason: choosable ? null : n.wasSuspected ? "Not heard from any user yet: a target needs at least one user quote." : "No user quote yet: a target needs at least one.",
        thin: (n.counter?.users ?? users.size) < 2,
        isTarget: target?.nodeId === n.id,
      };
    });

    const path: PrioritizationLevel["path"] = [];
    for (let id = parentId; id; id = byId.get(id)?.parentId ?? null) {
      const n = byId.get(id);
      if (!n) break;
      path.unshift({ nodeId: n.id, text: n.text, kind: n.kind });
    }

    return {
      productId,
      goals: tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text),
      path,
      moments:
        parentId === null
          ? tree.nodes.filter((n) => n.kind === "moment").map((m) => ({ nodeId: m.id, text: m.text, opportunities: children(m.id).filter((c) => c.kind === "opportunity").length }))
          : [],
      rows,
      target,
      notice: this.notice(target, tree),
      interviewNext: this.interviewNext(tree),
    };
  }

  setRating(nodeId: string, criterion: Criterion, value: RatingValue | null): void {
    const node = this.store.tree.findNode(nodeId);
    if (!node || (node.kind !== "opportunity" && node.kind !== "suspected")) throw new EngineError(400, "Only opportunities and suspected pains are rated");
    this.store.tx(() => this.store.priorities.setRating(nodeId, criterion, value));
  }

  /** Chooses the product's target opportunity; the current one is superseded, never deleted. */
  choose(productId: string, nodeId: string, reason: string): DecisionLog {
    const why = reason.trim();
    if (!why) throw new EngineError(400, "Say in one sentence why this opportunity");
    const tree = this.merge.tree(productId);
    const node = tree.nodes.find((n) => n.id === nodeId);
    if (!node || node.kind !== "opportunity") throw new EngineError(400, "Choose an opportunity of this product");
    if (userSessions(node).size === 0) throw new EngineError(400, "A target opportunity needs at least one user quote");
    this.store.tx(() => this.store.priorities.addTarget(productId, nodeId, why, snapshotOf(node, tree)));
    return this.log(productId);
  }

  log(productId: string): DecisionLog {
    const tree = this.merge.tree(productId);
    const byId = new Map(tree.nodes.map((n) => [n.id, n]));
    const all = this.store.priorities.listDecisions(productId);
    const target = this.current(all, byId);
    return { target, notice: this.notice(target, tree), log: all.map((d) => this.withText(d, byId)) };
  }

  /** Hints from the tree only; an empty list is shown as "?" (AC-02). */
  private hints(n: TreeNode, tree: ProductTree, users: Set<string>): Record<Criterion, string[]> {
    const sessions = [...users];
    const size = n.counter && n.counter.users > 0 ? [`${n.counter.users} of ${n.counter.of} users`] : users.size > 0 ? [`${users.size} user ${users.size === 1 ? "session" : "sessions"}`] : [];
    const alternatives = tree.nodes
      .filter((a) => a.kind === "alternative" && a.evidence.some((e) => users.has(e.sessionId)))
      .slice(0, MAX_HINT_ITEMS)
      .map((a) => `Today they: ${a.text}`);
    const rationale = tree.nodes.filter((r) => r.kind === "rationale").slice(0, MAX_HINT_ITEMS).map((r) => `Stakeholder: ${r.text}`);
    const company = tree.nodes
      .filter((c) => c.kind === "mission" || c.kind === "goal")
      .concat(tree.nodes.filter((c) => c.kind === "rationale"))
      .slice(0, 3)
      .map((c) => `${c.kind === "mission" ? "Mission" : c.kind === "goal" ? "Goal" : "Rationale"}: ${c.text}`);
    const quotes = n.evidence
      .filter((e) => e.role === "user")
      .slice(0, MAX_HINT_ITEMS)
      .map((e) => `“${e.quote}” — ${e.person}`);
    const mattersMost = sessions.flatMap((id) =>
      this.store
        .listCards(id)
        .filter((c) => (c.step === OPPORTUNITIES_STEP || c.step === PRIORITIZE_STEP) && c.kind === "question" && c.answer.trim())
        .map((c) => `Most important to them: ${c.answer}`),
    );
    // CHG-030: what the wall shows: how many chose it as their top pain, and their frequency and severity.
    const facts = painFacts(this.store, n);
    const wall = [
      ...(facts.topFor > 0 ? [`Top pain for ${facts.topFor} ${facts.topFor === 1 ? "user" : "users"}`] : []),
      ...facts.ratings.slice(0, MAX_HINT_ITEMS).map((r) => `${r.person}: ${r.frequency}; ${r.severity}`),
    ];
    return {
      size,
      market: [...alternatives, ...rationale],
      company,
      customer: [...wall, ...quotes, ...mattersMost.slice(0, 1)],
    };
  }

  /** CHG-050: a node an undone merge removed still shows its text in the log. */
  private withText(d: StoredDecision, byId: Map<string, TreeNode>): Decision {
    return { ...d, nodeText: byId.get(d.nodeId)?.text ?? this.store.tree.nodeText(d.nodeId) ?? "(missing)" };
  }

  private current(decisions: StoredDecision[], byId: Map<string, TreeNode>): Decision | null {
    const d = decisions.find((x) => x.kind === "target_opportunity" && !x.supersededBy);
    return d ? this.withText(d, byId) : null;
  }

  /** AC-05: the counter changed, or a contradiction appeared, since the decision. */
  private notice(target: Decision | null, tree: ProductTree): ReviewNotice | null {
    if (!target) return null;
    const node = tree.nodes.find((n) => n.id === target.nodeId);
    if (!node) return null;
    const now = snapshotOf(node, tree);
    const changes: string[] = [];
    if (now.users !== target.snapshot.users || now.of !== target.snapshot.of) {
      changes.push(`The counter went from ${target.snapshot.users} of ${target.snapshot.of} to ${now.users} of ${now.of} users.`);
    }
    if (now.openConflicts > target.snapshot.openConflicts) changes.push("It has a new contradiction.");
    // CHG-015a, AC-07: a test result questions the opportunity itself. The decision stays as it is.
    for (const q of this.store.testing.questioning(node.id)) changes.push(`A test of “${q.assumption}” questions this opportunity: ${q.reason}`);
    if (changes.length === 0) return null;
    const parent = node.parentId ? tree.nodes.find((n) => n.id === node.parentId) : undefined;
    return { nodeId: node.id, text: node.text, parentId: parent && (parent.kind === "moment" || parent.kind === "opportunity") ? parent.id : null, changes };
  }

  /** AC-09: user types never interviewed, and moments whose opportunities all rest on fewer than two users. */
  private interviewNext(tree: ProductTree): string[] {
    const types = tree.coverage.types.filter((t) => t.sessions === 0).map((t) => `${t.text}: not interviewed yet`);
    const moments = tree.nodes
      .filter((m) => m.kind === "moment")
      .filter((m) => {
        const opps = tree.nodes.filter((o) => o.parentId === m.id && o.kind === "opportunity");
        return opps.length > 0 && opps.every((o) => (o.counter?.users ?? 0) < 2);
      })
      .map((m) => `Users who live “${m.text}”: its opportunities rest on fewer than two users`);
    return [...types, ...moments];
  }
}

function userSessions(n: TreeNode): Set<string> {
  return new Set(n.evidence.filter((e) => e.role === "user").map((e) => e.sessionId));
}

function snapshotOf(n: TreeNode, tree: ProductTree): EvidenceSnapshot {
  return {
    users: n.counter?.users ?? userSessions(n).size,
    of: n.counter?.of ?? tree.userSessions,
    sessionIds: [...userSessions(n)],
    openConflicts: tree.conflicts.filter((c) => !c.resolved && (c.nodeId === n.id || c.otherNodeId === n.id)).length,
  };
}


