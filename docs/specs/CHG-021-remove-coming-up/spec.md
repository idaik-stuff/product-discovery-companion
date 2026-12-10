# Spec: CHG-021 | Remove "Coming up": a step's suggestions are made when it opens

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's MVP test (2026-11-10). Removes the "Coming up" part of
[CHG-003](../CHG-003-card-editing/spec.md) (AC-07 to AC-10 there).

## Problem and goal

"Coming up" shows, at the top of the session, the first suggestion of the next two steps. To
fill it, the engine asks the model for those steps' suggestions in the background, and asks
again after every answer, assumption, answer edit or "Change my pick". The owner does not use
the preview, so most of those calls are wasted.

It can also be wrong. Prepared suggestions become the step's fixed suggestions when the PM
reaches it. After a card is added, the next steps are only redone once its spelling check
ends. If the PM clicks Next before that, the step opens with suggestions made without the last
card, and they stay fixed.

Goal: no suggestions are made ahead. A step's suggestions are made once, when the PM opens it,
from everything in the session at that moment. The PM waits a few seconds on each new step, as
on the first one today.

## Scope

Includes:

1. **Screen.** The "Coming up" band is removed from the session page.
2. **Engine.** No background preparation of upcoming steps: a step's suggestions are generated
   only when it is the current step (`ensureSuggestions`, as today for a step with none). Adding
   an answer or an assumption, editing a card and "Change my pick" call the model only for what
   they already do apart from Coming up (spelling, story).
3. **Recalculation (CHG-003) stays.** A changed earlier answer still flags later cards and
   deletes later steps' unused suggestions. They are made again when the PM opens that step;
   for the current step, as today, with the "suggestions recalculated" notice.
4. **Docs.** Architecture overview, PRD (CAP-05), MVP table; CHG-003 notes that its Coming up
   part was removed by CHG-021.

Does not include:

- Changing the prompts, what a provider receives, or how many suggestions a step has.
- Suggestions already stored. Prepared suggestions of steps not yet reached may stay in the
  database; see Notes.
- Spelling, story line, summary and their background calls.
- The `reached` column and the rule that a reached step's suggestions are fixed (R2).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A session at any step | The page is shown | There is no "Coming up" band |
| AC-02 | A new session | It is created | The model is called for the first step only; no call is made for later steps |
| AC-03 | The PM is at step 3 | They add an answer, add an assumption, edit an answer or use "Change my pick" | No suggestion call is made for step 4 or step 5 |
| AC-04 | The PM added a card at step 3, its spelling check still pending | They click Next | Step 4's suggestions are generated after the click, from all cards including the new one |
| AC-05 | The PM is at step 5 and changes an answer of step 2 | The edit is saved | Later cards are flagged; unused suggestions of later steps are deleted; the current step shows "suggestions recalculated" and gets new ones; later steps get theirs when opened |
| AC-06 | The PM goes back with Previous to a reached step | The step opens | Its suggestions are the ones it had (fixed), with no new call |
| AC-07 | Failure: the provider fails when a step opens | — | The step shows the error with Retry, as today; the session keeps working |
| AC-08 | A session from before this change has prepared suggestions for a step not yet reached | The PM reaches that step | It uses suggestions made at that moment, not the old prepared ones |

## Notes

- Engine: remove `prepareUpcoming`, `upcomingSteps`, `COMING_UP_STEPS` and their calls; the
  `"prepare"` provider-call purpose goes from `ProviderCallLog`. `generate` keeps the
  version check, so a call overtaken by an edit is still discarded.
- Types: `ComingUp` and `SessionView.comingUp` are removed; `web/api.ts` follows.
- Web: `ComingUpList` and the `.coming-up` styles go. The page still refreshes on its own while
  spelling, the story or the summary are pending.
- AC-08: in `enterStep`, a step reached for the first time drops any suggestions it has before
  being marked reached, so `ensureSuggestions` makes them fresh. No migration: old prepared rows
  are dropped this way when their step is reached. Decision: in code rather than a migration, so
  nothing in a stored session changes until the PM moves.
- Cost: one suggestion call per step opened, instead of up to two per change to the session.
- Tests: `editing.test.ts` "suggestions only when a step opens" (AC-01 to AC-03, AC-06 to
  AC-08, a superseded slow generation), `spelling.test.ts` (AC-04, and the next step built from
  the corrected text), `web/editing-ui` (AC-01 on screen), `editing.test.ts` AC-05/AC-06 of
  CHG-003 (AC-05 here). The Coming up tests in `engine`, `guide-step` and `spelling` were removed.
- Verification: `npm run typecheck`, `npm test`, `npm run build`. No prompt change, so no
  `eval:guide`.
- Branch `chg-021-remove-coming-up`, from `main` after CHG-020 is merged (both touch
  `session-engine.ts` and `shared/types.ts`).
