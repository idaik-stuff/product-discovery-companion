# Spec: CHG-050 | Go back to any step or phase and redo from there

Status: `implemented` (parts 1, 2 and 3) | Owner OK: `2026-11-14`.

## Problem and goal

Testing (2026-11-14): once a session is merged, or a phase is passed (target, options, solution,
MVP), the PM cannot go back and redo it. Discovery is continuous (Torres): the trio learns and
goes back. The owner wants to go back to any step, inside a session or between product phases,
and redo everything from there.

Outcome: every step of a session and every product phase has "Go back to this step"; the app
says what it will reopen and what will be kept as history, and the PM redoes from there.

## Owner's decisions (2026-11-14)

1. Everything: any step of a session, also after its merge, and any product phase (C2 to C5).
2. Reopening a merged session that later merges depend on: warn, and reopen those too.
3. Work done after (target, options, solutions, assumptions, experiments, MVP, intent.md) is kept
   as superseded history, never deleted.

## Owner's decision (2026-11-17): part 2, the simple version

Going back to a product phase supersedes only what is already stored as a decision with history:

- **Go back to C2 Target:** the target, the solution going forward, its MVP and its intent.md are
  superseded (`decisions.superseded_by = 'go-back'` with `superseded_at`, migration 37; the MVP and
  intent.md get their `superseded_at`). The product has no current target until the trio chooses
  one; C3 to C5 are greyed.
- **Go back to C4:** the solution going forward, its MVP and its intent.md are superseded; the target
  stays.
- **C3 has no Go back:** its ticks can already change at any time. Its wall and options,
  assumptions, map positions, experiments and results stay as they are (not marked superseded), so
  choosing the same target again finds them as they were. This replaces "options superseded" in
  scope 3 and AC-04.
- The button is on the C2 page (next to the target) and at the top of C4 (next to what goes
  forward), not in the product bar. After Go back the page reloads.

## As built, part 3 (2026-11-17)

- "Go back to this step" shows on a closed session's tree too (waiting for merge or merged), on
  every step of the flow up to the one it was closed at. The View merge page links to the session.
- Waiting for merge: the session reopens at that step; its merge review starts again.
- Merged: a popup names the later merges that rest on it first, lists the nodes that leave the
  tree, the quotes removed from nodes that stay, and what becomes history (part 2's list for C2).
- A node's maker is the session of its first evidence (Finish adds a node and its evidence in the
  same transaction), so no new column is needed and sessions merged before CHG-050 work the same
  way; nothing is uncertain, so the popup has no "not certain" line.
- A later merge rests on these when it has evidence on a node they made, a node placed under one,
  or a contradiction paired with one; this is repeated until nothing more rests on them.
- A node that leaves the tree is marked (`tree_nodes.removed_at`, migration 38), never deleted:
  decisions, ideas and ratings may point at it, and the decision log still names it.
- The target is superseded (with what came after it, as in part 2) when its node leaves the tree
  or one of the undone merges' boards chose it.

## Scope

Includes:

1. **Inside an open session:** "Go back to this step" on any earlier step in the session's tree
   (today: "← Previous step", one at a time). It moves to that step; changing it then works as
   CHG-048 (on Next step, regenerate the later steps or keep them).
2. **A merged session:** "Go back to this step" on any of its steps (in the session and in View
   merge, CHG-049). A popup says what happens, and nothing changes until the PM confirms:
   - **Its merge is undone:** what it added to the product tree leaves it (the nodes only it
     made, and its evidence on shared nodes); the session is open again at that step.
   - **Merges that depend on it are undone too, and named first:** a session merged later whose
     cards were placed under, or on, nodes this session made ("Ben's interview was merged on top
     of this one: it goes back to Waiting for merge"). Their cards are kept; they wait for the
     merge again.
   - **What came after is kept as history:** a target set from these merges is superseded (not
     deleted, CHG-009); so are the options, the solution that went forward, its assumptions and
     experiments, the MVP and its intent.md. They show as "superseded" with their date.
3. **A product phase:** "Go back to this step" on C2 Target, C3 Options or C4 Assumptions (in the
   product bar of CHG-049 and on each phase's page) reopens that phase; the current decision of
   that phase and everything after it is superseded as history (e.g. going back to C2: the
   target, options, solution, MVP and intent.md are superseded; the sessions and the tree are
   untouched). The phase opens as it does for a new target or solution today.
4. **Never lost:** cards, interviews, test results, what people said and every superseded decision
   stay readable (the decision log and each page's "Earlier" list).
5. **Said openly:** the popup lists what reopens, what is undone and what becomes history, with
   Go back and Cancel. Undoing a merge says it cannot be undone automatically (merging again
   redoes it).

Does not include:

- Undoing a single fit of a merge (still "comes later", CHG-040b).
- Editing a superseded decision; it can only be read.

## Departures, stated once

- AGENTS.md says nothing reaches or leaves a product tree without the PM's decision in the merge
  review; here, undoing a merge removes nodes because the PM chose "Go back" and confirmed the list.
- A target decision is superseded without a new one in its place until the PM chooses again; the
  product then has no current target (C3 to C5 greyed, CHG-049).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | An open session at step 10 | The PM clicks Go back on step 2 | It moves to step 2; Next from a changed step asks as CHG-048 |
| AC-02 | A merged session, nothing merged after it | Go back to step 8, confirmed | Its nodes and evidence leave the tree; the session is open at step 8; the target from it is superseded |
| AC-03 | A merged session with a later session merged on its nodes | Go back is clicked | The popup names the later session first; on confirm both merges are undone; the later one is Waiting for merge with its cards intact |
| AC-04 | A product at C5 with an MVP | Go back to C2 | Target, solution, MVP and intent.md are superseded and listed in history; sessions, tree and C3's options unchanged (owner, 2026-11-17); C2 opens to choose a target |
| AC-05 | Go back to C4 | Confirmed | The solution going forward, its MVP and intent.md are superseded; the options stay; C4 opens |
| AC-06 | Any Go back popup | Cancel | Nothing changes |
| AC-07 | A superseded decision (failure case) | The PM tries to edit it | It is read-only |

## Notes

- To find dependants, the merge keeps, per session, the nodes it created and the evidence it
  added (most of it already in `evidence.session_id` and the merge items); what is missing is
  stored at merge time from now on. Sessions merged before CHG-050: dependants are found by
  evidence on nodes created at that session's merge time; when not certain, the popup says so.
- Superseding uses the existing `decisions.superseded_by`; options, solutions, MVP and intent get
  a "superseded" mark where they have none.
- Large change: built in parts, each with its own PR (open-session jump, phase go-back, merged
  session undo with dependants).
- No prompt change, so no `eval:guide`.
