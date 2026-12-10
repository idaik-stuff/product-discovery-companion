# Spec: CHG-026 | The stakeholder's view as a note, and Block A ends at User types

Status: `approved` | Owner OK: `given 2026-11-11`.

Source: MVP test of step 7 with the owner (2026-11-11).

## Problem and goal

Steps 7 (Suspected pains) and 8 (Solution in mind) ask the stakeholder, in Block A, where the
chosen user group hurts and which solution fits. The Guide fills them with four or five candidate
frictions and three solutions. This departs from Teresa Torres' OST in three ways, and we never
stated why:

- Opportunities are customer needs, pains and desires found in story-based interviews with the
  users themselves. A stakeholder's view of the users' pains is second-hand.
- Generating candidate pains and solutions before any user has spoken anchors the PM: they go
  into the interview already "knowing" where it hurts.
- Solutions come after a target opportunity is chosen, not before the first interview.

Today these guesses also reach the product tree as `suspected` nodes and `idea` nodes, with
their own group and states ("heard from N users", "not heard yet").

The stakeholder's beliefs are still worth keeping. Torres starts from what is already believed
(and stakeholders often arrive with a solution), as long as it stays a belief to check and never
counts as evidence.

Goal:

- Block A ends at step 6 (User types). After that, the PM goes to the user interviews (Block B).
- At the end of step 6, once the group is chosen, the PM can ask one open question: what the
  stakeholder thinks hurts that group most, and whether they have a solution in mind. If they
  don't know, nothing is kept.
- The answer is a **note**, never evidence. It does not reach the tree, a merge or any model.
  The PM sees it as context where the stakeholder's bias matters: when choosing the target
  (Prioritization) and when generating ideas (Ideation).
- The user type being worked on is always visible next to the step title, from the moment it
  is chosen until the end of Block B.

## Scope

Includes:

1. **Steps 7 and 8 leave the flow.** Block A is steps 0 to 6; Block B follows straight after
   User types. No new session generates suggestions for Suspected pains or Solution in mind.
2. **The stakeholder's note, at the end of step 6.**
   - It appears under the step 6 options once a group is chosen (the same condition that locks
     the other groups). Before that it is hidden.
   - One question for the PM to say, fixed text with the group's name, no model call:
     "Before we talk to [group]: what do you think bothers them most today, and is there a
     solution you already have in mind?"
   - Two optional free-text fields: **Pains they believe in** and **Solution they have in
     mind**. Spelling correction applies as to any team-written text (CHG-022).
   - A **They don't know** button closes the note with nothing kept. The PM can reopen it and
     write later in the same session.
   - The note is optional: Next works with it empty.
   - Changing the chosen group (Change, CHG-019) keeps the note but shows it under the new
     group, with a hint "Written for [old group]" so the PM can check it still applies.
3. **One note per round.** The note belongs to the round (CHG-025): each user type has its own.
   A new round starts with an empty note. "Another user of this type" shows the round's note,
   read-only, only in the places listed in item 4.
4. **Where the note is shown** (always labelled "Stakeholder's note: a belief, not evidence"):
   - **Product tree**: under its user type node, as a small grey box. It is not a node, has no
     counter and no state, and cannot be moved, merged or rated. A round whose user type is not
     merged yet shows it under the group's text in Coverage.
   - **Prioritization**: a collapsed "What the stakeholder believed" box per user type, next to
     the opportunities users gave for that type. The PM compares and decides; nothing matches
     them automatically and no "confirmed / not confirmed" is computed.
   - **Ideation**: "The stakeholder had in mind: …" as context above the PM's own ideas. The PM
     can write it as one of their ideas by hand. It is never pre-selected and never sent to the
     Solution Explorer (CHG-010 rule unchanged).
   - **Not shown** in Block B steps, the merge review, the story line, the Block A summary or
     the intent document.
5. **The user type next to the title.** From step 6 (once chosen) to the last Block B step, the
   step header shows a visible chip with the round's user type next to "Step N · Name". Full
   text on hover when long. A Block B session with no round and no user type set shows nothing.
