# Spec: CHG-032 | Neutral input to the model, and no "my assumption"

Status: `implemented` | Owner OK: `given 2026-11-12`.

Source: the owner, 2026-11-12, while discussing the Ecosystem ratings.

## Problem and goal

Every prompt that lists the interview's cards tells the model who said each one and whether it was
answered: "The PM proposed: X / Answer: Y", "Asked: X / Answer: Y", or "No answer yet: this is
still the PM's assumption." The owner wants the model to reason on what was said, not on who said
it or whether it was confirmed. Knowing the source changes how the model reasons.

The "my assumption" cards come from the **Add as my assumption** button (Block A, next to Add
answer). The owner never uses it: even when the PM assumes something, the stakeholder has to
confirm or change it, so the PM always records an answer ("Agreed" or a correction).

Goal:

- Every card reaches every model as **question and answer**, with no word on who said it or
  whether it is an assumption.
- The **Add as my assumption** button is removed, so every card has an answer.
- The tree, the session and the merge review keep showing what they show today (proposal,
  answered, who said it). Only what the model receives changes.

## Scope

Includes:

1. **Cards in prompts.** Wherever cards are listed for a model, each is written as:
   `[Step N: name] Question: <what was asked or proposed>` / `Answer: <the answer>`. No "The PM
   proposed", no "Asked", no "No answer yet", no "my assumption", no "stakeholder" or "user" on a
   card. Places:
   - the Guide's step prompt (`buildUserPrompt`, and the "What you may reason from" line that
     mentions answered cards and the PM's assumption);
   - the merge prompt (`buildMergePrompt`);
   - the thesis prompt (its rule on cards that are still the PM's assumption goes);
   - the intent document's facts (`intent-engine`, the "the PM's own assumption, not yet
     confirmed by people" note goes);
   - any other prompt that lists cards, found while building.
2. **Remove "Add as my assumption".** The button goes, with its API route and engine method. A
   proposal card always needs an answer.
3. **The "If no answer: I'm assuming…" options in Block A stay.** The PM says them and the
   stakeholder confirms or changes them, like any proposal. Their label stays as it is.
4. **Assumptions (CHG-011), strategy offers.** Today it offers Block A nodes marked "my
   assumption". From now on it offers the node of the step 4 card "No data on any of these yet:
   they are beliefs to check" ([CHG-031](../CHG-031-step4-one-no-data/spec.md)), as one
   viability assumption. CHG-031 is built first, so this card exists.
5. **What goes away with the mark.** The "N my assumptions" count in the Block A summary, the
   "my assumption" tag and style on cards, merge review and tree nodes, and "(my assumption)" in
   the Prioritization hints. With no such cards, they can never show.
6. **Eval.** `npm run eval:guide` with the new card format; the owner reads the Block A answers,
   the thesis and the merge for a change in reasoning.
7. **Docs.** AGENTS.md ("Everything in a tree is what the person answered, or (block A only) a PM
   proposal kept as 'my assumption'" becomes "Everything in a tree is what the person
   answered"), the architecture overview and the PRD.

Does not include:

- **The block line.** Each Guide prompt still says which block it is (A: a stakeholder, B: a
  user), because the model has to word its questions for the person in the room. Only the cards
  are neutral.
- **The node kinds in the merge.** The merge still receives each card's node kind (mission,
  rationale, opportunity…), which says what the card is about, not who said it.
- Old sessions: the product is in development and existing sessions will be deleted.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A Block A session with an answered proposal and an answered question | The next step's prompt is built | Both cards read "Question: … / Answer: …"; the prompt has no "The PM proposed", "Asked:", "my assumption" or "No answer" |
| AC-02 | A session being merged | The merge prompt is built | Its cards read "Question: … / Answer: …" with their node kind, and nothing on who said them |
| AC-03 | Step 3 cards | The thesis prompt is built | Cards read "Question: … / Answer: …"; there is no rule on the PM's assumption |
| AC-04 | Any Block A step | It is shown | There is no "Add as my assumption" button |
| AC-05 | A proposal is ticked and the answer box is empty (failure case) | The PM tries to add it | It cannot be added without an answer |
| AC-06 | A Block A step with "If no answer: I'm assuming…" options | It is shown | They are still there and are added with the stakeholder's answer |
| AC-07 | A product tree with the step 4 "no data" card | The PM opens Assumptions | That card is offered as a strategy assumption |
| AC-08 | The eval scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the answers |

## Notes

- **Why only the cards.** The owner's point is that the model should not weigh a fact by its
  source. The block line stays because it tells the model whom it is talking to, which changes
  the wording of a question, not how it weighs what was said.
- **Storage.** No migration. `CardMark` and `store.ts`'s rule (a proposal with an empty answer is
  an assumption) go; with no button, no such card is created. Columns stay.
- **OST check.** In line with OST: a belief reaches the tree only once a person has confirmed it,
  and beliefs with no data still reach assumption testing, now from step 4 (CHG-031), which names
  them as beliefs to check.
- **Risk.** The model no longer knows that a confirmed proposal came from the PM. A stakeholder's
  "Agreed" to a proposal is treated like any other answer, which is what the owner wants.
- **Open for the owner:** none known.

## How it was checked

- **Tests:** the button's own tests are removed; `tests/guide-step.test.ts` checks that prompts
  show "Question: … / Answer: …" with no "The PM proposed", "Asked:", "assumption" or "No
  answer" (AC-01), that a card needs an answer and an edit cannot empty it (AC-05) and that the
  assumptions endpoint is gone (AC-04); `tests/web/block-a-ui.test.tsx` checks there is no button
  and the counter counts answers. `tests/assumptions.test.ts` and `tests/web/assumptions-ui.test.tsx`
  check the step 4 "no data" node is offered (AC-07). 536 tests pass.
- **Found while building:** the "no data" card would have counted as evidence on the assumption
  map; `evidenceRows` now leaves it out (it says there is nothing behind a belief).
- **Eval (sonnet):** all 67 scenarios pass. The two scenarios that used a "my assumption" card now
  use the stakeholder's "Agreed". The thesis still leaves out a rejected part.
- **In the app (simulated):** step 0 shows only "Add answer"; an "If no answer" fallback is added
  with "Agreed"; the counter reads "1 answered".
