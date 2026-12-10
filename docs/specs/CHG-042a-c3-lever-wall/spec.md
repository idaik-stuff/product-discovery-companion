# Spec: CHG-042a | C3 Options: the lever wall and the three options

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
mockup [mockups/review-c3-options.html](mockups/review-c3-options.html)) and the owner's
decisions of 2026-11-13. Mockup: [mockups/c3-options.html](mockups/c3-options.html). CHG-042 is
split in two: this change is the screen; [CHG-042b](../CHG-042b-c3-critic/spec.md) adds the critic.

## Problem and goal

C3 (Ideation, CHG-010) is a list of ideas, with the Solution Explorer behind a button and up to
three ideas the trio ticks. It does not show the product goal the options must move, nor help the
trio look for ideas in different places.

Goal: C3 shows the product goal and the target at the top, with a "How might we…" line. The ideas
sit on a lever wall in three columns, from the trio, the Explorer and the interviews. Three ideas
come ticked: the model's pick of three different approaches. They are compared in one table, and
the flow goes on to Assumptions.

## Scope

Includes:

1. **At the top:**
   - **The product goal**, clearly: "Product goal · … · what every option must move".
   - **The target**, with its "N of M users".
   - **A "How might we…" line** (owner, 2026-11-13: keep it, written by the model, "we'll see if
     it helps"). The model writes it from the target, what its users said and the product goal.
     It is marked "written by the model · edit"; the trio can rewrite it, and then it shows the
     person icon.
2. **The lever wall**, titled "The lever wall", with one line on what it is: ideas sorted by
   where they act on the problem. Three columns:
   - **Information**: what makes it possible, knowing what they have.
   - **Decision**: in the moment.
   - **Before**: preventing it.

   Each column has "+ Add an idea", which adds the trio's idea to that column with who wrote it
   (PM, design or development) and, optionally, which of the target's quotes it answers.
   "Ask the Explorer" is at the top.
3. **Ideas said in interviews** (the tree's user ideas under the target, as today) come in a strip
   "From the interviews · place them" above the wall. The trio moves each one into a column.
4. **Each post-it:**
   - its colour by who wrote it: green for the trio, purple for the Explorer, orange for a user in
     an interview;
   - "Answers: '…' — user", when it has one;
   - "Model's pick" on three;
   - a check.

   A post-it can be moved to another column.
5. **The Solution Explorer from the start** (owner, 2026-11-13). Its ideas are made when C3 opens
   for a target (once), and again on "Ask the Explorer" (a new round on the PM's action; the
   earlier ones stay). For each idea it returns:
   - its lever;
   - the target's evidence it answers (by number, checked in code);
   - its core mechanism;
   - how it differs from the others it gives;
   - its riskiest assumption, kept for C4 (CHG-043).

   No two ideas share both lever and mechanism (checked in code). It searches wide (several per
   lever) and keeps three to five. It still never receives the trio's, users' or stakeholders'
   ideas (CHG-010).
6. **Three come ticked: the model's pick** (owner, 2026-11-13).
   - **What it picks:** the three different approaches on the wall with the best chance to solve
     the target, and through it move the product goal. One per column is preferred, not required
     (owner: a suggestion).
   - **What it says:** "Model's pick" on each, and "Why?" with "Could be wrong if".
   - **When it runs:** once, when the wall first has ideas, and again only on "Pick again" (the
     PM's action). The trio unticks or ticks others: at most three.
   - **Choosing makes the solution, as today:** a ticked idea gets its `describeSolution` draft.
7. **The tip** (step tip, always shown): "Pick three that solve the target in different ways, not
   three features of one idea. One from each column is a good way to get there, not a rule: a
   column may have no strong idea." **The framework line** (CHG-045) for C3: "Generate many ideas
   for one target, then compare three different approaches, the ones most likely to move the
   outcome."
8. **The three options, as a table**, one row per ticked option:
   - the option, with its guardrail warning if any;
   - **How it solves**, from `describeSolution`, as today;
   - **Story map**, from `describeSolution`, as today.

   CHG-042b adds "Differs" and the independence line.
9. **Then to assumptions** (owner, 2026-11-13): under the table, "Next: Assumptions →" opens the
   Assumptions screen for the three options (CHG-011). The impact/effort comparison and the MVP
   stay under it, folded, until CHG-043 moves them after the experiments.
10. **A fixed legend** "What you see here", with: The lever wall, Colours, Answers, Model's pick,
    How it solves, Story map.
11. **Docs:**
    - AGENTS.md: the Ideation rule changes. Seeds are no longer "never pre-selected": the model's
      three come ticked. The Explorer's ideas show from the start.
    - The PRD, the architecture overview, and the eval scenarios for the Explorer, the pick and
      the How-might-we line (run in the final batched eval).

Does not include:

- The critic: ⚠ flags, "Differs" and the independence line (CHG-042b).
- Moving impact/effort and the MVP; assumptions and experiments (CHG-043).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A target is set | C3 opens | The product goal and the target at the top; a How-might-we line written by the model, marked as such and editable |
| AC-02 | C3 opens for the first time for this target | — | The Explorer's ideas are on the wall, in their columns, each with "Answers" from the target's evidence |
| AC-03 | The trio adds an idea in a column | — | It is green, with its author and the quote it answers if one was chosen |
| AC-04 | An idea said in an interview | The wall is shown | It is orange, in "From the interviews · place them", never pre-ticked until the trio places it |
| AC-05 | The wall has ideas | The pick is made | Three come ticked with "Model's pick", "Why?" and "Could be wrong if"; the trio can untick and tick others, at most three |
| AC-06 | An Explorer draft whose evidence number does not exist, or two ideas with the same lever and mechanism (failure case) | It is checked | It is retried once, then Retry |
| AC-07 | Three ideas are ticked | The table is shown | One row each: the option (guardrail warning), How it solves, Story map; then "Next: Assumptions →" |
| AC-08 | The tip, the framework line and the legend | C3 is shown | They are shown, fixed |
| AC-09 | The Explorer or the pick fails (failure case) | — | The wall shows what it has, with Retry; nothing is ticked by the pick; the trio ticks by hand |

## Notes

- **OST check:** this is Torres' ideation. The trio generates many ideas for one target,
  compares three different approaches, and tests their assumptions next (CHG-043). The lever
  columns are the owner's method, used as guidance.
- **Departures to write in AGENTS.md (owner, 2026-11-13):**
  - The model's three come ticked: an exception to "seeds are never pre-selected".
  - The Explorer's ideas show from the start, rather than after the trio's own.
- **What each call receives:**
  - **The Explorer:** the target, its evidence, the goals and the guardrails. Never an idea from
    the wall.
  - **The pick:** the ideas on the wall with their levers, the target and the product goal.
  - **The How-might-we line:** the target, its evidence and the product goal.

  The checks in code are the evidence numbers, the levers, the number guard, at most three
  picked, and "How might we" at the start of the line.
- **As built:**
  - C3 calls `prepare` once, when something is missing. It writes the line, runs the Explorer,
    makes the pick (ticked when nothing is ticked yet), and drafts the ticked options for the
    table.
  - The target's evidence is what its users said in that stage, from the interview board's
    facts; otherwise its quotes. It is numbered for "Answers" and the Explorer.
  - Ideas from before CHG-042a have no lever, and wait in the same strip as the interview ideas.
- **Verified:** `npm run typecheck`, `npm test` and `npm run build`; `tests/lever-wall.test.ts`
  (by AC) and `tests/web/ideate-ui.test.tsx`; checked in the app with the simulated provider. The
  eval scenarios for the line and the pick wait for the final batched eval.