6. **The merge stops making suspected pains.** New sessions have no Suspected pains or Solution
   in mind cards, so no `suspected` or stakeholder `idea` nodes are created. The Scribe's
   exception (a user's opportunity `same` as a `suspected` node) stays for the nodes that already
   exist.
7. **Guide prompt**: the step definitions for steps 7 and 8 go; the Block B rule "never receives
   block A proposals, suspected pains or solution ideas" now also covers the note (it never
   receives it at all). Run `npm run eval:guide` and show the owner Block B's questions.
8. **Docs**: `AGENTS.md` (block A ends at step 6; the note rule; CHG-008b exception kept only for
   existing nodes), PRD CAP-02 / CAP-07 / prioritization / ideation, architecture overview.

Does not include:

- Deleting or converting existing `suspected` nodes and their evidence. They stay in the tree
  as they are, with their states (see Notes).
- Matching the note against user opportunities, or any score.
- Showing the note to users or sending it to any model.
- The tree redesign (pending user types as branches), as in CHG-025.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A new session | The PM goes through Block A | Block A ends at User types; Next from step 6 opens the first Block B step; no step asks for suspected pains or a solution |
| AC-02 | Step 6 with no group chosen | The PM looks at it | The stakeholder's note is not shown |
| AC-03 | Step 6 with a group chosen | The PM looks at it | The fixed question with the group's name and the two optional fields are shown; no model call is made for it |
| AC-04 | The note | The PM writes pains and a solution and moves on | Both are kept for the round, spelling-checked, and editable later in that session |
| AC-05 | The note | The PM clicks They don't know | Nothing is kept; Next works; the note can be reopened |
| AC-06 | A note was written for group X | The PM changes the group to Y | The note is kept and shows "Written for X" |
| AC-07 | A round with a note | Any provider input is built (Block A steps, Block B steps, story line, summary, merge, prioritization hints, ideation, intent) | The note is not in it |
| AC-08 | A round with a note, merged | The PM opens the product tree | The note is a grey box under its user type node, labelled as a belief; it is not a node and has no counter |
| AC-09 | A note and user opportunities for the same type | The PM opens Prioritization | "What the stakeholder believed" shows collapsed next to them; nothing is marked confirmed or matched |
| AC-10 | A note with a solution | The PM opens Ideation | It shows as context; it is not an idea, not pre-selected, and not sent to the Solution Explorer |
| AC-11 | A new round for another user type | Step 6 opens | The note is empty; the earlier round's note stays with its own type |
| AC-12 | Steps 6 to 12 of a round with a chosen group | The PM looks at the step header | The user type chip is next to the title; a long name shows in full on hover |
| AC-13 | A session from before this change with Suspected pains and Solution in mind cards (failure case for old data) | It is opened, merged, or its tree shown | Its cards are still shown read-only under "Earlier format"; its existing suspected nodes keep their evidence and states; nothing is lost |
| AC-14 | A new session merged | The merge review runs | No `suspected` node and no stakeholder `idea` node is proposed |

## Notes

- **OST check.** This brings the tool closer to Torres, not further: opportunities only from user
  interviews; one target chosen from the tree with user evidence; solutions after the target.
  The note is the one remaining departure, and a small one: Torres has the product trio write
  down what it already believes; here it is the stakeholder's belief, written by the PM. It is
  kept to name the stakeholder's bias and their favourite solution in the open, so it can be
  compared and doesn't come back in disguise later. It is never evidence.
- **Step numbers: keep the stored ids (recommended).** Renumbering Block B 9–12 to 7–10 would
  move every stored step, card and suggestion (as migration 4 did) and change every test that
  names a step. Instead, steps 7 and 8 stay in `STEPS` marked `retired`: never offered, skipped in
  navigation, shown only for sessions that have cards there. The screen shows a display number
  (Block B reads Step 7 to 10), so the PM never sees a gap. Alternative, if the owner prefers
  stored ids to match the screen: a renumbering migration; more work and more risk, same result
  for the PM.
