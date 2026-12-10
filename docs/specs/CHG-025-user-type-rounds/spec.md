# Spec: CHG-025 | One user type per round, and rounds for the other types

Status: `implemented` | Owner OK: `given 2026-11-11`.

Source: ideation with the owner (2026-11-11), after the MVP test of step 5 (CHG-024).

## Problem and goal

Step 6 (User types) offers four or five candidate groups and a question on who matters most.
Today nothing stops the PM from adding several groups, while step 7 (Suspected pains) is built
on "the journey of the chosen group", so it needs one. The groups the PM does not add are lost:
nothing keeps them for later, and doing discovery with another group means starting a new
session from step 0 and saying steps 0 to 5 again.

In OST, discovery is continuous: the team focuses on one group, finishes a round, and comes back
for the next one, under the same product goal. Steps 0 to 5 (context, mission, business goal,
rationale, evidence, product goal) belong to the product, not to a group.

Goal:

- At step 6 the PM picks the one group that matters most now; the other groups are kept as
  "for a later round".
- A **round** is steps 6 to 8 plus block B for one group. A new round reuses steps 0 to 5 as
  they are and opens at step 6.
- At the end of block B the PM chooses what comes next: another user of the same type, another
  user type, or the merge review (the PM's button, now or later).
- Everything a round produces can be traced to its group, so a later tree redesign (one branch
  per user type, close to a post-it board) can draw it without converting old data.

## Scope

Includes:

1. **Step 6: one group only** (same pattern as CHG-019 and CHG-024).
   - Tip: "Pick the group that matters most now; the others stay for a later round."
   - Contract (unchanged in content, now checked in code): four or five candidate groups (each
     with what makes its need different), then one question on who matters most, last. Any
     other shape is an invalid draft (retried as today).
   - Once one group has a card (agreed, answered, or my assumption), the other groups show
     "later round", leave the shortlist and cannot be ticked; the server refuses the tick too.
     The question stays open. Change (CHG-019) unlocks them.
   - An own statement written by the PM at step 6 is the chosen group: it locks the candidate
     groups the same way. (This is how the PM adds a group that was not suggested.)
2. **Groups for a later round.** The candidate groups not chosen in a round are the product's
   pending groups. They are read from stored data (step 6 suggestions and cards of the
   product's rounds), nothing new is generated: a group is pending until a round has chosen it
   (same text). The list is not shown in the tree yet (see Does not include).
3. **A new round** ("Another user type").
   - It creates a new session for the same product, with person and trigger like any session,
     and it opens at step 6.
   - Steps 0 to 5 are copied from the round it starts from: their cards are copied into the new
     session, marked "shared from <session>", and shown read-only with steps 0 to 5 marked
     done. The product goal (step 5) is therefore the same in every round.
   - Step 6 shows its new suggestions as today, plus the pending groups above them under
     "Not explored yet", each tickable as a candidate (with its stored reason). Groups already
     chosen in earlier rounds are listed apart as "Explored", with their interview count, and
     cannot be ticked.
   - Copied cards are never merged again: the merge review leaves them out.
4. **End of block B: what next?** After step 12 (Next or Skip), the session shows one panel:
   - **Another user of this type**: a new session that opens in block B (as entry B today),
     linked to the same round, so it carries the same group.
   - **Another user type**: a new round (item 3).
   - **Merge review**: today's Close session and merge, unchanged. The PM can press it after
     each interview or once at the end of everything; nothing starts it automatically, and the
     two other options do not need it first.
   - The panel shows, as information only, how many user interviews each explored group has.
     No "enough" or "not enough", no recommendation of which group goes next.
5. **Every session knows its group.** A session points to its round (the session where steps
   6 to 8 of its group were done); a round points to itself. The group is that round's step 6
   card. Coverage (CHG-008b) counts a block B session for the user type node that card became
   after merge; until then it is counted under the group's text. The merge review shows the
   session's group in its header. Sessions created from the product page as today (entry A or
   B, optional user type field) keep working.

Does not include:

- Showing the pending groups and the rounds as branches in the product tree. That comes with
  the tree redesign (a tree close to a post-it board); this change only stores what it needs.
- Changing the product goal. A new round never edits steps 0 to 5. A future goal change means
  reviewing the whole tree, and the tool would ask for that review, never do it by itself.
- Ordering, scoring or comparing groups, or recommending which one is next.
- Tagging tree nodes with a user type: a node's groups are derived from its evidence's
  sessions when the redesign needs them.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 6 is generated | The draft is checked | It has four or five groups, then one question, last; any other shape is rejected and the PM can retry |
| AC-02 | Step 6 options | One group is added (answered, agreed or my assumption) | The other groups show "later round" and cannot be ticked; a tick sent to the server is refused; the question can still be ticked |
| AC-03 | The PM writes an own statement at step 6 | It is added | The candidate groups lock the same way |
| AC-04 | A group was chosen | The PM clicks Change on it | Its card leaves the session and the other groups can be ticked again |
| AC-05 | A session reached the end of step 12 | The PM looks at it | It shows Another user of this type, Another user type, and Merge review, plus the interview count per explored group |
| AC-06 | The end-of-block-B panel | The PM picks Another user of this type | A new session opens in block B, linked to the same round, and shows the group's name |
| AC-07 | The end-of-block-B panel | The PM picks Another user type | A new session opens at step 6; steps 0 to 5 show the copied cards, read-only, marked "shared"; the product goal is the same |
| AC-08 | A new round at step 6 | The PM looks at it | Groups not chosen in earlier rounds are under "Not explored yet" and can be ticked; chosen ones are under "Explored" with their counts and cannot |
| AC-09 | A round with copied steps 0 to 5 | Its merge review runs | Copied cards are not proposed to the Scribe and add no evidence |
| AC-10 | A copied card of steps 0 to 5 | The PM tries to edit, Change or delete it | It is refused; the UI offers no control for it |
| AC-11 | Two block B sessions of the same round, not merged yet | Coverage is shown | Both count for that group, by its text; after the round's step 6 card is merged into a user type node, they count for that node |
| AC-12 | A session of a round has cards | The PM never presses Merge review | Nothing is merged; the next interview or round can still be started |
| AC-13 | Sessions created before this change, or from the product page as today | They are opened | They look and behave as before; their step 6 has no lock if its options are in another shape |
| AC-14 | Any step 7 or step 8 in a round | Its input is built | It holds this session's cards only (the copied steps 0 to 5 and its own steps 6 onwards), never another round's |

## Notes

- **Copy, not reference.** Copying steps 0 to 5 into the new session keeps the rule "a provider
  receives only the current session": steps 7 and 8 read the copied cards as part of their own
  session, and block B isolation is unchanged (block B never receives block A proposals).
  Copied cards keep a link to the card they came from (`cards.copied_from`, new migration) and
  carry no edits, spelling jobs or story-line calls.
- **Round link.** New column `sessions.round_session_id` (nullable; null for sessions from
  before this change and for sessions created from the product page without a round).
- **Pending groups** are derived in code from stored step 6 suggestions and cards; matching by
  normalized text. No new table.
- Step 6 shape is read by a new `userTypesShape(options)` in `shared/steps.ts`, and the lock goes
  through `settledOptions` like steps 2 and 5. The prompt and the simulated provider follow the
  checked shape; run `npm run eval:guide` and show the owner the step 6 output.
- Decided (owner OK 2026-11-11): the "Another user type" round copies the person and trigger of the round
  it comes from as defaults, editable before it starts.
- Tests: engine (shape, lock, pending groups, copy, round link, merge leaves copies out,
  coverage by round), UI (step 6 lock, Not explored yet / Explored, end-of-block-B panel).
- Verification: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`. Update the
  architecture overview and PRD CAP-02 / CAP-07 when implemented.

### Implementation notes (2026-11-11)

- **Migration 22:** `sessions.round_session_id`, `cards.copied_from` (the original card, also when
  a copy is copied again), `suggestions.earlier` (a step 6 option carried from an earlier round).
- **Rounds** live in `server/engine/rounds.ts`. A stakeholder session with no stored link (entry A,
  created as before) is its own round, so the end-of-Block-B panel also works for it; the link is
  derived, not written. "Another user type" stores the new session's link to itself.
- **Earlier groups** are appended to step 6 right after this round's options are generated, for
  any session that has a round, and shown first under "Not explored yet". A group the model
  offers again in this round is not carried twice. All groups (earlier and new) are one lock.
  The model never sees other rounds, so it may offer an explored group again: that option reads
  "explored" and the server refuses its tick.
- **Coverage:** a session with no user type set counts for the node its round's step 6 card became
  in the merge; until then it is listed by the group's text, marked "not merged yet". An older
  session that went through steps 6 and 12 in one session and was merged now counts for its type
  instead of "no type set".
- The merge review header shows "user type: …" for the session's round.
- Tests: `user-type-rounds.test.ts` (AC-01 to AC-14 at engine level) and
  `web/user-type-rounds-ui.test.tsx` (AC-02, AC-05 to AC-08, AC-10, a merged session's panel).
- Checked: typecheck, all tests, build; in the app (simulated provider, throwaway data folder): step 6 lock, What next, a new round with shared cards and the explored group locked; `npm run eval:guide -- sonnet "ser types"`: the three step
  6 scenarios pass with four or five groups and the question last.
