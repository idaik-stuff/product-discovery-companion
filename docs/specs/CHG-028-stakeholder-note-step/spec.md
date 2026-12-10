# Spec: CHG-028 | The stakeholder's note as its own step, one paragraph

Status: `approved` | Owner OK: `given 2026-11-11`.

Source: MVP test with the owner (2026-11-11), after CHG-026. It changes how the stakeholder's note
of [CHG-026](../CHG-026-stakeholder-note/spec.md) is asked and kept; everything else in CHG-026
stays.

## Problem and goal

CHG-026 put the stakeholder's note at the end of step 6 (User types), as two fields (pains they
believe in, solution they have in mind). The owner asked for one paragraph, and wants it as a
step of its own: step 6 is for choosing the group, and the note is a separate moment of the
conversation. It is only a visual reference for later, never options, never assumptions, never
evidence.

Goal: Block A ends with **step 7, What the stakeholder thinks (note)**: one line to say, one text
box for a single paragraph (what they think is going on for that group, and how they would solve
it), and Next. If they are not clear, the PM leaves it empty and moves on.

## Scope

Includes:

1. **Step 7, "What the stakeholder thinks (note)"**, the last Block A step, after User types.
   - Next to the title, the chip with the round's user type (CHG-026).
   - The line to say: "Before we talk to [group]: what do you think is going on for them, and how
     would you solve it?" Fixed text, no model call.
   - One text box, one paragraph. Spell-checked while typing and on save (CHG-022), with the
     grammar suggestion when CHG-027 is in.
   - Only Previous and Next. No options, no Guide call, no Add answer, no Add as my assumption,
     no cards. An empty box keeps nothing; the step is simply passed.
   - The box is saved as the PM types, or on Next (see Notes); it can be changed later in the same
     session by going back to step 7.
   - With no user type chosen at step 6, the step says "Choose a user type at step 6 first" and
     the box is not shown; Next still works.
2. **Step 6 goes back to choosing the group only.** The note box at its end is removed.
3. **Block B is numbered 8 to 11 on screen** (Context and habits, Journey moments, Current
   alternatives, Opportunities).
4. **The Block A summary** (CHG-006b) is written when the PM leaves step 7, the new end of Block A.
   It never receives the note (unchanged rule).
5. **Where the note shows** (unchanged places, now one paragraph): a grey box under its user type
   in the product tree, collapsed in Prioritization ("What the stakeholder believed"), and as
   context in Ideation ("The stakeholder had in mind"). Always labelled "a belief, not evidence";
   never in Block B, a merge, the tree's nodes or any model.
6. **One note per round** (unchanged): a new round starts with an empty note; "Another user of
   this type" does not ask it again.
7. **Existing data.**
   - Notes saved with two fields become one paragraph: the pains, then the solution, as written.
     A note closed with "They don't know" becomes an empty note.
   - Sessions with cards from the retired Suspected pains step keep showing them read-only, under
     "Earlier format: Suspected pains", apart from the new step 7.

Does not include:

- Any model call for this step, any options or suggestions.
- Matching the note against users' words (unchanged: the PM compares by eye).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A stakeholder session | The PM moves on from User types | Step 7 "What the stakeholder thinks (note)" opens, with the group's chip, the line to say and one text box; no options, no Add answer, no Add as my assumption |
| AC-02 | Step 7 | It opens | No provider call is made for it |
| AC-03 | Step 7 with a paragraph typed | The PM clicks Next | The paragraph is kept as the round's note; Block B opens as step 8 |
| AC-04 | Step 7 with the box empty | The PM clicks Next | Nothing is kept; Block B opens; no note shows anywhere |
| AC-05 | A note was kept | The PM goes back to step 7 and changes it | The new text replaces it and is spell-checked |
| AC-06 | No user type chosen at step 6 | Step 7 opens | It says to choose a user type first and shows no box; Next works |
| AC-07 | Step 6 | The PM chooses a group | No note box shows at step 6 |
| AC-08 | The PM leaves step 7 | Block A has cards | The Block A summary is written once, without the note |
| AC-09 | A round with a note | The product tree, Prioritization and Ideation are opened | Each shows the one paragraph as a belief, as in CHG-026 |
| AC-10 | A note saved with two fields before this change (failure case for old data) | The migration runs | It becomes one paragraph (pains, then solution); a "They don't know" note becomes empty |
| AC-11 | A session with cards from the retired Suspected pains step | It is opened | Those cards show read-only under "Earlier format: Suspected pains", not under the new step 7 |
| AC-12 | Any provider input (steps, story, summary, Block B, merge) | It is built | The note is not in it |

