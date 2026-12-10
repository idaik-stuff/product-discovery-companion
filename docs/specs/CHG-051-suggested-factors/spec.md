# Spec: CHG-051 | Target tab: the model suggests the four factors

Status: `implemented` | Owner OK: `2026-11-17`.

## Problem and goal

Testing (2026-11-17): on the merge board's Target tab (CHG-041), the four High / Medium / Low
selects (Size, Customer, Market, Company) start empty, so the trio starts every row from nothing.
The owner chose to have the model suggest them.

Outcome: when the Target tab opens, each opportunity of the ticked moment has its four selects
filled by the model, each marked "suggested" with a one-line why. The trio changes any of them;
a changed one is the trio's.

## Scope

Includes:

1. **Same call as the pick.** `pickOpportunity` (CHG-040b, CHG-041), which already receives the
   moment's opportunities, also returns, for every one of them, a level and a one-line why for each
   factor. No new model call and no extra wait. When the PM ticks another moment, the model picks
   again inside it (as today) and its levels come with it.
2. **What the model receives for the levels:** the same data shown under each select, built in code
   from the tree (CHG-041): users, top for and frequency (Size); severity per user and what a user
   said (Customer); what they use today (Market); the product goal, guardrails and why us (Company).
   Nothing else: no other moment, no stakeholder's note.
3. **No data, no level.** Where the column shows "?", the select stays empty, whatever the model
   says (checked in code). Nothing is invented.
4. **On screen:** the select shows the level with a "suggested" tag and the why under the data. The
   PM's change removes the tag (as C3's impact and effort, CHG-030). "Why?" of the pick is unchanged.
5. **Kept as today:** no score, nothing combined; Finish saves the four levels as the opportunity's
   ratings in prioritization (CHG-009). A suggested level the PM left as it is is saved too, marked
   suggested in the merge choices.

Does not include:

- Changing the pick or the moment round.
- Suggested levels in the C2 Prioritize page (CHG-009's matrix stays hints only).

## Departures, stated once

- CHG-041 said "The selects start empty: the trio sets them". Here the model fills them, openly
  marked as suggestions (owner's decision, 2026-11-17, and the standing "show the model's view
  openly" rule). CHG-009's "hints only from tree data" already gave way to the model's pick in
  CHG-041; the levels follow the same line. Torres: the trio still weighs and decides; the
  suggestion is a starting point they can change.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A moment with three opportunities | The Target tab opens | Each row's four selects show a level marked "suggested" with a why, where its column has data |
| AC-02 | A column showing "?" (e.g. Market with no alternatives) | The model returns a level for it | The select stays empty (code check) |
| AC-03 | A suggested level | The PM changes it | It shows the PM's level with no "suggested" tag; it is not overwritten when the model picks again |
| AC-04 | The PM ticks another moment | The model picks inside it | That moment's rows get their suggested levels; the earlier moment keeps the PM's changes |
| AC-05 | The model's call fails or returns a broken level (failure case) | — | The pick's Retry shows as today; the selects stay empty; nothing blocks Finish |
| AC-06 | Finish | — | The four levels (suggested or changed) are the opportunity's ratings in prioritization |

## Notes

- Provider: `OpportunityPick` gets `levels: { opp, size, customer, market, company }[]`, each a
  `{ level, why }` or null; `checkPick` checks the levels (High/Medium/Low, a why with no number
  never said) and drops any for a "?" column. A prompt change, so `npm run eval:guide` is run and
  the owner sees the result.
- Stored in `merge_choices` next to the pick, per moment, with `by: "model"` until the PM sets it
  (the existing `SetBy`).
- Mockup: [mockups/target-suggested.html](mockups/target-suggested.html).

### As built and verified (2026-11-17)

- `PickInput` carries each opportunity's `factors` (Customer: severity per user and what one said;
  Market: what they use today) and `company` once; `PICK_SCHEMA` asks for `levels` with `"none"`
  for a factor whose data is "(none)". `checkPick` keeps a level only where its column has data,
  refuses a level that is not High/Medium/Low, a missing why, an unknown or repeated opportunity,
  and a number never said in a why (the number guard).
- Stored as `merge_choices.picks.levels` by opportunity key. The trio's level is kept in
  `choice.ratings`, where `null` means the trio emptied it, so a suggestion never comes back over
  the trio's choice. The view's `ratings` are the levels in force; `suggested` lists the model's
  ones the trio has not changed, for the tag and the why. Finish saves the levels in force.
- The legend under the Target tab says the model suggests a level for each, and that any can change.
- A pick saved before CHG-051 (a merge reviewed earlier) gets its levels when the merge opens: the
  same call runs once for that moment and the saved pick is kept. Each opportunity is asked once; one
  the model leaves out is kept with no level.
- Checked: `npm run typecheck`, `npm test`, `npm run build`; tests in `tests/merge-board.test.ts`
  (AC-01 to AC-06) and `tests/web/merge-board-ui.test.tsx`. `npm run eval:guide -- sonnet "merge pick"`:
  three scenarios pass, including a new CHG-051 one where every opportunity gets four levels with a
  why and Market stays empty where it has no data. In the app (simulated provider): the selects
  come with "suggested" and the why; changing one removes its tag.
