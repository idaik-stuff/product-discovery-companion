# Spec: CHG-047 | Step 10: the model's ticks and ★ top come pre-selected

Status: `done` | Owner OK: `2026-11-14`.

## Problem and goal

Testing (2026-11-14): on step 10 every ticked opportunity shows a ★ button and "Model would
tick" sits on almost every card, so the board reads as if every card were the top. The top is
one only. The owner wants the board to open with the model's choice already made, and the trio to
change it with one click.

Outcome: when step 10 opens, the opportunities the model would tick come ticked and its ★ top is
the top. Every other ticked card shows a greyed ☆; clicking it makes that card the top and the
earlier one goes back to grey. There is one active ★ at a time.

## Scope

Includes:

1. **Pre-selected on the first draft only.** When the model's opportunities draft arrives, the
   ones it would tick come **ticked**, and its ★ top (and what it also improves) comes as the
   board's **top**. This happens once, when the draft is stored. Later, the trio's choices are
   never changed by the app (no new draft, no re-tick).
2. **Said openly**, as CHG-041 does for its pick: a line over the board, "The model's pick:
   ticked and ★ top. Change anything; only what is ticked when you finish counts." The advice box
   (why, "Could be wrong if") stays as it is.
3. **One active ★.** The top shows a filled ★ with "★ top". Every other ticked need, pain or
   desire shows a greyed ☆ (quiet, like the pencil, "Make this the ★ top" on hover). A click on a
   ☆ makes it the top; the previous top goes back to ☆. Unticking the top clears it (as today).
4. **The "Model would tick" chip goes**, since the ticks themselves now show the model's
   advice. What the trio changes keeps the person icon (as today).
5. **Layout:** the card's marks (☆/★, kind, remove) sit together in one row at the bottom and do
   not overlap the frequency and severity selects (seen overlapping in testing).
6. **Docs:** AGENTS.md product rule for the interview board and CHG-040a get the exception.

Does not include:

- Pre-selecting anything on step 9 (stages and facts are already the model's proposals).
- The merge board and target rounds (CHG-041 is already pre-ticked).
- Any change to what the model receives or to its prompt (no eval needed).

## Departure from the rules, stated once

CHG-040a says "nothing is pre-ticked or pre-chosen". This change makes the model's ticks and ★
top come pre-selected on step 10, as CHG-041 already does for the moment and the target (owner's
decision, 2026-11-14). The safeguards: it is said openly on the board, the trio can change every
tick and the top, and nothing reaches the tree until the trio finishes the board.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 10 opens and the model's draft arrives | The board shows | The opportunities the model would tick are ticked; its top shows "★ top"; the other ticked cards show a greyed ☆; the "model's pick" line is shown |
| AC-02 | A ticked card with a greyed ☆ | The PM clicks the ☆ | That card becomes the ★ top; the earlier top shows ☆ |
| AC-03 | The PM unticked or changed cards | The board is reopened or the page reloads | The trio's choices stay; the app does not re-apply the model's pick |
| AC-04 | The model's top is not among the kept opportunities, or the model ticks nothing (failure case) | The draft is stored | Nothing is pre-selected as top; the ticks that are valid still come ticked; the PM picks the top with ☆ |
| AC-05 | An unticked card or a solution | It is shown | It has no ☆ (it cannot be the top) |

## Notes

- The draft already returns `tick` per opportunity and `top`; today it is stored only as
  `modelTick` and `advice`. The change sets `ticked` and `top` from them in the opportunities
  draft's save (`board-engine.ts`), once, when `oppsDrafted` becomes true.
- `finishBlocker` is unchanged: at least one ticked and a ★ top among them.
- AC-04 has no dedicated test: the draft check already requires the model's ★ top among its
  ticks, and the engine sets the top only when that opportunity was kept and is ticked.
- Verified: `npm run typecheck`, `npm test`, `npm run build`; the board checked in the browser with
  the simulated provider. Older tests that start from an empty board untick the model's pick first.
