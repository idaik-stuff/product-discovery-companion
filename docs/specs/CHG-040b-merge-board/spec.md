# Spec: CHG-040b | The merge board: two tabs, the target, then solutions

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
mockup [mockups/review-merge-board.html](mockups/review-merge-board.html)) and the owner's
decisions of 2026-11-13. Mockup: [mockups/merge-board.html](mockups/merge-board.html). It follows
[CHG-040a](../CHG-040a-interview-board/spec.md), the interview board.

## Problem and goal

After CHG-040a, each interview ends with the trio's board, but the merge is still a list of cards
decided one by one. The trio cannot see the interviews of a segment side by side, nor what the
merge did to fit them together, and has to go through C1 and C2 before looking for solutions.

Goal: merging an interview shows the segment's interviews side by side and the merged board as it
will be, with the model's pick of one opportunity, already ticked. Finish merge applies it, makes
that opportunity the target and goes straight to the search for solutions (owner, 2026-11-13).

## Scope

Includes:

1. **The merge board replaces the merge review for a session with an interview board**
   (CHG-040a). A session without a board (made before CHG-040a) keeps today's review.
2. **Two tabs** (owner, 2026-11-13): "By interview" (View 1, open first) and "Merged board"
   (View 2). Under both tabs, always visible: "What the merge changed" and Finish merge.
3. **View 1 · By interview** (read-only):
   - At the top, the stages, unified across the interviews. A stage that only one interview has
     shows "new".
   - Then one lane per interview of the same segment (the round's user type): the ones already
     merged, plus the one being merged now ("merging now"). Each lane is separated by a thick
     line with the user's name.
   - In each lane, two rows: "Said" (yellow) and "Opps" (red), each post-it under its unified
     stage. An interview's ★ top shows its chip.
   - The opportunities the trio left out show too, in the lighter, dashed red (never grey).
     When the same one was left out in more than one interview, it shows "2×", "3×".
4. **View 2 · The merged board** (as it will be after Finish):
   - **Stages**, as unified.
   - **"They said"**: each fact once, with who said it ("— Ana, Carla"; "— all 3" when everyone
     did).
   - **Opps**: each opportunity once, with its kind chip, "N of M users", "top for K", and its
     frequency and severity.
   - **Left-out opportunities travel too** (owner, 2026-11-13), in the lighter, dashed red, with
     "left out by N of M": when many interviews leave the same one out, the trio should see it.
     They cannot be ticked.
   - **One opportunity is ticked, the one the segment keeps** (owner, 2026-11-13): only one;
     ticking another unticks it.
     - **The model's pick comes ticked**: a departure on purpose from "nothing is pre-ticked",
       decided by the owner. The PM ticks another if it does not fit.
     - The pick shows the "Model's pick" chip with "Why?" on its post-it, as on the earlier
       steps. Under the board, a box gives the explanation and "Could be wrong if".
5. **What the merge changed**: a folded list, which opens on a click. It shows one line per
   change the merge made to fit this interview with the others, with no checks:
   - a stage joined to another ("Ben's 'Grab food after work' joins 1. Shop for the week");
   - a new stage;
   - an opportunity, a fact or a left-out opportunity joined to one already there.

   Where two are joined, the one already on the board keeps its words. Undoing a change is left
   for later (owner: a more visual way, perhaps drag and drop).
6. **Why this one**: under the merged board, one line for why the ticked opportunity is the one
   (the target needs a reason, CHG-009). When the ticked one is the model's pick, the line comes
   filled with the model's why, and the PM can rewrite it. When the PM ticks another, it is empty
   until the PM writes it.
7. **Finish merge → find solutions** (owner, 2026-11-13: no C1 or C2 in between):
   - the interview's stages, facts and ticked opportunities go into the tree, as the merge fitted
     them;
   - the ticked opportunity becomes the product's target, with the reason (a prioritization
     decision: an earlier target is superseded and stays in the log, CHG-009);
   - Ideation (the search for solutions) opens for that target.

   Finish needs one ticked opportunity with a user's quote and a reason, as any target does.
8. **Docs:** AGENTS.md (the merge rule, the pre-ticked pick and the target set at the merge,
   below), the PRD (CAP-03 merge, Block C), the architecture overview, and the eval scenarios for the model's pick (run in the final
   batched eval).

Does not include:

