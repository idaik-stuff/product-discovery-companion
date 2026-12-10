# Spec: CHG-004 | Fix spelling before text goes into the tree

Status: `implemented` | Owner OK: `idaik-stuff`, 2026-11-09.

## Problem and goal

The PM types fast during a live interview, so answers and own questions carry typos into the
tree. Goal: what goes into the tree is spelled correctly, with exactly the same meaning and
words as typed.

## Scope

Includes:

- When the PM adds an answer, writes an own question, or saves an edited card, the text is
  checked for spelling before it is stored in the tree.
- **Only** spelling and obvious typing mistakes are fixed (letters, accents, doubled or
  swapped letters, missing apostrophes). Words, word order, tone, grammar choices, names,
  numbers and slang stay exactly as typed. Works in English and Spanish.
- A code safety check rejects any "correction" that changes more than spelling (for example a
  different number of words, or a word changed beyond a small number of letters); then the
  text is stored exactly as typed.
- A corrected card shows a small "spelling fixed" tag; the PM can see the original and undo
  the correction.
- If the check fails or is unavailable, the text is stored as typed; the interview never waits
  or stops because of it.

Does not include: grammar or style rewriting; correcting the suggested questions (they are
already correct); correcting the trigger prompt.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Answer "We wnat to make mony with the land" | The PM adds it | The card reads "We want to make money with the land", tagged "spelling fixed" |
| AC-02 | Spanish answer "Queremos ganar dinero con el terreno de alado" | Added | Only "de alado" → "de al lado"; nothing else changes |
| AC-03 | Answer with no mistakes, names or slang ("Gonna ask Ikea's PM, 20 min tops") | Added | Stored exactly as typed, no tag |
| AC-04 | The checker returns a text that changes words or meaning | — | The safety check rejects it; the card keeps the typed text |
| AC-05 | A corrected card | The PM opens the original and undoes the correction | The card shows exactly what was typed; the tag disappears |
| AC-06 | Failure: the AI is unavailable or slow | An answer is added | The card is stored as typed at once; nothing blocks |
| AC-07 | An own question with typos | Added | The "Asked" text is corrected the same way |

## Notes

- **Speed (decided by the owner, 2026-11-09):** the card appears at once as typed, and the
  corrected text replaces it a few seconds later, with the tag. The interview never waits for
  the check (~8 s through Claude Code).
- The original typed text is always kept, so nothing is lost (design document: a card keeps
  the verbatim).
- The next suggestions use the corrected text once it is ready.
- Cost: one extra Claude call per answer.
- Coming up for the next steps is prepared after the check, from the corrected text.
- Known limit of the safety check: a one-letter change that makes another real word ("make" →
  "take") passes the code check; the model's instructions forbid it. Bigger changes (added,
  removed or reordered words, changed numbers, rewritten words) are always rejected.
- The Simulated provider has no spelling check; with it, text stays as typed.

### Verification (2026-11-09)

- `npm run typecheck`, `npm test` (110), `npm run build`: passed. The safety check has 19
  cases, including one seen with a real model: fixing "de alado" it dropped "de" ("al lado");
  the first version of the check let that through, so splits and joins are now limited to one
  letter of difference, and that case is rejected.
- Real Claude Code (haiku), test server: "Wat does the compnay want?" → "What does the company
  want?"; "We wnat to make mony … nex to the mall" → "We want to make money … next to the mall";
  "esta … sabados, unos 300 coches" → "está … sábados, unos 300 coches". ~8–9 s per check, in
  the background. Browser: "spelling fixed" tag, Show original, Undo.
