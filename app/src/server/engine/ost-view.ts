import type { OstAssumption, OstBranch, OstSolution, OstView } from "../../shared/types.ts";
import type { Store } from "../storage/store.ts";
import { EngineError } from "./session-engine.ts";

/**
 * CHG-013a: the complete OST below the product tree's opportunities. Built from the phase tables
 * (decisions, ideas, solutions, assumptions, positions) each time it is asked for; nothing is
 * copied into `tree_nodes`, so the interview tree keeps only what people said. No model call.
 */
export function buildOst(store: Store, productId: string): OstView {
  if (!store.getProduct(productId)) throw new EngineError(404, "Product not found");

  const nodes = new Map(store.tree.listNodes(productId).map((n) => [n.id, n]));
  const assumptions = store.assumptions.list(productId);
  const positions = store.assumptions.positions(productId);
  const tests = store.testing.list(productId);
  const goingForward = store.testing.listSolutionDecisions(productId).find((d) => !d.supersededBy)?.solutionId ?? null;

  // Decisions come newest first; the first one seen per opportunity is its latest.
  const latest = new Map<string, { reason: string; current: boolean }>();
  for (const d of store.priorities.listDecisions(productId)) {
    const seen = latest.get(d.nodeId);
    if (!seen) latest.set(d.nodeId, { reason: d.reason, current: d.supersededBy === null });
    else if (d.supersededBy === null) seen.current = true;
  }

  const toAssumption = (a: (typeof assumptions)[number]): OstAssumption => {
    const p = positions.get(a.id);
    return {
      id: a.id,
      text: a.text,
      category: a.category,
      importance: p?.importance ?? null,
      evidence: p?.evidence ?? null,
      testFirst: p?.testFirst ?? false,
      testOnce: a.solutionIds.length > 1,
      strategyText: a.origin === "strategy" && a.sourceNodeId ? (nodes.get(a.sourceNodeId)?.text ?? null) : null,
      tests: tests
        .filter((t) => t.assumptionId === a.id)
        .map((t) => ({ id: t.id, type: t.type, criterion: t.criterion, state: t.state, resultN: t.resultN, resultM: t.resultM, verdict: t.verdict, learning: t.learning })),
    };
  };

  const branches: OstBranch[] = [];
  for (const [opportunityId, decision] of latest) {
    const solutions: OstSolution[] = store.ideation.listIdeas(opportunityId).map((idea) => {
      const solution = idea.solutionId ? store.ideation.getSolution(idea.solutionId) : null;
      return {
        ideaId: idea.id,
        solutionId: idea.solutionId,
        text: idea.text,
        chosen: idea.chosen,
        goingForward: idea.solutionId !== null && idea.solutionId === goingForward,
        howItSolves: solution?.howItSolves || null,
        assumptions: idea.solutionId && idea.chosen ? assumptions.filter((a) => a.solutionIds.includes(idea.solutionId!)).map(toAssumption) : [],
      };
    });
    solutions.sort((a, b) => Number(b.chosen) - Number(a.chosen));
    branches.push({ opportunityId, opportunityText: nodes.get(opportunityId)?.text ?? "", current: decision.current, reason: decision.reason, solutions });
  }
  // Map order is newest decision first; keep it, with the current target on top.
  branches.sort((a, b) => Number(b.current) - Number(a.current));
  return { productId, branches };
}