- Undoing or changing a merge change by hand, or drag and drop (later, once the board is settled).
- C1 (the wall) and C2 (Prioritize) stay as they are for now (owner, 2026-11-13), reachable
  from Block C's bar; this flow does not pass through them. A target chosen at the merge shows in
  C2's decision log like any other.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A segment with two merged interviews with boards, and a third one closed | The PM opens its merge | Two tabs, "By interview" open; it shows the unified stages and three lanes (two merged, one "merging now") with their facts, opportunities and ★ tops; left-out ones in the lighter, dashed red, with "2×" when repeated |
| AC-02 | The merge proposes that the third interview's stage is the same as an existing one | View 1 and View 2 are shown | Its post-its sit under the existing stage; the change is listed in "What the merge changed" |
| AC-03 | The merge board | The PM opens the "Merged board" tab | Each fact once with who said it; each opportunity once with its kind, "N of M users", "top for K", frequency and severity; left-out ones with "left out by N of M" |
| AC-04 | The merge board | It opens | Exactly one opportunity is ticked: the model's pick, with its chip, "Why?" and, below, the explanation and "Could be wrong if" |
| AC-05 | The PM ticks another opportunity | — | It is the only one ticked; a left-out opportunity cannot be ticked |
| AC-06 | The changes list | The PM opens it | One line per change, with no checks |
| AC-07 | The model's pick is ticked and its why fills the reason | The PM clicks Finish merge | The tree has the interview's stages, facts and ticked opportunities as fitted; the ticked one is the product's target with that reason; Ideation opens for it |
| AC-07b | The PM ticks another opportunity and leaves the reason empty (failure case) | They click Finish merge | It is refused: "Say in one sentence why this opportunity" |
| AC-08 | The model's pick fails (failure case) | The merge board opens | Nothing is ticked and Retry shows next to "Model's pick"; the PM ticks one by hand, writes why, and Finish works |
| AC-09 | A session from before CHG-040a | Its merge opens | Today's card-by-card review, unchanged |

## Notes

- **OST check:**
  - Opportunities still come only from the interviews. A left-out one never becomes a node: it
    travels on the boards so the trio sees it.
  - The opportunity the segment keeps is a choice among siblings that the PM can change. The
    model's pick is ticked by default, by the owner's decision, and is said openly ("Model's
    pick", "Why?", "Could be wrong if").
- **Departures to write in AGENTS.md (owner, 2026-11-13):**
  - "Nothing reaches a product tree without the PM's decision in the merge review" becomes, for
    board sessions: what reaches the tree is what the trio ticked on the interview board, and the
    merge applies the Scribe's fits (same, under a stage, new, conflict pairs kept as pairs),
    listed and shown before Finish.
  - "Nothing is pre-ticked" has one exception: the model's pick of the opportunity the segment
    keeps, with its why as the target's reason, both changeable by the PM.
  - The target is set at the merge, then Ideation opens: the trio no longer passes through C1 and
    C2 after each merge (they stay available).
- **Model calls:**
  - **The Scribe (`proposeMerge`)**, as today, fits this session's cards to the tree (stages,
    facts, opportunities). Its proposals are applied instead of decided one by one.
  - **A new call, `pickOpportunity`**, receives the merged board's opportunities only (text,
    kind, users, top-for, frequency and severity per user) and the round's product goal. It
    returns one, with why and could-be-wrong-if (checked in code: an existing, tickable one; the
    number guard). It never receives the facts' quotes from other segments, the stakeholder's
    note or a left-out opportunity as a candidate.
- **Data:**
  - The lanes and the left-out opportunities are read from the segment's interview boards
    (CHG-040a documents). Left-out opportunities from several interviews are grouped by the same
    words, case and punctuation aside.
  - The ticked opportunity is saved as the product's target (`priorities`), as C2 does today.
- **CHG-041 (C2 Prioritize):** C1 and C2 stay for now; what CHG-041 changes is decided when its
  spec is written.
- **As built:**
  - `buildMergeBoard` reads only stored data. A card of the session being merged takes the node
    the Scribe says it is the same as; otherwise it is new (`card:<id>` until Finish). The stages
    are ordered by their average place in the interviews' journeys.
  - Frequency and severity on the merged board are the most common values among the users.
  - The model's pick runs once, after the Scribe, when the merge board first opens. Retry runs it
    again after a failure.
  - The reason is saved when the box loses focus, and once more on Finish.
  - Finish accepts every proposal as it is, merges, then sets the target. The route calls the
    prioritization engine with the reason.
- **Verified:** `npm run typecheck`, `npm test` and `npm run build`; new tests
  `tests/merge-board.test.ts` (by AC) and `tests/web/merge-board-ui.test.tsx`; checked in the app
  with the simulated provider. The eval scenarios for `pickOpportunity` wait for the final batched
  eval.
