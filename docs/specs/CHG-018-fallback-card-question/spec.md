# Spec: CHG-018 | A fallback card keeps the question it answers

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's MVP test (2026-11-10), after [CHG-016](../CHG-016-clarify-step/spec.md)
and [CHG-017](../CHG-017-mission-step/spec.md).

## Problem and goal

In steps 0 and 1 an option can be a fallback: the reading the PM goes on with if the question
gets no answer. When the PM adds a fallback as "my assumption", the card stores the fallback as
what was said ("Said: I'm assuming we mean both…") with an empty answer. The question it
answers is lost. The tree reads as if the PM had said a sentence out of nowhere, instead of
"we asked this, and with no answer I'm going on with that".

The owner asked for the assumption to sit where the answer goes, under the unchanged question.
Moving it into `answer` would break the rule that keeps assumptions apart from what people said:
the mark is derived in code ("a proposal with an empty answer is the PM's assumption"), and a
filled answer would make it read as the stakeholder's words in the story, the summary, the merge
and the evidence (option A, rejected 2026-11-10).

Goal: a card made from a fallback also keeps its question. The tree shows the question as asked,
then the fallback in the answer's place, labelled "My assumption". The stored answer stays
empty, so the mark and everything downstream are unchanged.

## Scope

Includes:

1. **Data.** Cards get an optional `question`: the question of the question-with-fallbacks group
   the card's option belongs to. Set only when a card is added from a fallback option (steps 0
   and 1, read with `fallbackShape`), both with "Add as my assumption" and with "Add answer".
   Null for every other card (questions, own statements, other steps, Block B).
2. **Migration 18.** Adds the nullable column. Existing step 0 and step 1 cards made from a
   fallback get their question filled from the stored suggestions of their session and step,
   when the group can be read; otherwise it stays null.
3. **Session tree and merge review**, for a card with a question:

   | Card | Shown |
   | --- | --- |
   | Fallback added as my assumption | "Asked: *question*", then "My assumption: *fallback*", tag "my assumption" |
   | Fallback with the stakeholder's answer | "Asked: *question*", then "Proposed: *fallback*", then the answer as said |

   A card with no question looks as today.
4. **Editing** (CHG-003): the edit form changes the fallback text and the answer, as today. The
   question is shown above the form and is not editable.

Does not include:

- Changing how the mark is derived, or storing the assumption in `answer` (option A).
- What any provider receives (story, summary, guide, merge, later steps): their input is
  unchanged.
- Product tree nodes and evidence: a merged node keeps today's text.
- Fallback groups in other steps (only steps 0 and 1 have them).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 0, a fallback is ticked, no answer | The PM clicks "Add as my assumption" | The card shows "Asked: *its question*" and "My assumption: *the fallback*", tagged "my assumption"; its stored answer is empty |
| AC-02 | Step 1, a mission is ticked and the stakeholder answers "Agreed" | The PM clicks "Add answer" | The card shows the mission question, "Proposed: *the mission*" and "Agreed"; it counts as answered |
| AC-03 | A question, an own statement, or an option of step 2 | It is added | The card has no question and looks as today |
| AC-04 | A session from before this change with a fallback assumption card in step 0 | The app starts (migration 18) | The card now shows its question; a card whose group cannot be read stays as today |
| AC-05 | A fallback assumption card | Its session is closed and merged | The merge review shows the question above the assumption; the node, its evidence and the Scribe's input are as before |
| AC-06 | A fallback assumption card | The story, summary or next step is generated | The provider input is the same as before this change |
| AC-07 | A fallback assumption card | The PM edits it | The question is shown and cannot be edited; the edited fallback stays an assumption |

## Notes

- Storage: `cards.question TEXT NULL`; `Card.question: string | null`. The engine sets it in
  `addAnswer` and `addAssumption` from the group of the option being asked
  (`fallbackShape(step, suggestions, "hypothesis")`).
- Migrations can now carry a `run(db)` step after their SQL, in the same transaction; migration
  18 uses it for the backfill (`backfillFallbackQuestions`).
- Migration backfill: for each step 0/1 card with `source = 'suggestion'` and `kind =
  'proposal'`, find the stored suggestion with the same text in that session and step, and take
  its group's question (step 0: the question just before it; step 1: the first option). Done in
  code inside the migration, in the same transaction as the column.
- Product rule unchanged: assumptions are still proposals with an empty answer; nothing reads
  `question` as something a person said.
- Tests: `fallback-question.test.ts` (AC-01 to AC-04, AC-06, AC-07), `web/clarify-ui`,
  `web/mission-ui`, `web/block-a-ui` (AC-01, AC-02, AC-07 on screen), `web/merge-ui` (AC-05).
- Verification: `npm run typecheck`, `npm test`, `npm run build`. No prompt change, so no
  `eval:guide`.
