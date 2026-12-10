# Spec: CHG-003 | Card editing, review flags and "Coming up"

Status: `implemented` | Owner OK: `idaik-stuff`, 2026-11-09.

The "Coming up" part (AC-07 to AC-10) was removed by
[CHG-021](../CHG-021-remove-coming-up/spec.md): suggestions are made only when a step opens.

## Problem and goal

During a live interview the PM sometimes types an answer wrong, or the person corrects
themselves later. Today a card can't be changed, and later questions may rest on the wrong
answer. The PM also can't see where the conversation is heading. Goal: the PM can fix any
card, sees which later cards may no longer hold, gets suggestions that follow the fix, and
sees a preview of what's coming. This completes the MVP's features (design document:
"Session tree → Going back", "Question engine → Coming up").

## Scope

Includes:

- **Edit a card:** a pencil on every card opens it; the PM can change the answer and the
  "Asked" text, then Save or Cancel.
- **Review flags:** when a card's answer changes, every card in a later step is flagged
  "check: earlier answer changed". Cards are never deleted or changed automatically. The PM
  clears a flag with "Still fine", or by editing that card.
- **Recalculation:** suggestions that haven't been used yet, in later steps and in the
  current step, are generated again from the corrected answers. Suggestions already used for
  a card are kept (the card holds the question actually asked).
- **Coming up:** under the question area, the first suggested question of each of the next
  two steps, with the step name. It updates after each added answer and after an edit.

Does not include: undo history or versions of a card; deleting cards; editing the trigger or
the person; clarification and mirroring follow-ups; pain/need/desire suggestions; merge into
a product tree.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A card exists | The PM opens it with the pencil, changes the answer and saves | The tree shows the new answer; the card is marked "edited" |
| AC-02 | A card is open for editing | The PM presses Cancel, or saves with no change | Nothing changes and no flags appear |
| AC-03 | Cards exist in steps 1, 3 and 4 | The PM changes the answer of the step 1 card | The cards in steps 3 and 4 are flagged "check: earlier answer changed"; the step 1 card and any other step 1 cards are not; no card is deleted |
| AC-04 | A card is flagged | The PM presses "Still fine", or edits that card | The flag disappears; editing it also flags the cards after it |
| AC-05 | Steps after the edited one have suggestions, some used for cards and some not | The PM saves a changed answer | Steps with no used suggestion get three new ones built from the corrected answer; steps with a used suggestion keep theirs |
| AC-06 | The current step has suggestions, none used, two ticked | An earlier answer is changed | The current step gets three new suggestions and the ticks are cleared, with a short note saying why |
| AC-07 | The PM is at step 3 | Coming up is shown | It shows the first suggestion for step 4 and for step 5, with their names; at step 7 it shows only step 8; at step 8 or after the end it is hidden |
| AC-08 | Coming up is shown | The PM adds an answer, or edits a card | Coming up is regenerated from the new answers |
| AC-09 | The PM reaches a step that Coming up previewed | The step opens | Its first suggestion is the previewed question, and its three suggestions appear without a new wait if they were already prepared |
| AC-10 | Failure: the provider fails while preparing Coming up or recalculating | — | Coming up shows "Preview unavailable"; the edit is saved; the session keeps working, with Retry where suggestions are missing |
| AC-11 | Edits and flags exist | The app is closed and reopened | Edited answers, "edited" marks and flags are as they were |
| AC-12 | A card is open for editing | The PM saves an empty answer | It is rejected with a message; the card is unchanged |

## Notes

- **Fixed suggestions (CHG-002 R2) still hold for steps the PM has reached.** Suggestions
  prepared ahead for Coming up may be replaced until the PM reaches that step; once reached,
  they stay fixed unless an earlier answer is edited and none of them was used (AC-05, AC-06).
- **Speed bonus:** preparing the next two steps in the background means a step usually opens
  with its suggestions ready, which hides most of the ~8 s Claude Code delay.
- **Cost:** with Claude Code, each added answer or edit can trigger up to two background
  calls (the next two steps), counting against the Claude plan. Calls for the same session
  are queued, and an outdated background call's result is discarded.
- **Data:** cards gain an "edited" time and a flag; prepared suggestions are marked as such.
  This needs schema migration v2 (additive; existing sessions keep working).
- **Privacy rules unchanged:** a provider still receives only the current session.
- Decided (owner, 2026-11-09): only a changed answer flags later cards and recalculates;
  editing only the "Asked" text does not.
- Decided while building: an outdated preview is removed while its replacement is prepared,
  so Coming up shows "Preparing…" or "Preview unavailable" rather than a question built from
  old answers. Steps cleared by an edit get new suggestions when the PM reaches them, or
  earlier if they are one of the next two steps.
- Added `DC_PORT` to run a second instance (for example a test server) next to the PM's app.

### Verification (2026-11-09)

- `npm run typecheck`, `npm test` (70 tests: engine, storage incl. v1→v2 upgrade, API incl.
  restart with edits and flags, UI), `npm run build`: passed. Every AC has an automated test.
- Real app in the browser: edit a card → "edited", the later card flagged, "Suggestions
  updated" notice, Coming up for the next two steps; "Still fine" cleared the flag.
- Real Claude Code (haiku): step suggestions took ~8–9 s; the next step, prepared in the
  background, opened in 0 s. A superseded preparation was discarded (`outcome: discarded`).
- Cost observed: one answer triggers up to two background calls, as expected.
