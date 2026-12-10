# Spec: CHG-049 | Product navigation: where the PM is, and finished work stays reachable

Status: `done` | Owner OK: `2026-11-14`.

## Problem and goal

Testing (2026-11-14): the PM gets lost. After "Finish merge → find solutions" the PM could not get
back to the merge and thought it was half done (it had finished and opened C3). Each screen has
its own links ("← Sessions", "Open the product tree →"); nothing says where the PM is in the flow
or what is done, and a merged session's merge board is gone for good.

Outcome: on every product screen, a fixed bar shows the flow and where the PM is; every finished
step can be opened again (read-only when it is closed); moving to another phase is confirmed.

## Scope

Includes:

1. **A fixed product bar** under the top bar on every screen of a product (its sessions, a
   session, its merge, the tree, C1 to C5): the product's name, then the flow in order, each a
   link:
   **Sessions · Tree · C1 Wall · C2 Target · C3 Options · C4 Assumptions · C5 MVP**.
   - The current one is highlighted; a done one shows ✓ (Sessions: at least one merged session;
     C2: a target is set; C3: options chosen; C4: a solution goes forward; C5: an MVP is drafted).
   - A phase that cannot open yet shows greyed with why on hover ("No target yet: merge a
     session first"), never hidden.
   - On a narrow screen it wraps; it never scrolls sideways.
2. **Session states in the session list:** each session shows Open, Waiting for merge or Merged,
   with its link: Continue, Merge, or View merge.
3. **View merge, read-only:** a merged session's merge board can be opened again with its three
   tabs as they were at Finish (stages, moments, target and why), nothing editable, with the line
   "Merged on <date>". From there, CHG-050's "Go back to this step" is the only way to change it.
4. **Finish merge is confirmed:** a popup says what gets fixed (the moment, the target and its
   why) and where it leads (C3 Options), with Finish and Cancel.
5. **A session's own header** keeps "← Sessions" and shows its state (Open / Waiting for merge /
   Merged) next to the people.

Does not include:

- Going back and redoing a step or a phase (CHG-050).
- The retired pages (Prioritization, Assumptions, Map, Tests, Intent from before CHG-043/046) get
  no place in the bar; their pages stay reachable as today for older products.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Any product screen | It opens | The bar shows the product's name and Sessions · Tree · C1 · C2 · C3 · C4 · C5, the current one highlighted, done ones with ✓ |
| AC-02 | No target yet | The PM hovers C3 | It is greyed, with why; it does not open |
| AC-03 | The session list | It is shown | Each session shows Open / Waiting for merge / Merged and its link (Continue / Merge / View merge) |
| AC-04 | A merged session | The PM clicks View merge | Its merge board opens read-only, as at Finish, with "Merged on <date>" |
| AC-05 | The merge board with a target and its why | The PM clicks Finish merge | A popup names the moment, the target and the why and says it leads to C3; Cancel changes nothing |
| AC-06 | A 760px wide window (failure case for layout) | Any product screen | The bar wraps; no sideways scroll |

## Notes

- The bar is one component (`ProductBar`) fed by a small `GET /api/products/:id/progress`
  (sessions by state, target set, options chosen, solution forward, MVP drafted), computed in
  code from stored data; no model call.
- View merge: the merge board is rebuilt from stored data. If something the board needs is not
  kept after Finish (the moment pick, the factors), it is stored at Finish from now on; a session
  merged before shows what is still there and says what is not.
- No product rule changes; no prompt change, so no `eval:guide`.
- Done: the Block C bar (CHG-030) became `ProductBar` (the old name is kept as an alias for its
  pages); it is sticky under the top bar. C2 links to Prioritization (where the target log is);
  its target is chosen in the merge (CHG-041). C3 is done when options are ticked, C4 when a
  solution goes forward (the MVP), C5 when that decision's intent.md is drafted.
- View merge rebuilds the merge board from stored data (merge items, the moment and target
  choices are kept after Finish); the stage fits are shown against today's tree. A classic merge
  review (sessions with no interview board) is shown read-only the same way.
- Verified: `npm run typecheck`, `npm test` (`web/product-nav-ui.test.tsx`; the Block C and merge
  board UI tests now use the product bar and the confirmation), `npm run build`, and in the
  browser with the simulated provider.
