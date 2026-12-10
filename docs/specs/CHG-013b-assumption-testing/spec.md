# Spec: CHG-013b | Assumption testing

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"), the
phase after assumption mapping (assumption testing). The guide was not available while this
draft was written: it follows the brief ("assumption testing records"), the out-of-scope line
"running experiments inside the tool", and what [CHG-012](../CHG-012-assumption-mapping/spec.md)
left for this change ("test cards, learning cards and choosing which solution survives"). See
**Open questions** in Notes. It builds on [CHG-013a](../CHG-013a-ost-in-tree/spec.md), which
shows the complete OST in the product tree, and adds tests to it. This change takes
**migration 14**.

## Problem and goal

CHG-012 ends with two or three **test-first** assumptions per chosen solution. The trio now has
to test them. Tests run outside the tool, with real people and real data. The risk is in how a
test is set up and read: a test without a success criterion fixed **before** it runs can be read
as a success whatever happens, and results kept in someone's notes are lost when the team picks
the solution to build.

Goal: a testing page per product. For each test-first assumption the trio writes a **test card**
(what we will do, with whom, and the result that would prove us right), runs the test outside the
tool, and records a **learning card** (what happened and what we conclude). Then the tool lays
the solutions side by side with their results, and the PM chooses which solution goes forward,
with a reason, in the decision log. CHG-014 (intent document) starts from that decision.

The product tree is the product's whole life in one place (owner, 2026-11-10). CHG-013a takes it
down to solutions and assumptions; this change adds the last level, the tests with their
results, so the tree shows the complete OST.

## Scope

Includes:

