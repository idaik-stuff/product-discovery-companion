import type { ProductNote } from "../../shared/types.ts";
import type { Store } from "../storage/store.ts";
import { groupCardOf, groupOf, roundOf } from "./rounds.ts";

/**
 * CHG-026: the stakeholder's notes of a product, one per round, for the PM to read where the
 * stakeholder's bias matters (the product tree, Prioritization, Ideation). Read from storage only;
 * nothing here is ever given to a model, merged or counted.
 */
export function productNotes(store: Store, productId: string): ProductNote[] {
  const typeNodes = store.tree.listNodes(productId).filter((n) => n.kind === "user_type");
  const notes: ProductNote[] = [];
  for (const s of store.listSessions(productId)) {
    if (roundOf(s) !== s.id) continue;
    const note = store.getNote(s.id);
    if (!note || !note.text.trim()) continue;
    const card = groupCardOf(store, s.id);
    const node = card ? typeNodes.find((n) => n.evidence.some((e) => e.cardId === card.id)) : undefined;
    notes.push({
      roundSessionId: s.id,
      userType: node?.text ?? groupOf(store, s.id) ?? note.groupText,
      nodeId: node?.id ?? null,
      text: note.text,
    });
  }
  return notes;
}
