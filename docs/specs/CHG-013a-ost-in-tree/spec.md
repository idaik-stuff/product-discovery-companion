# Spec: CHG-013a | The complete OST in the product tree

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner, 2026-11-10: "the tree shows the whole life; everything has to be seen there:
pain points, opportunities, solutions, tests. The complete OST." It builds on
[CHG-008a](../CHG-008a-close-and-merge/spec.md) (the product tree),
[CHG-009](../CHG-009-prioritization/spec.md) (the target),
[CHG-010](../CHG-010-solution-ideation/spec.md) (ideas and solutions),
[CHG-011](../CHG-011-assumption-ideation/spec.md) and
[CHG-012](../CHG-012-assumption-mapping/spec.md) (assumptions and the map).
[CHG-013b](../CHG-013b-assumption-testing/spec.md) adds tests to the same tree. This change
needs **no migration**.

## Problem and goal

The product tree is meant to be the product's whole life in one place, but today it stops at
opportunities. The target is a line above the tree, and solutions and assumptions are only on
their own pages. The trio cannot follow one line from a pain point down to the solution that
answers it and the assumptions it rests on, which is the point of an Opportunity Solution Tree.

Goal: the product tree shows the **complete OST**: the strategy and the pain points, the
opportunities, the target, and under the target its solutions and their assumptions. Each item
links to the page where it is worked on.

## Scope

Includes:

1. **Below each opportunity that has been a target,** the tree shows:

   | Level | Shown as | Source |
   | --- | --- | --- |
   | Target | The opportunity marked **Target**, with the decision's reason on hover | `decisions` (CHG-009) |
   | Solutions | The ideas on its board; the chosen ones (up to three) first, marked **Chosen**, with their "how it solves" | `ideas`, `solutions` (CHG-010) |
   | Assumptions | Under each chosen solution: its assumptions, each with its category and its quadrant on the map (or "not mapped"); test-first ones marked **Test first**; a shared one under each of its solutions, marked **test once** | `assumptions`, `assumption_solutions`, `assumption_positions` (CHG-011, CHG-012) |

   A strategy assumption (from Block A) also shows its Block A node's text, so the line back to
   the strategy is visible.
2. **Simple and Full.**
   - **Simple:** the target, its chosen solutions, and their test-first assumptions.
   - **Full:** adds the ideas not chosen and every assumption. Merged duplicates are not shown
     (only the kept one).
3. **Earlier targets.** An opportunity that was a target and has been superseded keeps its
   solutions and assumptions, greyed and marked **Earlier target**, collapsed by default.
   Nothing learned disappears when the target changes.
4. **Kept apart from what people said.**
   - These branches are **built in code** from their own tables each time the tree is shown,
     never copied into `tree_nodes`. The interview nodes and their evidence stay exactly what
     interviewees said.
   - Solutions and assumptions have their own colours and a small label ("solution",
     "assumption") so they are never read as interview cards. Counters (users, sessions) do not
     count them.
5. **Read-only, with links.** Each solution links to its solution page, each assumption to the
   assumptions page (and its quadrant to the map). Editing happens on those pages; the tree
   shows the change the next time it is drawn.
6. **Code:** a small `ost-view.ts` in the engine that reads the tables above and returns the
   branches per opportunity; an API route serves them; `ProductTree.tsx` draws them.
   No model call.
7. **Docs:** architecture overview, PRD (CAP-07 extended: the product tree shows the complete
   OST).

Does not include:

- tests and their results (CHG-013b adds them as the next level under each assumption);
- editing solutions or assumptions from the tree;
- a separate OST diagram or export (the existing tree view is extended).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A product with a target, chosen solutions and mapped assumptions | The tree opens in Full | Under the target: its ideas with the chosen ones first, and under each chosen one its assumptions with category and quadrant |
| AC-02 | The same product | The tree opens in Simple | Only the target's chosen solutions and their test-first assumptions are shown under it |
| AC-03 | An assumption linked to two chosen solutions | The tree is shown | It appears under both, marked "test once" |
| AC-04 | A strategy assumption from Block A | The tree is shown | It shows its Block A node's text |
| AC-05 | An assumption's text or quadrant is changed on its page | The tree is shown again | The tree shows the change; `tree_nodes` holds no copy |
| AC-06 | The target is changed to another opportunity | The tree is shown | The earlier target keeps its solutions and assumptions, greyed, marked "Earlier target", collapsed |
| AC-07 | Solutions and assumptions in the tree | Counters are computed | They are not counted as evidence, users or sessions |
| AC-08 | A product with no target yet (failure case: nothing below opportunities) | The tree opens | It shows the interview tree as today, with no empty branches |
| AC-09 | A solution or assumption in the tree | The PM clicks it | Its page opens on that item |

## Notes

- **Why built, not copied.** Copying solutions and assumptions into `tree_nodes` would mix what
  people said with what the team decided, and the copy would drift from the phase pages. Built
  each time, the tree is always current and the interview tree keeps its rule: only what was
  said.
- **Why ideas are shown in Full.** Ideas not chosen are part of the OST (alternatives
  considered). Simple keeps the line short for a shared screen.
- **Owner's check after merge:** open a product's tree and follow one line from a pain point to
  a chosen solution and its test-first assumptions.
- **Tests:**
  - Engine: branches per opportunity (target, earlier targets, no target), chosen first, shared
    assumptions under each solution, merged ones hidden, strategy node text, counters unchanged.
  - API: the branches are served for the product (see Implementation notes).
  - UI: Simple and Full, Earlier target collapsed, labels and links.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build`, tested with
  `DC_PORT=4318` and a scratch `DC_DATA_DIR`. No prompt changes, so no eval run.

### Implementation notes (2026-11-10)

- **Its own endpoint.** The branches come from `GET /api/products/:id/ost` (`buildOst()` in
  `ost-view.ts`) rather than inside the tree response: the tree is also returned by merge
  finish and conflict resolve, and the merge engine stays free of ideation and assumptions.
  The tree page loads both.
- **Where a branch hangs.** Under its opportunity wherever that node is drawn (in Simple, a
  confirmed suspected pain sits in the suspected group). A target no longer in the tree is shown
  at the end under "Targets not in the tree", so nothing is lost.
- **Links.** A chosen solution opens its solution page; an unchosen idea opens ideation. An
  assumption opens the assumptions page on its solution (`#/products/:id/assumptions/:solutionId`)
  and its quadrant opens the map on that solution (`#/products/:id/map/:solutionId`). Those two
  pages only know the current target's solutions, so under an earlier target the assumptions are
  plain text.
- **A target with no chosen solution** shows "No solutions yet." or "No solution chosen yet."
  with a link to ideation; a product with no target shows no branch at all (AC-08).
- **Tests:** `tests/ost.test.ts` (engine and API) and `tests/web/ost-ui.test.tsx`.
