# Spec: CHG-020 | Rationale: four parts and one thesis

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's MVP test of step 3 (2026-11-10), with the Google fridge session.

## Problem and goal

Step 3 (Rationale) is the bridge between the business goal and the request: the company's bet,
the thesis that explains why this request should bring that goal. Later phases depend on it:
step 4 (Evidence) checks its claims, prioritization asks whether an opportunity fits "the
mission, the goal and the thesis", and the intent document uses it in "Why it matters".

Testing it showed:

1. There is no thesis. The step offers loose reasons as separate proposals; nothing brings the
   confirmed ones together into one statement, so the tree gets scattered reasons.
2. The parts are not fixed. The purpose lists them only as examples (why it matters to people,
   why now, what exists and its gap, why us); their order, count and coverage are up to the
   model, code checks nothing, and the screen does not say which part each reason covers.
3. The closing question makes no sense ("Which of these reasons is the one you would use to
   convince the board?"). The reasons are not alternatives: each is a part of the same
   argument, and the PM usually confirms all of them. The question appears because the purpose
   ends with "one question" and the Guide copies the "pick one" pattern of steps with
   alternatives.

Goal: step 3 always offers the same four parts, in order and labelled. The PM goes through them
with the stakeholder, ideally all four. Then, on request, the Guide writes one thesis line from
the confirmed cards only; the PM reads it back and adds it like any other option.

## Scope

Includes:

1. **Tip** (step 3): "Ideally go through all four parts; then write the thesis."
2. **Step 3 contract** (`steps.ts` purpose and `GUIDE_STEP_SYSTEM_PROMPT`):
   - Exactly four options, in this order, one per part: **why it matters to people**, **why
     now**, **what exists and its gap**, **why us** (this company's own strength).
   - Each part is a proposal with its reason, or a question when there is nothing grounded to
     propose (for example "What can you do here that others can't?" for an unknown company).
   - The parts are complementary, not alternatives: never compare or rank them, and no closing
     "which one" question. The rule "offer real alternatives" does not apply to this step.
3. **Shape check in code** (`checkGuideStep`, step 3): exactly four options; the guide returns a
   part label for each (`part`: `people`, `now`, `gap`, `us`), in that order. Any other shape is
   rejected and retried, as in steps 0 to 2. The number guard still applies.
4. **Screen**: each part shows its label in place of "proposal" ("why it matters", "why now",
   "what exists", "why us"). Any of them can be ticked; none covers another.
5. **The thesis, on demand.**
   - Under the four parts, a **Write the thesis** button, enabled once at least one step 3 part
     has a card.
   - New provider method `writeThesis(input)`: its input is the session trigger, the business
     goal card(s) of step 2 and the step 3 cards only (each with its proposal, answer and mark).
     It returns one line: "We believe [the request] will [the business goal], because [the
     confirmed parts]." An answer that disagrees with its proposal wins; a rejected part and a
     part without a card stay out; an assumption is worded as one. Checked in code: one line,
     under 400 characters, number guard. Whether a rejected or missing part was left out is a
     matter of meaning: the prompt requires it and the eval checks it, code cannot.
   - The thesis appears as one more option below the parts, tagged "thesis". The PM ticks it,
     reads it back, and adds it with the stakeholder's answer or as my assumption, as any
     option. Its card becomes the step's main rationale card in the tree, tagged "thesis".
   - When a step 3 card changes afterwards (added, edited, Change my pick), the thesis option
     shows "The parts changed since this was written" and a **Rewrite** button. It is never
     rewritten without the PM asking. A thesis card already added stays as it is (it can be
     edited, or changed with Change my pick).
   - On failure: an error under the button and **Try again**; the parts are untouched.
6. **Story and summary**: unchanged rules; the thesis card is a Block A card like any other.
7. Simulated provider, eval scenarios (step 3 shape for the fridge and the mall; thesis from
   confirmed parts, one with a rejected part), PRD and architecture overview.

Does not include:

- Step 4 (Evidence) asking about each part by name: a later change, after testing step 4.
- A separate node kind for the thesis in the product tree: it stays a `rationale` node.
- Editing a proposal's text before adding it: the stakeholder's words go in the answer, and a
  card can be edited after it is added (CHG-003).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 3 is generated | The draft is checked | It has exactly four options labelled people, now, gap, us, in that order, each a proposal with a reason or a question; there is no other question |
| AC-02 | A draft with three parts, five options, parts out of order, a repeated part, or a closing "which one" question | It is checked | It is rejected as invalid, and the PM can retry |
| AC-03 | Step 3 is shown | The PM looks at it | Each part shows its label; the tip reads "Ideally go through all four parts; then write the thesis."; Write the thesis is disabled |
| AC-04 | Two parts have cards | The PM ticks the other two | They can be ticked; nothing is covered |
| AC-05 | Some parts have cards | The PM clicks Write the thesis | A thesis option appears, tagged "thesis", built from those cards only |
| AC-06 | The "why now" card's answer rejects it | The thesis is written | The thesis says nothing about timing |
| AC-07 | The thesis option is shown | The PM ticks it and adds the stakeholder's "Agreed" | A card tagged "thesis" is added to step 3 in the tree |
| AC-08 | A thesis exists | A step 3 part card is edited or changed | The thesis option shows "The parts changed since this was written" and Rewrite; nothing is rewritten until the PM clicks it |
| AC-09 | `writeThesis` fails, or returns an empty or over-long line or a number never said | It is checked | No thesis is shown; an error and Try again appear; the parts are untouched |
| AC-10 | `writeThesis` is called | Its input is inspected | It holds only the trigger, the step 2 goal card and the step 3 cards |
| AC-11 | A session whose step 3 was generated before this change | Step 3 is shown | It looks as before; Write the thesis is still offered once a step 3 card exists |

## Notes

- Storage: suggestions get an optional `part` (`people`, `now`, `gap`, `us`, `thesis`); the
  thesis is stored as an extra step 3 suggestion with a `stale` flag. Cards keep the suggestion's
  part as their tag source for the "thesis" label.
- `writeThesis` follows the `tellStory` pattern (own prompt and schema, checked in code,
  simulated template from the cards).
- Migration 20: `suggestions.part`, `suggestions.stale`, `cards.part`. The thesis is the step's
  last option (`part = 'thesis'`); a rewrite reuses it. The tick and Change endpoints accept
  indexes up to 7 (four parts, older steps with up to six options, plus the thesis).
- The thesis input leaves out step 2's limits (the guardrail and the money or timing question).
- Eval: kind "thesis" in `eval-guide.ts`; two thesis scenarios (all parts confirmed; "why now"
  rejected) and one step 3 shape scenario.
- Tests: `rationale.test.ts` (AC-01, AC-02, AC-04 to AC-11), `web/rationale-ui.test.tsx` (AC-03,
  AC-05, AC-07 to AC-09).
- Verification: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`, showing
  the owner the step 3 parts and theses for both scenarios.

## Amendment (2026-11-11): a question part always brings its fallback

Owner test: the Guide sent "why now" as a question with nothing to keep as "my assumption" when
the stakeholder has no answer. A part may stay a question, but always with a proposal.

- A part is either one proposal, or a question followed by its fallback: a proposal of the same
  part worded as an assumption ("I'm assuming…"), with its reason. So step 3 has four to eight
  options, grouped by part, in the order people, now, gap, us (checked in code by
  `rationaleShape`).
- The prompt prefers a proposal: a question only when the part depends on facts that cannot be
  reasoned from the request, the cards or public knowledge (typically "why us" for an unknown
  company).
- On screen the fallback sits indented under its question, marked "If no answer:", as in steps
  0 and 1. Once the question or its fallback has a card, the other is covered; "Change" frees it.
- The fallback card keeps its question (CHG-018) and both carry the part's label in the tree.
- The thesis is unchanged: it is written from whichever cards the parts have.

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-12 | A step 3 draft whose question part has no fallback, or a fallback of another part | It is checked | It is rejected as invalid |
| AC-13 | A question part with its fallback | The PM adds the fallback as my assumption | The card shows the question, "My assumption: …" and the part's label; the question is covered |
