import type { MergeInput, MergeProposal, MergeProposalItem } from "../../shared/types.ts";
import { ProviderError } from "./types.ts";

/**
 * CHG-008a: the Scribe (guide 7.5). Its rules live in code: every node id must be in this
 * product's tree, a `same` or `conflict` target keeps the card's node kind (CHG-008b: except a
 * user's opportunity meeting a stakeholder's suspected pain), and a parent card must be another
 * card of this session. A whole answer of the wrong shape is invalid (retried once by the
 * engine); a single bad item is not: that card is offered as `new`.
 */
export function checkMergeProposals(value: unknown, input: MergeInput): MergeProposalItem[] {
  if (!Array.isArray(value) || value.length !== input.cards.length) {
    throw new ProviderError("invalid-output", `The Scribe did not return one proposal per card (${input.cards.length}).`);
  }
  const nodes = new Map(input.tree.map((n) => [n.id, n]));
  const seen = new Set<number>();
  const items = value.map((raw: unknown) => {
    const item = (raw ?? {}) as { position?: unknown; proposal?: unknown; targetNodeId?: unknown; parentNodeId?: unknown; parentCard?: unknown; reason?: unknown };
    const position = item.position;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > input.cards.length || seen.has(position)) {
      throw new ProviderError("invalid-output", "The Scribe returned a proposal for a card that does not exist, or two for one card.");
    }
    seen.add(position);
    const card = input.cards[position - 1]!;
    const reason = typeof item.reason === "string" ? item.reason.trim() : "";
    const asNew = (why: string): MergeProposalItem => ({
      position,
      proposal: "new",
      targetNodeId: null,
      parentNodeId: null,
      parentCard: null,
      reason: `Offered as new: ${why}`,
    });
    const proposal = item.proposal as MergeProposal;
    if (proposal === "same" || proposal === "conflict") {
      const target = typeof item.targetNodeId === "string" ? nodes.get(item.targetNodeId) : undefined;
      if (!target) return asNew("the proposed node is not in this product's tree.");
      // CHG-008b: the one exception: a user's opportunity can be the same as a stakeholder's suspected pain.
      const suspicionMet = proposal === "same" && card.nodeKind === "opportunity" && target.kind === "suspected";
      if (target.kind !== card.nodeKind && !suspicionMet) return asNew(`the proposed node is a ${target.kind}, not a ${card.nodeKind}.`);
      return { position, proposal, targetNodeId: target.id, parentNodeId: null, parentCard: null, reason };
    }
    if (proposal === "child") {
      // A parent node must be in this product's tree; failing that, a valid parent card is used.
      if (typeof item.parentNodeId === "string" && nodes.has(item.parentNodeId)) {
        return { position, proposal, targetNodeId: null, parentNodeId: item.parentNodeId, parentCard: null, reason };
      }
      const parentCard = item.parentCard;
      if (typeof parentCard === "number" && Number.isInteger(parentCard) && parentCard >= 1 && parentCard <= input.cards.length && parentCard !== position) {
        return { position, proposal, targetNodeId: null, parentNodeId: null, parentCard, reason };
      }
      if (typeof item.parentNodeId === "string" && item.parentNodeId) return asNew("the proposed parent is not in this product's tree.");
      return asNew("the proposed parent is neither a node of this product nor another card of this session.");
    }
    if (proposal === "new") return { position, proposal, targetNodeId: null, parentNodeId: null, parentCard: null, reason };
    return asNew("the proposal had no valid type.");
  });
  return items.sort((a, b) => a.position - b.position);
}

/** CHG-008a: every card offered as new, when the Scribe cannot help (AC-09). */
export function allNew(input: MergeInput, why: string): MergeProposalItem[] {
  return input.cards.map((c) => ({ position: c.position, proposal: "new", targetNodeId: null, parentNodeId: null, parentCard: null, reason: why }));
}
