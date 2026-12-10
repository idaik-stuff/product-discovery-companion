# Spec: CHG-048 | Change an earlier step and choose what happens to the later ones

Status: `done` | Owner OK: `2026-11-14` (corrected the same day, see "Correction").

## Problem and goal

Testing (2026-11-14): the PM goes back to an earlier step to change an answer. The bin removes
the card, the PM picks another of the step's options and adds the new card. The later steps were
built on the old answer, and the interview board (steps 9 and 10) is drafted once and never
again, so nothing lets the PM start them over.

Outcome: when the PM leaves a changed step (Next step) whose later steps already have answers, a
popup warns that they may be affected and lets the PM regenerate them or keep them.

## Correction (owner, 2026-11-14)

The first version regenerated the step's own suggestions when its last card was removed, and
asked about later steps at that moment. That was a misunderstanding. The owner's flow: the bin
only removes the card, so the step's options can be picked again; the warning comes when the new
card is added. Second correction (owner, same day): the warning is a modal popup, and it comes on
**Next step**, not on Add answer, so the PM can change the step freely and decide once.

## Scope

Includes:

1. **The bin only removes the card** (as CHG-035): a card made from an option unticks it and
   frees the options it covered; later cards are flagged for review. No question is asked, and
   the step keeps its suggestions. Adding a card asks nothing either.
2. **Next step from a changed step asks first.** A step is changed when, while later steps have
   answers, a card of it is added, removed or its answer edited. On "Next step" (or Skip) from
   such a step, if any later step of this session has its own cards, or the interview board was
   started, a modal popup says "Later steps may be affected", names them ("Step 1 has 1 answer;
   the interview board has stages and opportunities") and offers:
   - **Regenerate the later steps**: the PM moves on; the later steps' own cards and
     suggestions are removed and the interview board is emptied, so each one is generated again
     when the PM reaches it (the board at step 9; with CHG-047, step 10 opens with the model's new
     pick). The dialog says this cannot be undone.
   - **Keep them**: the PM moves on; the later cards stay, flagged for review, and later
     suggestions nobody answered are redone when reached.
   - **Cancel (stay here)**, or Escape: the PM stays on the step.
   Nothing behind the popup can be used until the PM chooses. Once chosen, the step is not asked
   about again until it changes again. A step that did not change moves on with no question.
3. **Never removed by Regenerate**: cards copied from an earlier round, cards of retired steps and
   notes, and anything already in the product tree.
4. Only in an open session, on a step that takes cards (the board's steps are not marked).

Does not include:

- Regenerating the current step's own suggestions (a "Draft again" button).
- Regenerating a later step while keeping its cards. Undo.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | The PM came back to a step whose card came from an option | The PM removes the card with the bin | It goes with no question; the step keeps its options, and another can be picked |
| AC-02 | The PM came back to a step | The PM adds a card, or clicks Next without changing anything | Adding asks nothing; an unchanged step moves on with no question |
| AC-03 | A changed step whose later steps have answers | The PM clicks Next step (or Skip) | A modal popup names the later steps and the number of answers and offers Regenerate / Keep / Cancel; the server refuses to move without the choice (409) |
| AC-04 | That popup | The PM chooses Regenerate | The PM moves on; the later own cards and suggestions are removed; the board is emptied |
| AC-05 | That popup | The PM chooses Keep | The PM moves on; the later cards stay, flagged for review; the board stays; not asked again |
| AC-06 | That popup | The PM chooses Cancel or presses Escape | The PM stays on the step; nothing changes |
| AC-07 | A new step 8 story, then Next with Regenerate, after a board was drafted | The PM reaches step 9 | The journey is drafted anew from the new story |
| AC-08 | Later steps hold copied cards, retired-step cards or notes (failure case) | The PM chooses Regenerate | Those stay; only this session's own cards are removed |

## Notes

- `shared/regenerate.ts` (`laterAnswers`, `regenerable`, `hasLaterAnswers`) decides what counts;
  the screen uses it to ask before the call, and the server to refuse an add without a choice.
- `session-engine.ts`: `addAnswer`, `removeCard`, `unpick` and `editCard` (current step, answer
  changed) mark the step changed (`changedSteps`, in memory: a server restart forgets it; the
  later cards stay flagged). `next`/`skip` (`moveForward(…, later?)`) refuse a changed step without
  `later`, then run `regenerateLater` (later own cards and suggestions go, `BoardEngine.reset`
  empties the board; removed step 8 cards have the story judged again) or, for `keep`, the removal
  follow-up (later cards flagged, unused later suggestions redone). The view carries
  `laterChoiceDue`.
- `POST /api/sessions/:id/next` and `/skip` take an optional `{ later }`. `LaterStepsDialog` in
  `Session.tsx` is a modal popup (`.modal-backdrop`, `aria-modal`), Escape is Cancel.
- "Change my pick" (CHG-019) and the bin are unchanged from before CHG-048.
- Product rules hold: regenerating is the PM's action; nothing reaches the tree without the PM.
  No prompt change, so no `eval:guide`.
- Verified: `npm run typecheck`, `npm test` (`regenerate-step.test.ts`,
  `web/regenerate-ui.test.tsx`), `npm run build`, and the flow in the browser with the simulated
  provider.
