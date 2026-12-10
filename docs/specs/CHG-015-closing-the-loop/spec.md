# Spec: CHG-015 | Closing the loop

Status: `implemented` | Owner OK: `given 2026-11-10` (015a and 015b merged).

Source: the owner's design document:
- "Assumption testing": the learning card ends in "a required decision (continue, adjust, drop).
  After the PM confirms, the assumption moves on the 2×2 and the three solutions update side by
  side". It also holds the "Closing the loop" table: a surviving solution goes to the intent
  document; "All three fail → Back to Solution Ideation, same opportunity"; "Results question the
  opportunity → Back to Opportunity Prioritization"; "Tests reveal new pains → Into the product
  tree, like an interview".
- "End-to-end flow": "if test results question the opportunity itself, the trio goes back to
  Opportunity Prioritization; pains discovered during tests go into the product tree like an
  interview".
- "Opportunity prioritization": "Reversible: … the tool warns … It never changes a decision by
  itself."

It builds on [CHG-013b](../CHG-013b-assumption-testing/spec.md) and
[CHG-014](../CHG-014-intent-document/spec.md). CHG-013b left out the learning card's decision;
this change adds it, because every loop starts from it.

## Problem and goal

Discovery is a loop, but today the tool only goes forward. A test result ends in a verdict and
nothing else: the team does not say what it will do about it, the map only hints, and a failed
solution stays in Compare as if it were still an option. When every solution fails, the page
offers only "None of them". When a test shows the opportunity itself is wrong, or users say
something new during a test, the tool has nowhere to put it.

Goal: each learning card ends with the team's decision. The page then shows the way back the
design document names. The tool never moves backwards by itself: it shows the step, and the PM
takes it.

## Scope

Split in two pull requests, as with CHG-013 (see Notes): **015a** (items 1 to 4) and **015b**
(item 5).

Includes:

1. **The learning card's decision** (required for new learning cards):
   - **Continue:** the assumption holds well enough; the solution stays as it is.
   - **Adjust:** the solution changes. The card links to the solution's page (story map, how it
     solves), and the assumption stays open for a new test.
   - **Drop:** this solution is dropped. In Compare its column is greyed and marked **Dropped**,
     and it cannot be chosen to go forward. **Restore** undoes it.

   The page preselects a decision from the verdict (Supported → Continue, Refuted → Drop,
   Inconclusive → Adjust); the PM chooses. Learning cards saved before this change show "no
   decision yet" and can get one.
2. **The map moves after the PM confirms.** A Supported verdict with Continue offers **Move to
   Some evidence** on the learning card; a Refuted one with Continue or Adjust offers **Keep on
   the map as tested and refuted**. One click, the PM's. The map shows the move and the verdict
   badge. Nothing moves without the click.
3. **All solutions fail → back to ideation.** When every chosen solution of the current target is
   dropped, the testing page shows "None of the solutions survived its tests" with **Back to
   ideation, same opportunity**. The ideation page shows the dropped ones marked, so the trio can
   choose other ideas or add new ones. No decision is written by the tool.
4. **The result questions the opportunity → back to prioritization.** A learning card has a box:
   **This result questions the opportunity itself**, with a short reason. When it is ticked:
   - the testing page shows **Back to prioritization** with the reason;
   - the prioritization page and the product tree show the existing "review the decision?"
     notice (CHG-009), naming the test and its reason;
   - the target decision is never changed by the tool.
