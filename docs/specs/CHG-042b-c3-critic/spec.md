# Spec: CHG-042b | C3 Options: the critic

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md))
and the owner's decisions of 2026-11-13. Mockup:
[../CHG-042a-c3-lever-wall/mockups/c3-options.html](../CHG-042a-c3-lever-wall/mockups/c3-options.html)
(the ⚠ flags, "Differs" and the independence line). It follows
[CHG-042a](../CHG-042a-c3-lever-wall/spec.md).

## Problem and goal

After CHG-042a, nothing checks the ideas on the lever wall. An idea may not answer the target's
moment, may repeat another idea, or may be a feature of one, and three ticked options may depend
on each other.

Goal: a critic checks every idea on the wall against the target, as warnings the trio can ignore.
It says how each option differs from the others and whether each can be built without the
others.

## Scope

Includes:

1. **The critic** (a new call) receives the target, its evidence and the ideas on the wall. For
   each idea it checks:
   - does it answer the target's moment?
   - is it really different from the others?
   - is it a feature of another idea?
   - can it be built without the others?
2. **On the Explorer's ideas:** a failing idea is redrafted once, then not shown.
3. **On the trio's and the interviews' ideas:** ⚠ flags on the post-it ("not the target's
   moment", "a feature of …", "doesn't answer the target"). They never block.
   - It also proposes the lever and "Answers" for an interview idea; the trio can change them.
   - It runs when an idea is added or edited.
4. **"Differs"** in the options table: one line per option on what makes it a different approach
   from the other two.
5. **The independence line** under the table: "✓ Each one can be built without the others", or
   a ⚠ naming the two that depend on each other.
6. **The model's pick (CHG-042a)** also receives the critic's results.
7. **The legend** gains "⚠ flags" and "Differs".
8. **Docs:**
   - AGENTS.md: the critic is a new call that sees the ideas on the wall, and only ever warns.
   - The PRD, the architecture overview, and the eval scenarios for the critic (run in the final
     batched eval).

Does not include: changing the Explorer, the pick or the table beyond the above.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | The trio adds an idea that is a feature of another | The critic runs | Its post-it shows "⚠ a feature of …"; it can still be ticked |
| AC-02 | An Explorer idea fails the critic (failure case) | — | It is redrafted once, then not shown |
| AC-03 | An idea said in an interview | The critic runs | Its lever and "Answers" are proposed; the trio can change them |
| AC-04 | Three options are ticked | The table is shown | Each row has "Differs"; under it, the independence line |
| AC-05 | The critic fails (failure case) | — | The wall and the table show without flags, "Differs" or the independence line, with Retry |

## Notes

- **OST check:** Torres asks for three different solutions for one target; the critic only
  warns, and the trio decides.
- **What the critic receives:** the target, its evidence and the ideas on the wall (theirs and
  the Explorer's). It never writes an idea. This is a new departure from "no model receives the
  team's ideas" (CHG-010 is about the Explorer), stated in AGENTS.md.
- **As built:**
  - The critic runs after each Explorer round, and in `prepare` when the wall changed (an idea
    added, edited or deleted).
  - A flagged Explorer idea is deleted and the Explorer runs once more; whatever that round brings
    that the critic flags is not kept.
  - Ideas said in interviews are left out of the model's pick (CHG-010: never pre-selected), even
    once the critic has placed them.
  - The interview ideas are synced before the critic runs.
- **Verified:** `npm run typecheck`, `npm test` and `npm run build`; `tests/critic.test.ts` (by
  AC) and `tests/web/ideate-ui.test.tsx`; checked in the app with the simulated provider. The
  critic's eval scenario waits for the final batched eval.
