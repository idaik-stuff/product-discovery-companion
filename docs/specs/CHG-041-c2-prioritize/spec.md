# Spec: CHG-041 | The merge board: the moment, then the target

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
mockup [mockups/review-c2-prioritize.html](mockups/review-c2-prioritize.html)) and the owner's
decisions of 2026-11-13. Mockup: [mockups/merge-board-c2.html](mockups/merge-board-c2.html). It
changes the merge board of [CHG-040b](../CHG-040b-merge-board/spec.md).

## Problem and goal

Since CHG-040b, the merge board ticks one opportunity among all the board's opportunities, across
every stage. Torres compares siblings only: first the moment, then the opportunities inside it, on
her four factors. The board also uses numbers (users, top for, severity) without saying what
they mean.

Goal: the target is chosen in two rounds inside the merge board. First the moment, on the Merged
board tab. Then one opportunity of that moment, on a new Target tab with Torres' four factors.
Each tab explains what it shows.

## Scope

Includes:

1. **Three tabs:** "By interview" (as today), "Merged board" and "Target" (new). Finish merge sits
   under the three tabs.
2. **Merged board tab:**
   - **No checks on the opportunities** any more. Each opportunity shows its numbers: "2 of 3
     users · top for 2 · Most days · High".
   - **A "Moment" row under the stages.** For each stage:
     - its number of opportunities;
     - "Users with one here: N of M";
     - "Top for: N";
     - "Worst severity".

     Left-out opportunities are never counted.
   - **One moment is ticked**, the one to work on; ticking another unticks it. The model's pick
     comes ticked, with "Model's pick" and "Why?". Under the board, its explanation and "Could be
     wrong if". The PM ticks another moment if it does not fit.
   - **"What the merge changed"** (folded) is in this tab only.
3. **Target tab** (new): the ticked moment's opportunities, compared only with each other, in a
   table.
   - **One row per opportunity**, with a check: one only, and the one ticked is the target.
   - **Four columns, Torres' factors.** Each column has a High / Medium / Low select at the top,
     so the selects line up. Under each select, the data built in code from the tree, or "?" when
     there is none:
     - **Size:** users, top for, frequency.
     - **Customer:** severity per user ("High — Ana · Medium — Ben", never combined) and one thing
       a user said.
     - **Market:** "What they use today:", from the tree's alternatives, or "?".
     - **Company:** the product goal, the guardrails, and why us from the Rationale.

     The selects start empty: the trio sets them, and there is no score.
   - **The model's pick comes ticked**, with "Model's pick" and "Why?". It is chosen among this
     moment's opportunities only. When the PM ticks another moment on the Merged board, the model
     picks again inside that moment. This is a new round on the PM's action, and the PM's ticks in
     the earlier moment are kept.
   - **With one opportunity in the moment**, it is the pick and the target, to confirm.
   - **"The target" box** for the ticked opportunity:
     - **"Evidence: what users said"** lists everything said under that stage by the users who
       told this opportunity, each with who said it. It is read-only.
     - **"Why the trio chose it"** comes filled with the model's why while its pick is ticked;
       the PM can rewrite it. When the PM ticks another opportunity, it is empty until written.
4. **A fixed legend in each tab**, "What you see here": a table of term and meaning, with only
   what that tab shows.
   - **By interview:** Said, Opps, ★ top, Left out (with "2×"), New.
   - **Merged board:**
     - Users, Top for and Frequency.
     - Severity: "each interview gives its own; the post-it shows the one most users gave".
     - Left out.
     - Moment.
     - Worst severity: "the highest severity among the moment's opportunities (one High is enough
       for the moment to be High)".
   - **Target:**
     - Top for.
     - Severity: "shown per user, never combined".
     - Size, Customer, Market and Company, with the note that they are Torres' four factors,
       marked High, Medium or Low, with no score.
5. **Finish merge → find solutions:**
   - It merges as in CHG-040b.
   - It sets the ticked opportunity as the product's target, with the reason.
   - It saves the four factors as that opportunity's ratings in prioritization (CHG-009, no
     score).
   - It opens Ideation.

   It needs a ticked moment, a ticked opportunity in it and a reason.