5. **New pains from tests → into the tree like an interview** (015b).
   - On a learning card, **Add what people said to the tree** records one or more statements, each
     with the exact words and who said them (a participant of the test).
   - They become a **test session**: a closed Block B session named after the test ("Prototype
     test: 20 drivers on Saturday"), with one card per statement at the opportunities step.
   - It goes through the normal **merge review** (the Scribe proposes same, new or child; the PM
     decides), so nothing reaches the tree without the PM's decision.
   - In the tree its evidence shows as **from a test**, apart from interview evidence.
6. **Storage.**
   - **015a, migration 16:** `tests.decision` (`continue`, `adjust`, `drop`, nullable),
     `tests.questions_opportunity` (0/1) and `tests.questions_reason`; `solutions.dropped_at`
     (nullable).
   - **015b, migration 17:** `sessions.source` (`interview`, `test`; default `interview`) and
     `sessions.test_id` (nullable).

   Each migration runs in one transaction.
7. **Docs:** architecture overview, PRD (CAP-12 and CAP-07 extended, CAP-08 for the notice),
   `AGENTS.md` (the loops never move a decision by themselves; test sessions go through the
   merge review).

Does not include:

- any model call: the decisions, the moves and the loops are all in code (015b reuses the
  Scribe's existing merge proposals);
- changing a decision by itself (target, chosen ideas, the solution going forward);
- a new Guide prompt (so no eval run is needed in 015a; 015b reuses the Scribe's eval).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A Running test | The PM saves the learning card without a decision (failure case) | It is not saved and "Choose what you will do" is named |
| AC-02 | A Refuted result | The learning form opens | Drop is preselected; the PM can choose Continue or Adjust instead |
| AC-03 | A learning card with Drop | Compare is shown | The solution's column is greyed and marked Dropped; it cannot be chosen to go forward; Restore makes it choosable again |
| AC-04 | A Supported verdict with Continue | The PM clicks Move to Some evidence | The assumption moves to Some evidence on the map; without the click it stays where it was |
| AC-05 | A learning card with Adjust | The card is shown | It links to the solution's page; the assumption's state is open for a new test |
| AC-06 | Every chosen solution is dropped | The testing page opens | "None of the solutions survived its tests" with Back to ideation; no decision is written |
| AC-07 | A learning card that questions the opportunity, with a reason | Prioritization and the tree are shown | The "review the decision?" notice names the test and its reason; the target is unchanged |
| AC-08 | Learning cards saved before migration 16 | The testing page opens | They show "no decision yet" and a decision can be added |
| AC-09 | Two statements with their exact words, from a test (015b) | The PM adds them to the tree | A closed test session with two cards opens the merge review; nothing is in the tree before the PM decides |
| AC-10 | A merged test session (015b) | The tree is shown | Its evidence is marked "from a test"; user counters do not count it as an interview |
| AC-11 | Migration 16 or 17 fails partway (failure case) | The app starts | The database is unchanged |

## Notes

- **Why the decision is required.** The design doc says "a required decision". Without it, a
  refuted test changes nothing and the loop never closes. The preselection follows the verdict
  but the choice stays the PM's.
- **Why the map moves only on a click.** "After the PM confirms, the assumption moves": the tool
  proposes the move; the PM makes it, as everywhere else.
- **Why two pull requests.** Items 1 to 4 change only the testing, map, ideation and
  prioritization pages. Item 5 creates sessions and touches the merge review, the tree's
  counters and the Scribe's input, which is riskier and easier to review on its own.
- **Open questions for the owner:**
  1. **Do test sessions count as users?** The design doc says "like an interview". This draft
     shows their evidence in the tree, but keeps them out of the "N of M users" counters, because
     a test participant was not interviewed with the Block B questions. Alternative: count them
     like any user session.
  2. **What "All three fail" means.** This draft uses "every chosen solution is dropped". A looser
     reading would be "every chosen solution has a refuted test-first assumption", but then a
     solution the team chose to Adjust would count as failed.
  3. **Restore after Drop.** This draft allows it, because a guide never locks the PM out. The
     alternative is that Drop is final.
- **Owner's check after merge:**
  - 015a: refute and drop one solution, continue with the other, move its assumption on the map,
    then tick "questions the opportunity" on a test and see the notice in prioritization.
  - 015b: add a statement from a test and merge it.
- **Tests:** engine, storage and UI per AC, named with their AC ids. In 015b, the Scribe's input
  for a test session is checked with the existing merge isolation test.
- **Checks before each PR:** `npm run typecheck`, `npm test`, `npm run build`, tested with
  `DC_PORT=4318` and a scratch `DC_DATA_DIR`.

### Implementation notes, 015a (2026-11-10)

- **Open questions resolved by the owner's OK (2026-11-10):** "all fail" means every chosen
  solution is dropped; Restore undoes Drop; test sessions (015b) stay out of the user counters.
- **Drop on a shared assumption** drops every chosen solution it belongs to, as its verdict counts
  for each (CHG-013b, AC-09); each can be restored on its own.
- **Moving to Some evidence leaves the test-first quadrant**, which unticks test first (the map's
  rule). The testing page therefore lists assumptions that are test first **or already tested**,
  so a moved one stays in Compare with its verdict.
- **A refuted assumption the team keeps** (Continue or Adjust) needs no move: it shows "It stays on
  the map, marked tested and refuted", and the map's verdict badge already says so. No button.
- **The decision log** (prioritization) still lists target decisions only; "questions the
  opportunity" reaches it through the existing review notice, never as a new decision.
- **Cards saved before migration 16** show "no decision yet" in the decision dropdown.
- **Tests:** `tests/loops.test.ts` (engine and migration 16) and `tests/web/loops-ui.test.tsx`;
  earlier fixtures now pass `decision: "continue"`.

### Implementation notes, 015b (2026-11-10)

- **One person per test session.** The form takes who said it and their statements; a second
  person is a second test session, so each piece of evidence names who said it, as in an
  interview. At most ten statements per session.
- **The session:** Block B, named after the test ("Prototype test: 20 drivers on Saturday") as
  its trigger, with the person as its person; one step 12 proposal card per statement, with
  the exact words as the answer, so the merge makes an opportunity whose evidence is those
  words. It is created closed (pending), and saving opens its merge review.
- **Counters:** test sessions are kept out of "N of M users", "heard from N users" (suspected
  pains) and coverage. Their evidence still counts as evidence: the map's evidence hint and the
  intent document's quotes can use it.
- **The product page** shows a test session with a "from a test" tag and no user-type picker.
- **Tests:** `tests/test-sessions.test.ts` (engine, Scribe input, counters, migration 17) and
  `tests/web/test-sessions-ui.test.tsx`.
