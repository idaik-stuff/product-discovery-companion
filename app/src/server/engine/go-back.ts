import type { GoBackPhase, GoBackPreview } from "../../shared/types.ts";
import type { Store } from "../storage/store.ts";
import { EngineError } from "./session-engine.ts";

/**
 * CHG-050 part 2: go back to a product phase. The current decision of that phase and what came
 * after it are superseded (kept, read-only, with their date), never deleted, and nothing new takes
 * their place until the trio chooses again:
 * - "target" (C2): the target, the solution going forward, its MVP and its intent.md.
 * - "forward" (C4): the solution going forward, its MVP and its intent.md.
 * Sessions, the tree, C3's wall and options, assumptions and experiments stay as they are.
 */
export class GoBackEngine {
  constructor(private readonly store: Store) {}

  preview(productId: string, phase: GoBackPhase): GoBackPreview {
    const s = this.state(productId, phase);
    const history = [
      ...(phase === "target" && s.target ? [`Target: “${s.target.text}”`] : []),
      ...(s.forward ? [s.forward.solution ? `Going forward: “${s.forward.solution}”` : "The decision that no solution goes forward"] : []),
      ...(s.mvp ? [`The MVP of “${s.mvp.solution}”`] : []),
      ...(s.intentMd ? [`intent.md${s.forward?.solution ? ` for “${s.forward.solution}”` : ""}`] : []),
    ];
    const unchanged = phase === "target" ? ["Sessions and the tree", "C3's ideas and options", "Assumptions and experiments"] : ["The target", "C3's ideas and options", "Assumptions and experiments"];
    return { phase, history, unchanged };
  }

  /** Supersedes the phase's current decision and what came after it, in one transaction. */
  goBack(productId: string, phase: GoBackPhase): GoBackPreview {
    const preview = this.preview(productId, phase);
    this.store.tx(() => this.supersede(productId, phase));
    return preview;
  }

  /** The writes of `goBack`, for a caller already in a transaction (part 3, undoing a merge). */
  supersede(productId: string, phase: GoBackPhase): void {
    const s = this.state(productId, phase);
    if (s.intentMd && s.forward) this.store.intent.supersedeMd(s.forward.id);
    if (s.mvp) this.store.ideation.supersedeMvp(s.mvp.opportunityId);
    if (s.forward) this.store.testing.supersedeSolutionDecision(productId);
    if (phase === "target") this.store.priorities.supersedeTarget(productId);
  }

  /** What is current now; a phase with nothing to go back from is a 409. */
  private state(productId: string, phase: GoBackPhase) {
    if (!this.store.getProduct(productId)) throw new EngineError(404, "Product not found");
    if (phase !== "target" && phase !== "forward") throw new EngineError(400, "Go back to the target (C2) or to what goes forward (C4)");
    const t = this.store.priorities.listDecisions(productId).find((d) => !d.supersededBy) ?? null;
    const target = t ? { nodeId: t.nodeId, text: this.store.tree.nodeText(t.nodeId) ?? "(missing)" } : null;
    const f = this.store.testing.listSolutionDecisions(productId).find((d) => !d.supersededBy) ?? null;
    const forward = f ? { id: f.id, solution: f.solutionId ? this.solutionText(f.solutionId) : null } : null;
    const m = target ? this.store.ideation.currentMvp(target.nodeId) : null;
    const mvp = m ? { opportunityId: m.opportunityId, solution: this.solutionText(m.solutionId) } : null;
    const intentMd = f ? this.store.intent.currentMd(f.id) !== null : false;
    if (phase === "target" && !target) throw new EngineError(409, "There is no target to go back from");
    if (phase === "forward" && !forward && !mvp) throw new EngineError(409, "No solution is going forward yet");
    return { target, forward, mvp, intentMd };
  }

  private solutionText(solutionId: string): string {
    const s = this.store.ideation.getSolution(solutionId);
    return s ? (this.store.ideation.getIdea(s.ideaId)?.text ?? "") : "";
  }
}
