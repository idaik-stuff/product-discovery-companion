# Spec: CHG-053 | C4: the assumptions table with the model's suggestions

Status: `implemented` | Owner OK: `2026-11-17`.

## Problem and goal

Testing (2026-11-17): on C4 the owner did not know what to do. The first tab is a table of three
solutions × five kinds of risk with every cell "⚠ none yet"; the model's help sits in three other
places (a "From the Explorer" box, and links to older per-solution pages for the Guide and the
pre-mortem). Torres: before building, the trio lists what must be true for each solution and tests
the riskiest assumptions with small, fast tests.

Outcome: C4 says which step the trio is on, and the table itself carries the model's suggestions,
one per cell, to add with one click. The trio adds what it is assuming, or writes its own.

## Scope

Includes:

1. **Steps, said plainly.** C4's three tabs read **1 · What must be true**, **2 · Which are risky**
   and **3 · Test them** (were Assumptions, Importance × Evidence, Experiments). Each step ends with
   "Next: …" to the following tab.
2. **Short column names.** Each solution's column shows its first words (about six, with "…"); the
   full text shows on hover and on the solution's page. Its colour stripe stays.
3. **Rows with a short question:** Desirability "Do they want it?", Usability "Can they use it?",
   Feasibility "Can we build it?", Viability "Does it pay?", Ethics "Is it safe and respectful?".
4. **One suggestion per cell.** When C4 opens, the Guide (CHG-011's `suggestAssumptions`, unchanged:
   one solution, its story map, the target and the goals) runs once per solution that has none yet.
   Each empty cell shows one of its suggestions for that kind of risk, dashed, with "+ add". The
   Explorer's riskiest assumption (CHG-042a) goes in its own cell, marked "riskiest", instead of the
   "From the Explorer" box. A cell with no suggestion shows "+ add" only.
5. **Nothing is the trio's until added.** "+ add" makes it an assumption of that solution and kind
   (shown green, as the trio's, as today once written); suggestions are never pre-added. Writing
   one's own in any cell works as today. An added suggestion is replaced in that cell by the next
   one for that kind, if any.
6. **"What could make it fail?"** under each column header (the pre-mortem, CHG-011): it asks the
   trio for one reason first (CHG-011's rule: the Devil's Advocate opens only after a team reason);
   that reason is added as the trio's assumption; then the model's reasons appear as suggestions in
   their cells, dashed, like the Guide's.
7. **Removed from C4:** the "From the Explorer" box and the line of links to the per-solution pages
   (those pages stay reachable from the solution page).

Does not include:

- Steps 2 and 3 (matrix, experiments, going forward) beyond their new tab names and "Next".
- Any change to the Guide's, the Explorer's or the Devil's Advocate's inputs or prompts.

## Departures, stated once

- None from OST. CHG-011's rules hold: suggestions stay suggestions until the trio adds them; the
  Guide sees one solution only, never a written assumption or another solution; the Devil's
  Advocate opens only after a team reason and never sees the team's or the Guide's assumptions.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | C4 with three solutions and no assumptions | It opens | Tabs read 1 · 2 · 3; each column has a short name; empty cells show one dashed suggestion with "+ add" where the Guide has one for that kind |
| AC-02 | An Explorer idea with a riskiest assumption | C4 opens | It shows in its solution's column and kind's row, marked "riskiest"; no "From the Explorer" box |
| AC-03 | A dashed suggestion | The PM clicks "+ add" | It becomes that solution's assumption of that kind (green); the cell shows the next suggestion, if any |
| AC-04 | A suggestion never added | — | It is not an assumption: not in step 2's matrix, not counted |
| AC-05 | "What could make it fail?" | The PM writes a reason | The reason is the trio's assumption; then the model's reasons show as suggestions in their cells |
| AC-06 | The Guide's call fails (failure case) | — | The cells show "+ add" only, with one Retry for that solution; writing by hand still works |
| AC-07 | Step 1 | The PM clicks "Next: which are risky →" | Step 2 opens |

## Notes

- Server: C4's board gains, per solution, the Guide's suggestions by kind and the Devil's Advocate's
  reasons (already kept in the assumptions engine), plus the Explorer's riskiest per solution; an
  "add suggestion" action reuses the existing add (origin `guide`, `devil` or `team`). The Guide is
  called at most once per solution, as today.
- Web: `C4.tsx` (tabs, table cells, header button), styles; UI tests follow.
- No prompt change, so no `eval:guide`.
- Mockup: [mockups/c4-table.html](mockups/c4-table.html).

### As built and verified (2026-11-17)

- **The Explorer's riskiest sits at the top of its column**, under the header, with its kind to
  choose and "Add", not in a cell: the Explorer does not say which kind of risk it is, and guessing
  its row would put it in the wrong place. It disappears once added.
- **The model's failure reasons come first in their cells**, before the Guide's suggestions: they
  answer the trio's own "What could make it fail?", so they show at once.
- A cell's own entry is "write your own"; the empty "⚠ none yet" chip is gone.
- A solution with no story map yet gets no Guide call (it needs steps); its cells offer
  "write your own" only.
- Checked: typecheck, `npm test` (705 passed), build; `tests/c4-suggestions.test.ts` (AC-01 to AC-06)
  and the step 1 screen test in `tests/web/block-c-ui.test.tsx` (AC-01, AC-03, AC-07). In the app
  (simulated provider): the steps, short names, riskiest per column, one suggestion per cell,
  "+ add", and "What could make it fail?" adding the trio's reason then the model's reasons.
