# Spec: CHG-019 | Business goal: one goal only

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's MVP test of step 2 (2026-11-10).

## Problem and goal

Step 2 (Business goal) offers two or three alternative goals, a guardrail and a question on
money or timing. The session needs one business goal: the one that matters most. Today nothing
stops the PM from adding two or three goals, and the tip did not say to pick one (it now reads
"Pick one business goal only; then ask about money and timing.").

The app cannot hold the PM to one goal yet, because a goal and the guardrail are both
"proposals" and their order is free, so code cannot tell them apart.

The guardrail is also shown as one more proposal in the same list as the goals, and in the tree
it sits under Business goal like a goal. A guardrail is not a goal: it is a limit that applies
to whichever goal is chosen. Mixing them confuses (owner, 2026-11-10).

Goal: step 2 options come in a fixed order, so code knows which ones are goals and which one is
the guardrail. Once one goal has a card, the other goals are "covered" and cannot be ticked, the
same way as a question's fallbacks in steps 0 and 1. The guardrail sits in its own section,
apart from the goals, worded and tagged as a guardrail everywhere it appears; it stays open
after a goal is chosen.

## Scope

Includes:

1. **Tip** (`steps.ts`, step 2): "Pick one business goal only; then ask about money and timing."
2. **Step 2 contract** (`steps.ts` purpose and `GUIDE_STEP_SYSTEM_PROMPT`), options in this
   order: two or three alternative goals, each with its reason; then one guardrail (something
   this must never do or put at risk), with its reason; then one question on money or timing.
   Four or five options.
3. **Shape check in code** (`checkGuideStep`, step 2): two or three proposals, one proposal, one
   question, in that order. Any other shape is rejected as an invalid draft (retried as today).
   Because the last two are positions, the check is "proposals, then exactly one question at
   the end, with three or four proposals before it".
4. **One goal only.** The goals are a group with no question. Once one of them has a card
   (agreed, answered, or added as my assumption), the others show "covered", leave the
   shortlist and cannot be ticked; the server refuses the tick too. The lock comes from the
   suggestions' states (`settledOptions`), as in CHG-016/CHG-017; nothing new is stored.
5. **Limits apart from the goals.** The money or timing question and the guardrail are not
   goals either: they are conditions any chosen goal must respect (owner, 2026-11-10).
   - Step 2 screen, top to bottom: the goals under the heading "Business goal: pick one"; then,
     in its own section apart (like step 0's open question), "Limits (not goals)" with the
     money or timing question tagged "limit" and the guardrail tagged "guardrail" with its
     reason. The question stays a question and the guardrail a proposal, as today.
   - The guardrail text always starts with "Guardrail:" (prompt rule, checked in code), so it
     reads as a limit wherever its card goes.
   - In the session tree and the merge review, a step 2 card made from the suggested question
     carries a "limit" tag, and a step 2 card that starts with "Guardrail:" carries a
     "guardrail" tag, so neither reads as a goal. Later steps already pick guardrails out of the
     tree by their wording (ideation, intent document); the fixed prefix makes that reliable.
6. **Change my pick** (owner, 2026-11-10: the lock must come with a way back). On the current
   step, an option that already has a card shows **Change**. Clicking it removes that card and
   returns the option to unticked; the options it covered unlock. It works in every step with
   options, not only step 2.
   - Only for a card made from a suggested option of the current step, while the session is
     open. Cards of earlier steps, own questions or statements, and cards another card was
     built from (step 12 sources) cannot be removed this way.
   - Afterwards, as after an edit that changes an answer (CHG-003): later cards are flagged
     "check: earlier answer changed", later steps' unused suggestions are redone, Coming up and
     the story so far follow, and the Block A summary is marked stale.
   - Cards remember which option they came from (`cards.suggestion_idx`, migration 19); a card
     from before this change is matched to its option by text.
7. Simulated provider and eval scenarios for step 2 use the new order; run `npm run eval:guide`
   and show the owner the step 2 output.

Does not include:

- An own statement written by the PM: code cannot tell whether it is a goal, so it does not
  lock the goals.
- Steps from before this change whose options are in another order: no lock, and they look as
  today.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 2 is generated | The draft is checked | It has two or three goals, then one guardrail, then one question on money or timing |
| AC-02 | A step 2 draft with one goal, four goals, no guardrail, a question that is not last, or two questions | It is checked | It is rejected as invalid, and the PM can retry |
| AC-03 | Step 2 is shown | The PM looks at it | The goals are under "Business goal: pick one"; below, apart, "Limits (not goals)" holds the money or timing question tagged "limit" and the guardrail tagged "guardrail" |
| AC-04 | One goal is added (answered or as my assumption) | The PM looks at the other goals | They show "covered" and cannot be ticked; a tick sent to the server is refused |
| AC-05 | One goal is added | The PM ticks the guardrail or the question | They can still be ticked and added |
| AC-06 | A goal and another goal are both ticked | The first is added | The second leaves the shortlist |
| AC-07 | A session whose step 2 was generated before this change | Step 2 is shown | It looks and behaves as before, with no lock |
| AC-08 | Any step 2 draft | It is checked | Money stance and timing stay a question, never a proposal (as today) |
| AC-09 | A step 2 draft whose guardrail does not start with "Guardrail:" | It is checked | It is rejected as invalid |
| AC-10 | The guardrail and the money or timing question are added | The PM looks at the tree | Their cards carry a "guardrail" and a "limit" tag, apart from the goal card |
| AC-11 | A goal was added and the others are covered | The PM clicks Change on it | Its card leaves the tree, the goal is unticked, and the other goals can be ticked again |
| AC-12 | An option of an earlier step, or a closed session | The PM looks for Change | There is none; the server refuses a request to remove it |
| AC-13 | A pick is changed in a step the PM came back to | It is removed | Later cards are flagged "check: earlier answer changed", as after an edit |

## Notes

- Not included: a separate node kind "guardrail" in the product tree. It stays a goal node
  recognised by its wording, as today (`guardrailsOf`); a new kind would touch merge, OST and
  prioritization.
- `goalShape(options)` in `steps.ts` reads the order; `settledOptions` handles step 2 by
  treating the goals as one group with no head question.
- The prompt keeps the rule "Money stance and timing are always questions".
- Tests: `business-goal.test.ts` (AC-01, AC-02, AC-04 to AC-08 at engine level),
  `web/business-goal-ui.test.tsx` (AC-03, AC-04, AC-10).
- Verification: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`.
- Branch `chg-019-one-business-goal` already holds the new tip.
