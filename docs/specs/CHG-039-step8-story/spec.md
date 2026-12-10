# Spec: CHG-039 | Step 8 "Story": the story interview, "Tell me about the last time…"

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
on branch `review-2026-11-12-specs`). Mockup: [mockups/step8-story.html](mockups/step8-story.html).

## Problem and goal

Step 8 (Persona) asks the user who they are and proposes a two-sentence persona. That is not how
a discovery interview finds opportunities: Torres' story-based interviewing asks for one specific,
recent past story, and a hypothetical ("Would you use an app that…?") gets polite yeses.

Goal: step 8 opens with "Tell me about the last time…", names a concrete past situation from the
round's context, helps the PM get a full story (what happened, step by step, frictions,
alternatives) and asks follow-ups only for what is missing.

## Scope

Includes:

1. **The open question always starts "Tell me about the last time…"** and names the concrete
   past situation from the round's context (product goal, chosen player, target segment), never
   the product or a solution. Fridge: "Tell me about the last time you found food you'd forgotten
   at the back of the fridge." Checked in code: the opening question starts with "Tell me about
   the last time"; otherwise the draft is invalid (retried once, then Retry).
2. **Proposed stories under it, as "If no answer"**, with the existing warning that saying them
   leads the user (CHG-029): **three to five stories**, distinct and together covering the
   segment (MECE), each **one natural paragraph in the first person**, as the user would tell it
   ("Last Thursday I got home tired and opened the fridge…"; owner, 2026-11-14, was the third
   person: a story the user takes as theirs keeps their "I", so its excerpts fit the board), not split into labelled parts, never restating the
   segment or the player. They replace the persona proposal.
3. **The four parts of a story** (the owner's interview guide): (1) **what happened**, a specific
   recent case; (2) **step by step**, what they did first, then next, with which tool or method;
   (3) **frictions**, where they improvised, lost time, got frustrated, something went wrong or
   they gave up; (4) **alternatives**, what else they tried before. Each proposed story returns,
   for each part, the words of the story that show it; **code checks** that each one is in the
   story text. Under each story, four chips, all green. A story missing a part, or not written in
   the first person (code check: "I", "my", "me" or the like as words), makes the draft invalid: redrafted
   once, then Retry.
4. **After the user's real answer** (a step 8 card), the **model judges which of the four parts
   the story told so far covers** (all step 8 cards together): four chips on the step, green or
   not. **The PM can click a chip to correct it** (green ↔ not), and their choice wins over the
   model's.
5. **Follow-up questions only for the missing parts**, shown under the chips as "Ask only what is
   missing", **worded by the model for this story** (owner, 2026-11-13), in the same judging call:
   one open question per missing part, about the moment the user told ("What did you do first
   when you opened it? And after that?", "Had you tried another way to keep track of what's in the
   fridge?"). Code checks: one question per missing part, each ends with "?", and the number
   guard. When the PM marks a chip by hand, its follow-up shows or goes; a follow-up the model did
   not write (a part the PM turned off) falls back to a plain one in code ("What did you do first?
   And after that?", "What was the hardest part of doing it that way?", "Had you tried another way
   before?", "When was that, and what happened?"). The PM ticks one and adds the user's answer
   like any question; the chips and follow-ups are judged again with the new card. The PM does not
   ask all of them.
6. **Unchanged:** "Who are you talking to?" (CHG-034) stays at the top of the step; only what the
   user reacted to becomes a card (a story they react to becomes a card with their reaction as
   its answer, CHG-029); translation (CHG-038) and the framework line (CHG-045) as today. Steps 9
   to 11 stay as they are until CHG-040 moves them to the trio.
7. **What reaches the product tree:** step 8 cards are context at the merge, as the persona was
   (CHG-029): the user's story, shown in the product tree, not an opportunity node. CHG-040 turns
   the story into the interview board.
8. **Eval** (run in the final batched eval, the owner's rule of 2026-11-13): step 8 scenarios
   check the opening ("Tell me about the last time", no product or solution named) and three or
   more first-person stories with all four parts; a judging scenario checks a real answer that
   covers what happened and frictions only.
9. **Docs:** PRD (CAP-02), the architecture overview and the framework line's step 8 text.

Does not include:

- Moving steps 9 to 11 to the trio, the interview board or the merge board (CHG-040).
- A persona: the two-sentence persona proposal goes.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 8 opens | Suggestions are ready | The open question starts "Tell me about the last time" and names a past situation; under it, as "If no answer" with the warning, three to five stories, each with four green chips |
| AC-02 | A draft whose open question does not start "Tell me about the last time" (failure case) | It is checked | It is retried once, then Retry |
| AC-03 | A draft with a story missing a part, or a part not found in its text, or a story not in the first person (failure case) | It is checked | It is retried once, then Retry |
| AC-04 | The PM adds the user's answer | The judgment comes back | Four chips on the step show which parts the story covers; each missing part offers a follow-up question worded for this story |
| AC-05 | The chips are shown | The PM clicks a chip | It flips (green ↔ not), stays as the PM set it, and its follow-up shows or goes accordingly |
| AC-06 | A follow-up is ticked and answered | The card is added | The chips are judged again with all step 8 cards; the PM's corrections stay |
| AC-07 | The judgment fails | — | The chips show as unknown with Retry; the PM can still mark them and ask any follow-up |
| AC-08 | The merge review of a session with step 8 cards | It is shown | The story cards are context, not opportunity nodes |

## Notes

- **Shape:** step 8 keeps the opening shape (a question, then proposals): `OPENING_RANGE` for
  Persona goes from 1–1 to 3–5. Each story carries `meta.parts` with four excerpts; the card keeps
  `meta.parts` as the four chips (`true`/`false`, plus who set each: model or PM).
- **Judging:** a new provider call `judgeStory`, receiving only the step 8 cards (questions and
  answers, CHG-032 neutral input) and returning the four parts as true/false and a follow-up
  question for each part it marks missing. One call per added step 8 card; a late result for a
  changed card is dropped.
- **Name of the step (owner, 2026-11-13):** "Story" ("Step 8 · Story"), since there is no persona
  any more. Stored id unchanged (15).
- **OST check:** closer to Torres (a real past story first, follow-ups to fill it). Proposing
  stories stays inside the CHG-029 departure, with the open question first and the warning as
  the safeguards; the framework line already says so.
- **Order:** after CHG-045; before CHG-040, which builds the interview board from these cards.
- **Open for the owner:** none known.
