# Spec: CHG-043 | New Block C order: C4 assumptions and experiments, then C5 the MVP

Status: `implemented` | Owner OK: `2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
mockups [mockups/review-chg043-c4-assumptions.html](mockups/review-chg043-c4-assumptions.html)
and [mockups/review-chg043-experiments.html](mockups/review-chg043-experiments.html)) and the
owner's decisions of 2026-11-13. Mockup of the experiments:
[mockups/experiments.html](mockups/experiments.html).

## Problem and goal

Today Block C runs the MVP (C4) before the assumptions (C5), from the product-sense skill. Torres
compares the solutions through their assumptions and small tests before betting on one. After
CHG-042, the three options already go to Assumptions, but impact/effort and the MVP still wait,
folded, in C3.

Goal: Block C runs in Torres' order.
1. C1 board.
2. C2 target.
3. C3 options.
4. C4 assumptions and experiments for all three options: the trio writes the assumptions, chooses
   the critical ones on the importance × evidence map, runs one quick experiment for each, and
   writes what happened.
5. C5 the MVP of the one solution that goes forward.

## Scope

Includes:

1. **New order** in the Block C bar: C1 The wall · C2 Target · C3 Options · **C4 Assumptions and
   experiments** · **C5 MVP**.
   - **Out of C3:** impact/effort and the MVP leave C3. Impact/effort moves to the experiments
     table (item 4) and the MVP to C5.
2. **C4 · Table view (write only):**
   - **Rows:** the five categories, each with its question:
     - desirability: "Do they really want it and will they use it?";
     - usability: "Do they understand it and use it without help?";
     - feasibility: "Can we build it with our tech and resources?";
     - viability: "Is it profitable and does it fit the business?";
     - ethics: "Is it safe and respectful of privacy and wellbeing?".
   - **Columns:** the three options.
   - **Each cell:**
     - lists its assumptions, written as explicit questions ("Is seeing what's inside enough for
       her to decide dinner, with no recipes?");
     - has "+ add";
     - shows "⚠ none yet" when empty.
   - **No checks here:** nothing is selected in this view.
   - **Help, as today (CHG-011):** the Guide, walking the story map, and the pre-mortem with the
     Devil's Advocate. Their suggestions stay in their panel until the trio adds them.
   - **The Explorer's riskiest assumption** (CHG-042a) is offered in its option's column, as a
     suggestion added only on the trio's click.
3. **C4 · Importance × Evidence view (choose):**
   - **The map:** the same assumptions on the 2×2, importance up and evidence across. "Test
     first" is the important, little-evidence quadrant.
   - **Placing:** the trio places each one; the tool only hints the evidence side (CHG-012).
   - **Checks live here:** 1 or 2 per option, at most 2, and only in "test first".
   - **The model's pick:** it recommends at least one per option, with a chip and "Why?". As in C3
     and the merge (owner's decisions), its recommendation comes ticked, and the trio unticks or
     ticks others.
   - **Telling the options apart:** each card has a coloured stripe at its left edge (plain
     background) and the option's name. A legend at the top shows the three colours and each
     option's "N of 2".
4. **Experiments** (mockup [experiments.html](mockups/experiments.html)): one row per ticked
   assumption, so 3 to 6 rows.
   - **Suggested by the model:** for each row, a quick experiment without code, 48–72 hours, on
     real behaviour, with an exact success criterion as "N of M users" (for example, "Ask 10 users
     to send a photo of their fridge on 3 evenings in a row…" → "At least 7 of 10 send it on 2 of
     the 3 days"). Both stay "suggested · edit" until the trio edits them.
   - **Columns:** a radio; the option, with its colour band; the critical assumption; the quick
     experiment; "Success if…"; **What happened**; **Met?**; **Impact · Effort**.
   - **With two assumptions,** the option, its radio and its Impact · Effort span both rows.
   - **What happened** (owner, 2026-11-13): one line, optional, written by the trio.
   - **Met?:** Yes, No or Unclear, set by the trio.
     - The assumption's card shows it ("Tested: not met").
     - It moves on the map only on the trio's click (CHG-012).
   - **The criterion is fixed once a result is written:** a later change keeps the original,
     visibly (CHG-013b).
   - **Impact · Effort** (owner: they break a tie): High, Medium or Low for each option, from
     `describeSolution` as today, "suggested" until the trio sets them.
5. **One solution goes forward, and it is the MVP** (owner, 2026-11-13):
   - The radio picks the solution, with "Why this one" (the MVP's reason).
   - "Go forward with this solution → MVP" makes it the MVP (CHG-030) and opens C5.
   - Nothing is ticked by the model here: this is the trio's decision, with the results in view.
6. **C5 · MVP:** the MVP draft of the chosen solution, as today (CHG-030): core features, left
   out of v1, risks with mitigations, and the closing line.
   - A risk becomes an assumption only on the trio's click.
   - Another MVP supersedes the earlier one, which stays in the log.
7. **A fixed legend** in each view, with only what that view shows:
   - Table: the five categories and their questions, "⚠ none yet".
   - Matrix: Importance, Evidence, Test first, the stripes, Model's pick.
   - Experiments: What happened, Met?, Impact · Effort.
8. **Docs:**
   - AGENTS.md: Block C's new order; C4 the assumptions and experiments, C5 the MVP; the model's
     pick of critical assumptions comes ticked.
   - The PRD, the architecture overview, and the eval scenarios for the experiments prompt (run
     in the final batched eval).

Does not include:

- Logins or roles for the trio.
- Changing how the Guide or the Devil's Advocate work (CHG-011).
- The full Tests page (CHG-013b) and the loops (CHG-015a) stay as they are, reachable from the
  assumption.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Three options in C3 | The trio clicks "Next: Assumptions →" | C4 opens in the table view: five rows with their questions, three columns, "+ add" in every cell, "⚠ none yet" on empty ones, no checks |
| AC-02 | Assumptions written | The trio opens the matrix | Each one is placed by the trio; the model's recommendation (at least 1 per option) comes ticked; at most 2 per option, only in "test first" |
| AC-03 | A third tick for one option (failure case) | — | It is refused: "At most 2 per option" |
| AC-04 | Critical assumptions ticked | The experiments open | One row each, with the model's experiment and criterion "suggested · edit"; Impact · Effort per option, suggested, spanning its rows |
| AC-05 | The trio writes what happened and sets Met? | — | The assumption's card shows it; its place on the map does not change by itself |
| AC-06 | A result is written | The trio edits the criterion | The original stays visible |
| AC-07 | The trio picks a solution with the radio and writes why | They click "Go forward → MVP" | It is the MVP with that reason; C5 opens with its draft |
| AC-08 | No why (failure case) | They click "Go forward" | It is refused |
| AC-09 | The Block C bar | It is shown | C1 · C2 · C3 · C4 Assumptions and experiments · C5 MVP; C3 has no impact/effort or MVP section |

## Notes

- **OST check:** this is Torres' order. Several solutions for one target are compared through
  their riskiest assumptions and small, fast tests, and only then does one go forward.
  - The MVP is the trio's first bet, never a verdict: the other options and their assumptions
    stay (CHG-030).
- **Departure to write in AGENTS.md (owner's pattern, 2026-11-13):** the model's recommended
  critical assumptions come ticked on the map, as the picks in the merge and in C3.
- **Data:**
  - **Experiments** are the existing tests (CHG-013b): one test per ticked assumption, with its
    method and success criterion.
  - **Results:** "What happened" is the test's result note, and "Met?" is its verdict, set by the
    trio. Results still never go to a model.
  - **Impact and effort** stay on the solution (CHG-030).
- **What the experiments call receives:** the existing `suggestTests` (one assumption, its
  solution, its story step and the target only). Its prompt gains the rules: no code, 48–72
  hours, real behaviour, and a criterion as "N of M users".
- **Open for the owner:** none known.

## As built

- C4 is `#/products/:id/c4` (`C4Engine`, `GET /api/products/:id/c4` and its actions); C5 is
  `#/products/:id/mvp`, the CHG-030 MVP section on its own page. C3's Next goes to C4.
- The model's pick (`pickCritical`) runs once, when the matrix or the experiments are first
  opened with candidates; it ticks only an option with nothing ticked. "Pick again" re-ticks every
  option to the new pick. Its why is shown per option; it never reaches a card, the tree or a prompt.
- Experiments are CHG-013b tests: the first Guide idea is used as the plan and criterion
  ("suggested · edit"). Writing what happened or Met? starts a planned test, so a later change of
  the criterion keeps the original visibly. Met? does not move the assumption on the map.
- Storage: migration 35 adds `tests.outcome`, `tests.met` and `c4_meta` (the pick).
- Eval: a "critical-pick" scenario in `guide-scenarios.json`, to run with the final batch.
