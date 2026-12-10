import { useEffect, useState } from "react";
import type { ProductNote } from "../shared/types.ts";
import { api } from "./api.ts";
import { SpellingFixed } from "./spelling.tsx";

/**
 * CHG-026: the stakeholder's notes of a product (one per round): what they believe hurts each user
 * type, and the solution they have in mind. Shown as context only, never as evidence; nothing
 * matches them against what users said.
 */
export function useProductNotes(productId: string): ProductNote[] {
  const [notes, setNotes] = useState<ProductNote[]>([]);
  useEffect(() => {
    api.stakeholderNotes(productId).then(setNotes, () => setNotes([]));
  }, [productId]);
  return notes;
}

export const NOTE_LABEL = "Stakeholder's note: a belief, not evidence";

/** One note, as a small grey box with its one paragraph. */
export function NoteBox({ note, heading }: { note: ProductNote; heading?: string }) {
  if (!note.text.trim()) return null;
  return (
    <div className="note-box" role="note" aria-label={`${NOTE_LABEL} (${note.userType})`}>
      <p className="hint small">{heading ?? NOTE_LABEL}</p>
      <p>
        {note.text} <SpellingFixed k="note.text" id={note.roundSessionId} />
      </p>
    </div>
  );
}