1. **Testing page** (`#/products/:id/tests`, linked from the map's Done mapping output).
   - **Solution pills,** as on the map, plus **All**. A shared assumption shows under each of its
     solutions, marked **test once**: its tests and results count for all of them.
   - **List:** the test-first assumptions, each with its category, its quadrant and its state:
     **No test yet**, **Planned**, **Running**, **Learned** (with the verdict).
   - **No test-first assumption:** the page links back to the map.
2. **Test card** (one or more per assumption; a new one can follow an inconclusive result).
   - **Type:** prototype test, one-question survey, data mining, research spike, or other. Each
     type shows a one-line hint in our own words (for example, survey: "ask about a past event,
     not a future intention").
   - **What we will do** (text) and **with whom** (who and how many).
   - **Success criterion,** in two parts: a sentence ("At least … of … drivers …") and two
     numbers, **at least N of M**. Both numbers are required, with 0 < N ≤ M.
   - **States:** Planned → Running → Learned. **Start test** moves it to Running and fixes the
     criterion. Changing the criterion after that needs **Change criterion**, which keeps the
     original and marks the card "criterion changed after start".
3. **Guide suggestions for a test** (hidden by default; `suggestTests`).
   - For one assumption, one to three test ideas, each with a type, what to do, with whom, and a
     criterion with its two numbers.
   - An idea fills a new test card only when the PM clicks **Use**; the card is marked
     "suggested" until the PM edits it.
   - Generated **once** per assumption and stored. Editing the assumption's text clears them, so
     the next opening generates new ones.
4. **Learning card** (on a Running test).
   - **Result:** how many of how many (two numbers), and **what we learned** (text, required).
   - **Criterion met** is computed in code: result share ≥ N/M, and result total ≥ M. A smaller
     sample shows "fewer than planned" and counts as not met.
   - **Verdict,** chosen by the PM: **Supported**, **Refuted** or **Inconclusive**. The page
     preselects Supported when the criterion is met and Refuted when it is not; the PM can change
     it, and a verdict against the numbers shows "verdict differs from the criterion".
   - The test becomes Learned. The verdict can be changed later; the change is kept with its date.
5. **Back on the map.** A Learned assumption shows its latest verdict as a badge. A Supported
   verdict shows the hint "tested: consider moving it to Some evidence"; nothing moves by itself.
6. **Compare and choose.**
   - **Compare** shows one column per chosen solution: its test-first assumptions with their
     latest verdicts, and a line computed in code: **all supported**, **refuted: N**, or
     **open: N** (no test, planned, running, or inconclusive).
   - **Choose this solution** needs a reason (text). It writes a decision log entry of a new
     kind, **chosen solution**, which supersedes the previous one. It never blocks: choosing a
     solution with a refuted or open assumption shows a warning that names them, and the PM can
     continue.
   - **None of them** is also a decision with a reason; the page then links to ideation.
7. **Tests in the product tree** (the last level of CHG-013a's OST branches).
   - Under each assumption: its tests, each with type, criterion, state, and the result and
     verdict once learned. The solution chosen in step 6 is marked **Going forward**.
   - **Simple** shows the latest test of each test-first assumption with its verdict. **Full**
     shows every test, with its learning text.
   - Built in code like the rest of CHG-013a's branches, in their own colour, read-only, each
     linking to the testing page. Earlier targets keep their tests.
8. **AI contract and isolation, in code:**

   | Method | Receives | Returns | Never receives |
   | --- | --- | --- | --- |
   | `suggestTests` | One assumption's text and category, its solution's "how it solves", the story map step it hangs on (if any), and the target opportunity's text | One to three ideas: type, what to do, with whom, criterion sentence, N and M | Other assumptions, other solutions, test results, the evidence rows, Devil's Advocate output, other products |

   - **Checks in code:** one to three ideas; the type is one of the five; N and M are whole
     numbers with 0 < N ≤ M; the sentence and the "what to do" are not empty. An invalid output
     is retried once, then the panel shows Retry and the PM can still write a card by hand.
   - The method has its prompt, a simulated version, and a test that inspects its input.
   - Learning cards and the comparison use **no model call**.
9. **Storage: migration 14**, one transaction:

   | Table | Columns |
   | --- | --- |
   | `tests` | `id`, `assumption_id`, `type`, `plan`, `participants`, `criterion_text`, `criterion_n`, `criterion_m`, `original_criterion` (JSON) nullable, `state` (`planned`, `running`, `learned`), `origin` (`team`, `guide`), `edited` (0/1), `result_n`, `result_m`, `learning`, `verdict` (`supported`, `refuted`, `inconclusive`) nullable, `verdict_history` (JSON), `created_at`, `started_at`, `learned_at` |
   | `test_suggestions` | `assumption_id` (primary key), `ideas` (JSON), `created_at` |
   | `decisions` | a new nullable `solution_id` column; a chosen solution is stored with kind `solution` (already allowed since migration 10) on the target's node, with `solution_id` null for "None of them" |

   Deleting or merging an assumption: a merged one's tests move to the kept one; a deleted one's
   tests and suggestions are removed after the usual confirmation, which names how many tests it
   has.
10. **Code:** `testing-engine.ts`, `tests` in `assumptions-store.ts` (or its own
   `testing-store.ts`, decided at implementation), `suggestTests` in `providers/assumptions.ts`,
   page `Tests.tsx`; the tests level added to CHG-013a's `ost-view.ts` and `ProductTree.tsx`.
11. **Eval:** for "Drivers want to know about free spaces before they go in" (car park), the
    ideas pass the code checks and none asks about a future intention ("would you…"). Run on
    sonnet; the owner reads the printed ideas.
12. **Docs:** architecture overview, PRD (a new capability, CAP-12, and CAP-07: the tree shows
    tests), `AGENTS.md` (`suggestTests`
    isolation; the criterion is fixed before the test runs; verdicts and the chosen solution are
    the PM's).

Does not include:

- running a test inside the tool (surveys, prototypes, analytics): out of scope in the brief;
- adding test results as interview evidence on opportunities: they appear in the tree on their
  own branch, under their assumption (item 7), not mixed with what people said;
- editing solutions, assumptions or tests from the tree;
- the intent document (CHG-014);
- a score or ranking of solutions.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Test-first assumptions from the map | The testing page opens | They are listed per solution with the state "No test yet"; a shared one shows "test once" under each solution |
| AC-02 | An assumption without a test | The PM writes a card without N or M, or with N > M (failure case) | It is not saved and the missing or wrong field is named |
| AC-03 | A Planned test | The PM clicks Start test, then tries to edit the criterion | The criterion is read-only; Change criterion keeps the original and marks the card "criterion changed after start" |
| AC-04 | `suggestTests` is called | Its input is built | It holds this assumption, its solution, its story step and the target only: no other assumption, result, evidence row or product |
| AC-05 | Guide ideas already generated for an assumption | The PM opens it again | No new model call is made; after the assumption's text is edited, the next opening makes one |
| AC-06 | A Guide idea | The PM clicks Use | A Planned card is filled from it, marked "suggested" until edited; nothing is created without the click |
| AC-07 | A Running test with criterion 6 of 10 | The PM records 7 of 10 | Criterion met; Supported is preselected; the PM can pick another verdict, which shows "verdict differs from the criterion" |
| AC-08 | A Running test with criterion 6 of 10 | The PM records 5 of 6 | It shows "fewer than planned", criterion not met, Refuted preselected |
| AC-09 | A shared assumption with a Supported test | Either solution's column is shown in Compare | The verdict counts for both |
| AC-10 | A solution with one refuted and one open assumption | The PM chooses it with a reason | A warning names both; the PM can continue; a chosen-solution entry is in the decision log and supersedes any earlier one |
| AC-11 | An output with N > M, twice (failure case) | It is checked | It is retried once, then the panel shows Retry; the PM can still write a card |
| AC-12 | Migration 14 fails partway (failure case) | The app starts | The database is unchanged |
| AC-13 | The testing scenario | `npm run eval:guide` | It passes the code checks; the owner reads the printed ideas |
| AC-14 | An assumption with two tests, the latest learned | The product tree opens in Full | Both tests show under it with type, criterion, state, and the result and verdict of the learned one, linking to the testing page |
| AC-15 | The same product | The tree opens in Simple | Only the latest test shows, with its verdict; the solution chosen to go forward is marked "Going forward" |
| AC-16 | A test's verdict is changed on the testing page | The tree is shown again | The tree shows the new verdict |

## Notes

- **Open questions for the owner** (the implementation guide's section on testing may already
  answer them; if it says otherwise, the guide wins and this spec is updated before coding):
  1. **Resolved (owner, 2026-11-10):** the product tree shows the whole OST, tests and results
     included (item 7). Results hang under their assumption, in their own colour, rather than
     as interview evidence on an opportunity.
  2. **Resolved (owner, 2026-11-10):** the solution that goes forward is chosen here, after
     Compare; CHG-014 starts from that decision.
  3. **Resolved (owner, 2026-11-10):** the five test types above.
  4. **Resolved (owner, 2026-11-10):** split into CHG-013a (the complete OST in the tree) and
     this change.
- **Why both a sentence and two numbers.** The sentence is what the trio agrees on; the numbers
  let code say whether the result met it, so nobody reads a 4 of 10 as a success afterwards.
- **Why the verdict is still the PM's.** A test can meet its numbers and still teach the team
  something else (a biased sample, a broken prototype). Code preselects; the PM decides, and a
  disagreement with the numbers stays visible.
- **No model call for results.** Interpreting results is the trio's work; the Guide only helps
  design a test, never reads its outcome.
- **Owner's check after merge:** plan and record one real test for a test-first assumption, then
  use Compare; then open the product tree and follow one line from a pain point down to that
  test's verdict.
- **Order:** CHG-013a first; this change extends its branches.
- **Tests:**
  - Unit: the `suggestTests` check (count, type, numbers); criterion met (share, fewer than
    planned).
  - Engine: states and the criterion lock, Change criterion, ideas generated once and cleared on
    edit, Use, verdict preselection and history, shared assumptions, Compare lines, the
    chosen-solution decision and its warning, isolation, failures.
  - Storage: migration 14 and rollback; merge moves tests, delete removes them; decision
    superseding.
  - UI: pills, list states, card form validation, Guide panel, learning card, map badge, Compare
    and Choose; tests in the product tree in Simple and Full, Going forward.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels, type hints and scenarios is our own.

### Implementation notes (2026-11-10)

- **Engine and store:** `testing-engine.ts` and its own `testing-store.ts`. The criterion-met
  rule and the type labels live in `shared/testing.ts`, so the page preselects the verdict live
  with the same rule the server uses.
- **Solution decisions** use the `decisions` table's existing `solution` kind (allowed since
  migration 10), on the target's node, with the new `solution_id` column. The target log
  (`listDecisions`) now reads only `target_opportunity` rows, so the prioritization log and
  "review the decision?" are unchanged; the testing page shows the solution decisions and the
  earlier ones.
- **Only test-first assumptions get tests** (409 otherwise). A test stays if its assumption is
  later unticked on the map.
- **Deleting an assumption with tests:** there was no confirmation before, so the server now
  answers 409 naming how many tests, and the assumptions page asks and retries with
  `?confirm=1`.
- **The warning** after choosing is returned once, with the page that answers the choice.
- **Number guard:** the test ideas are proposals, so their numbers are not checked against what
  was said (unlike Guide suggestions); the code checks only that they are whole and 0 < N ≤ M.
- **Eval (sonnet):** passes. Three different ideas (watching drivers at the entrance, a
  hand-made free-spaces sign, a one-question survey about the last visit), each with its
  numbers; none asks about a future intention.
- **Tests:** `tests/testing.test.ts` (check, criterion, engine, tree, lifecycle, migration 14)
  and `tests/web/tests-ui.test.tsx`.