- **Storage.** New table `stakeholder_notes` (`round_session_id` primary key, `pains`, `solution`,
  `group_text` at the time of writing, `spelling` fields as in CHG-022, `updated_at`). Keyed by
  round so "Another user of this type" reads the same note. Not a card, so `buildInput`,
  `blockAInput`, the merge and every provider are untouched by construction (AC-07 tests that).
- **Existing data.** Old step 7/8 cards stay (tree evidence refers to card ids). Old `suspected`
  nodes stay with their states and the Simple view group "What stakeholders suspected" stays for
  them; with no new ones the group disappears in products that never had any. Prioritization
  keeps "Not heard from any user yet" for those old nodes.
- **Block A summary** (CHG-006b) is now written when leaving step 6; `LAST_BLOCK_A_STEP` already
  follows the first Block B step.
- **Tests**: engine (flow skips 7 and 8, note storage and round key, Change keeps the note, note
  absent from every provider input, merge proposes no suspected nodes, old sessions intact), UI
  (note hidden/shown at step 6, They don't know, chip in the header, tree box, Prioritization and
  Ideation context), eval (Block B questions unchanged in quality).
- **Checks before the PR**: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`.
- **Decided (owner OK 2026-11-11)**: display numbers, no renumbering migration; the user type
  chip only in the session's step header (not in Prioritization or Ideation).

### Implementation notes (2026-11-11)

- **Steps:** `StepDef.retired` marks steps 7 and 8; `ACTIVE_STEPS`, `nextActiveStep`,
  `previousActiveStep` and `displayNumber` live in `shared/steps.ts`; `LAST_BLOCK_A_STEP` is now
  User types, so the Block A summary is written on leaving step 6. A retired step shows in the
  session tree only when it has cards, labelled "earlier format"; its cards cannot be edited
  (UI and server).
- **Migration 23:** `stakeholder_notes` (one row per round session); sessions standing on step 7
  or 8 move to step 9 (those steps become skipped). Old cards stay, so old `suspected` nodes and
  stakeholder `idea` seeds keep their evidence.
- **Note:** `PUT /api/sessions/:id/note` (only the round's own session, once a group is chosen)
  and `GET /api/products/:id/stakeholder-notes` (`engine/stakeholder-notes.ts`). Spelling keys
  `note.pains` and `note.solution`. `SessionView` gains `note` and `userType` (the round's group,
  or the user type node set on a session with no round).
- **Prompt:** the Block A rules on pains and the Solution in mind step were removed; a named
  solution is not built on. The summary names the goal and the group to talk to first, never a
  pain or a solution. Eval scenarios for steps 7 and 8 were removed; the story and summary
  scenarios now end at step 6.
- **Tests:** `stakeholder-note.test.ts` (AC-01 to AC-14 at engine level, migration 23) and
  `web/stakeholder-note-ui.test.tsx` (AC-02 to AC-05, AC-08 to AC-10, AC-12). Tests that needed
  suspected pains or stakeholder ideas now add them as old data (`legacyCard`, `web/legacy-db.ts`).
- **Checked:** typecheck, all tests (540), build; in the app (simulated provider, throwaway data
  folder): step 6 chip beside the title and note saved, Next goes to Block B "Step 7 · Context and
  habits" with the chip and no note, the merged tree shows the note under its user type.
- **Eval, 2026-11-11, sonnet** (`npm run eval:guide`, all 63 scenarios): 60 pass. The mall
  summary scenario still required the old step 7 pain ("circl|space"); it now requires
  "interview" and forbids "circl", and passed 3 of 3 re-runs. Step 0 "nothing said yet" is
  flaky (the word "app" in a question; 2 of 3 re-runs pass). "CHG-006a AC-11 mall step 3"
  fails on `main` as well (3 of 3 with main's prompt): the paragraph no longer mentions the
  assumption, so it is not caused by this change.
