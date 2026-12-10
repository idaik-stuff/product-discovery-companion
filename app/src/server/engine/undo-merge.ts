import { closedGoBackTargets } from "../../shared/steps.ts";
import type { SessionView, UndoMergePreview } from "../../shared/types.ts";
import type { Store } from "../storage/store.ts";
import type { GoBackEngine } from "./go-back.ts";
import { isNewRound } from "./rounds.ts";
import { EngineError, type SessionEngine } from "./session-engine.ts";

/**
 * CHG-050 part 3: go back to a step of a closed session.
 *
 * A session waiting for its merge reopens (its review starts again). A merged session has its merge
 * undone: its evidence leaves the tree, and so do the nodes only it made. Later merges that rest on
 * those nodes (their evidence on them, their nodes placed under them, or a contradiction paired with
 * them) are undone too and go back to Waiting for merge, their cards intact. A node's maker is the
 * session of its first evidence (Finish adds a node and its evidence together). A node that leaves
 * the tree is marked, never deleted, so history can still name it. A target set from these merges is
 * superseded with what came after it (part 2). Nothing changes until the PM confirms.
 */
export class UndoMergeEngine {
  constructor(
    private readonly store: Store,
    private readonly sessions: SessionEngine,
    private readonly goBack: GoBackEngine,
  ) {}

  preview(sessionId: string, step: number): UndoMergePreview {
    const p = this.plan(sessionId, step);
    const person = (id: string) => this.store.getSession(id)?.person ?? "";
    return {
      sessionId,
      step,
      merged: p.merged,
      dependants: p.dependants.map((id) => ({ id, person: person(id) })),
      nodes: p.leaving.map((n) => n.text),
      sharedEvidence: p.sharedEvidence,
      history: p.supersedeTarget ? this.goBack.preview(p.productId, "target").history : [],
    };
  }

  /** Undoes the merges (or reopens the review), then moves the session to `step`. */
  undo(sessionId: string, step: number): SessionView {
    const p = this.plan(sessionId, step);
    this.store.tx(() => {
      if (p.supersedeTarget) this.goBack.supersede(p.productId, "target");
      for (const id of [...p.dependants, sessionId]) {
        this.store.tree.removeSessionEvidence(id); // also drops the merge review
        this.store.deleteMergeChoice(id); // CHG-040b
      }
      for (const n of p.leaving) this.store.tree.removeNode(n.id);
      for (const id of p.dependants) this.store.setMergeState(id, "pending");
      this.store.setMergeState(sessionId, "open");
    });
    // The step it was closed at: it is open there already.
    return step === this.store.getSession(sessionId)!.currentStep ? this.sessions.view(sessionId) : this.sessions.goTo(sessionId, step);
  }

  private plan(sessionId: string, step: number) {
    const s = this.store.getSession(sessionId);
    if (!s) throw new EngineError(404, "Session not found");
    if (s.mergeState === "open") throw new EngineError(409, "The session is open: go back from its tree");
    const board = this.store.getBoard(sessionId) !== null;
    if (!closedGoBackTargets(s.currentStep, { newRound: isNewRound(s), board }).includes(step)) throw new EngineError(409, "This step cannot be gone back to");
    const productId = s.productId;
    if (s.mergeState === "pending") return { productId, merged: false, dependants: [] as string[], leaving: [] as { id: string; text: string }[], sharedEvidence: 0, supersedeTarget: false };

    const nodes = this.store.tree.listNodes(productId);
    const maker = new Map(nodes.map((n) => [n.id, n.evidence[0]?.sessionId ?? null]));
    const conflicts = this.store.tree.listConflicts(productId);
    const merged = this.store.listSessions(productId).filter((x) => x.mergeState === "merged" && x.id !== sessionId);
    // Grow the set of undone merges until no other merge rests on their nodes.
    const undone = new Set([sessionId]);
    const dependants: string[] = [];
    for (let grew = true; grew; ) {
      grew = false;
      const made = new Set(nodes.filter((n) => undone.has(maker.get(n.id) ?? "")).map((n) => n.id));
      for (const t of merged) {
        if (undone.has(t.id)) continue;
        const own = nodes.filter((n) => maker.get(n.id) === t.id).map((n) => n.id);
        const restsOn =
          nodes.some((n) => made.has(n.id) && n.evidence.some((e) => e.sessionId === t.id)) ||
          nodes.some((n) => own.includes(n.id) && n.parentId !== null && made.has(n.parentId)) ||
          conflicts.some((c) => (own.includes(c.nodeId) && made.has(c.otherNodeId)) || (own.includes(c.otherNodeId) && made.has(c.nodeId)));
        if (restsOn) {
          undone.add(t.id);
          dependants.push(t.id);
          grew = true;
        }
      }
    }
    const leaving = nodes.filter((n) => undone.has(maker.get(n.id) ?? "")).map((n) => ({ id: n.id, text: n.text }));
    const leavingIds = new Set(leaving.map((n) => n.id));
    const sharedEvidence = nodes.filter((n) => !leavingIds.has(n.id)).reduce((sum, n) => sum + n.evidence.filter((e) => undone.has(e.sessionId)).length, 0);

    // A target set from these merges: its node leaves the tree, or one of their merge boards chose it.
    const target = this.store.priorities.listDecisions(productId).find((d) => !d.supersededBy) ?? null;
    const chosenByBoard = (id: string) =>
      Object.values(this.store.getMergeChoice(id).choice.target).some((c) => {
        const key = c.key.startsWith("card:") ? nodes.find((n) => n.evidence.some((e) => e.sessionId === id && e.cardId === c.key.slice(5)))?.id : c.key;
        return key === target?.nodeId;
      });
    const supersedeTarget = !!target && (leavingIds.has(target.nodeId) || [...undone].some(chosenByBoard));
    // Later merges first, in the order they were merged (dependants of dependants come after).
    return { productId, merged: true, dependants, leaving, sharedEvidence, supersedeTarget };
  }
}