## Notes

- **Stored step id.** The new step takes the stored id 7, which CHG-026 retired: no Block B step
  moves, and `displayNumber` already numbers the flow (Block B becomes 8 to 11). Step 8 (Solution
  in mind) stays retired. Old Suspected pains cards (step 7, from before CHG-026) are recognised
  as cards, since the new step makes none, and are shown apart as "Earlier format".
- **Step mode.** A third step mode, `note`, next to `options` and `questions`: no suggestions are
  generated or stored for it, and `ensureSuggestions` returns at once.
- **Saving.** The box saves on blur and on Next (`PUT /api/sessions/:id/note` with `{ text }`),
  so nothing is lost if the PM moves on; a save that does not change the text does nothing.
- **Storage.** `stakeholder_notes` gains `text` (one paragraph); a migration fills it from
  `pains` and `solution` (joined with a blank line when both are there) and drops those columns and
  `unknown`. Spelling key `note.text` replaces `note.pains` and `note.solution`; existing fixes on
  the old keys are dropped.
- **OST check.** Unchanged from CHG-026: the stakeholder's belief is named in the open and kept
  apart from evidence; opportunities still come only from users.
- Tests: engine (flow 6 → 7 → 9, no provider call at 7, note kept / empty / changed, summary on
  leaving 7, migration of old notes, old step 7 cards apart), UI (step 7 screen, chip, step 6
  without the box, Block B numbered 8 to 11, the note's places).
- Checks: `npm run typecheck`, `npm test`, `npm run build`. No Guide prompt change, so no eval run
  is needed beyond the existing summary scenarios (the summary prompt is unchanged).

### Implementation notes (2026-11-11)

- **Built on CHG-027** (#44): it needs that branch's migration 24, so this one takes migration 25
  and should be merged after #44. The grammar suggestion (CHG-027) works on the note through the
  key `note.text`.
- **Step 7:** `StepDef.mode` `note`, `NOTE_STEP = 7`, `LAST_BLOCK_A_STEP = NOTE_STEP`. The engine
  makes no suggestions for it (`ensureSuggestions` returns at once) and refuses ticks, answers
  and assumptions there. Old Suspected pains cards (stored step 7) stay read-only (UI and server)
  and show under "Suspected pains · earlier format" in the session tree.
- **Screen:** `NoteStep` in `Session.tsx`: header with the chip, the line to say, one box, and
  Previous / Next (no Skip). The box saves on leaving it and on Next; Next stays clickable while
  that save runs (actions run in click order) and is guarded against a double click. The session
  tree shows the paragraph under step 7 as a reference.
- **Migration 25:** `stakeholder_notes.text` filled from `pains` and `solution` (a blank line
  between them when both are there; empty for "they don't know"), then those columns and
  `unknown` dropped; spelling fixes and grammar suggestions on the old keys removed.
- **Tests:** `stakeholder-note.test.ts` (flow, no model call, the paragraph, summary on leaving
  step 7, isolation, migrations 23 and 25) and `web/stakeholder-note-ui.test.tsx` (AC-01 and
  AC-03 to AC-07, the three places); flow tests updated for Block B as 8 to 11.
- **Checked:** typecheck, all tests (583), build. A few screen tests time out only when the whole
  suite runs under load; they pass on their own and on a re-run.
- **In the app** (simulated provider, throwaway data folder): step 7 shows the line to say, one
  box and Previous / Next; the typed paragraph was kept on Next, Block B opened as "Step 8 · Context
  and habits" with the chip, and the session tree shows the note under step 7. With the longer step
  7 title the chip was squeezed to its icon, so it now keeps a readable width and goes under the
  title when there is no room beside it.