6. **C1 and C2** stay as they are (owner, 2026-11-13).
7. **Docs:** AGENTS.md (the target rule of CHG-040b becomes two rounds), the PRD, the architecture
   overview, and the eval scenarios for the moment pick (run in the final batched eval).

Does not include:

- Changing C2's page (CHG-009) or C1.
- New data for Market. It shows what the tree already has (see the follow-up in Notes).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A merge board | It opens | Three tabs; "What the merge changed" only in Merged board; each tab with its own legend |
| AC-02 | The Merged board tab | It is shown | No checks on the opportunities; a Moment row with opportunities, users with one here, top for and worst severity per stage; one moment ticked, the model's pick, with "Why?" and its explanation |
| AC-03 | The PM ticks another moment | — | It is the only one ticked; the Target tab shows that moment's opportunities, with the model's pick for that moment ticked |
| AC-04 | The Target tab | It is shown | One row per opportunity of the moment; the four selects at the top of their cells, empty; the data under them from the tree, "?" when none; one opportunity ticked, the model's pick |
| AC-05 | The PM ticks another opportunity | — | It is the only one ticked; "Why the trio chose it" is empty until written; Finish needs it |
| AC-06 | A moment with one opportunity | The Target tab is shown | That opportunity is ticked, to confirm |
| AC-07 | The trio sets the four factors and finishes | — | The target is set with the reason; the factors are that opportunity's ratings in prioritization; Ideation opens |
| AC-08 | The model's moment or opportunity pick fails (failure case) | The tab is shown | Nothing ticked there, Retry next to "Model's pick"; the PM ticks by hand and Finish works |
| AC-09 | The "Evidence" list | The target box is shown | What the users who told the opportunity said in that stage, each with who said it, read-only |

## Notes

- **OST check:** this is closer to Torres. The trio compares siblings only (moments, then the
  opportunities of one moment), on her four factors, with no score.
  - The model's picks come ticked, as in CHG-040b (owner's decision). They are said openly and the
    PM can change them.
  - A target still needs a user's words (the evidence list) and a reason.
- **Model calls:**
  - **`pickMoment` (new)** receives each moment's summary (stage name, opportunities with their
    numbers) and the product goal. It returns one moment, with why and could-be-wrong-if (checked
    in code).
  - **`pickOpportunity` (CHG-040b)** now receives only the ticked moment's opportunities and the
    product goal.
  - Neither receives what users said, the stakeholder's note or a left-out opportunity.
- **Data:**
  - The moment and opportunity picks, the PM's choices and the four factors are stored with the
    merge (`merge_choices`).
  - The Customer, Market and Company data and the evidence list are built in code from the tree
    and the boards.
- **Supersedes in CHG-040b:** the checks on the merged board's opportunities, and the single "Why
  this one" box. Its reason is now "Why the trio chose it", in the Target tab.
- **Follow-up for the interviews (owner, 2026-11-13):** the story already tells what users use or
  tried instead (CHG-039's fourth part, "Alternatives"), but it is not stored as such. The story
  judge only marks the chip, and on the interview board (CHG-040a) that sentence becomes one more
  fact under its stage. A later change should mark those facts as alternatives (for example, the
  journey draft flags them as excerpts checked in code, and the trio can change the flag), so that
  Market shows "What they use today:" with the users' words. Until then, Market shows "?" unless
  the tree has an alternative node.
- **As built:**
  - The model's moment pick runs once, after the Scribe. The opportunity pick runs once per
    moment, when that moment is first ticked.
  - Ticks, reasons and factors are kept per moment in `merge_choices`. Rows saved in CHG-040b's
    shape are read as empty.
  - Company shows the product goal, the guardrails and the first rationale node of the tree.
- **Verified:** `npm run typecheck`, `npm test` and `npm run build`;
  `tests/merge-board.test.ts` (by AC) and `tests/web/merge-board-ui.test.tsx`; checked in the app
  with the simulated provider. The `merge-moment` eval scenario waits for the final batched eval.
