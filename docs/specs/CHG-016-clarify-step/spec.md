# Spec: CHG-016 | Clarify the request: one or two ambiguities, each a question with its fallback

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's MVP test (2026-11-10) and the clarifying rules of
deanpeters/Product-Manager-Skills, `product-sense-interview-answer` ("Step 1: Clarify the
Prompt"; CC BY-NC-SA 4.0), reused as ideas only, in our own words.

## Problem and goal

Testing step 0 (Clarify the request) with "Design a fridge by Google" showed three problems:

1. The open question about the expected outcome sits in the same list as the readings, so it
   looks like one more reading. Its wording is unnatural ("What do you hope will exist or be
   decided once this design work is done?").
2. One reading ("a design or thinking exercise") looked like padding. The prompt does not ask
   for it; the model invented it to fill the list.
3. All readings sit on one axis (hardware, smart layer, app, exercise) and exclude each other.
   Once the stakeholder picks one, nothing is left to clarify, and combinations are impossible.
   The cause is the step purpose ("alternative readings of the request") plus the prompt rule
   "real alternatives that differ in substance".

The product-sense skill clarifies differently: ask only about the one or two ambiguities that
change the answer most, each as one question that carries its readings ("viewers, creators or
advertisers?"), and state an assumption to go on with when nobody answers.

Goal: step 0 shows one or two ambiguities, each on a different axis. Each ambiguity is one
question with its readings inside, followed by its fallback: the PM's assumption with a reason.
Below them, apart, one open question asks what "done" looks like, worded the way people talk.
A one-line tip under the step title reminds the PM to ask one or two, not more.

## Scope

Includes:

1. **Step contract** (`app/src/shared/steps.ts`, step 0 `purpose`, and a new optional `tip`):

   | Part | Content |
   | --- | --- |
   | Tip (one line, under the title) | "Ask one or two of these; for the rest, go on with your assumption." |
   | Paragraph | The intention behind the trigger, and the one or two things in it that could change the direction most |
   | Per ambiguity (one or two) | A question carrying the two or three most plausible readings, "or both" where it fits; then a proposal: the reading the PM would go on with if nobody answers (the fallback), and why |
   | Closing | One open question on what the stakeholder needs on the table to call this done, with generic deliverables as examples (a business case, a prototype, a clear recommendation) |

   Options come in this order: question, its fallback, (question, its fallback), closing
   question. That is three or five options, inside the existing three-to-six limit. The
   fallback is not a question: the tip counts only the questions.

   `tip` is an optional field of `StepDef`; only step 0 has one in this change.

2. **Block A prompt** (`GUIDE_STEP_SYSTEM_PROMPT` in `prompt.ts`), rules for clarifying:
   - Pick the ambiguities that change the answer most; usual axes are what kind of product or
     surface, who it is for, what the company's part is, time horizon, business model or
     constraints. Two ambiguities never sit on the same axis.
   - A reading is offered only if it would change the solution. Never add a reading to fill
     the list.
   - The readings go inside the question. The fallback follows its question and is worded as
     an assumption ("I'm assuming…"), never as a fact.
   - The "differ in substance" rule stays for options that answer the same thing (goals,
     groups, pains, solutions).

   Block B rules and every other Block A rule stay as they are. No invented number, quote,
   date, named place, internal fact or person. Generic deliverable examples are not facts.

3. **Layout of step 0** (`OptionsStep` in `Session.tsx`), top to bottom:
   - The tip, one line under the step title.
   - The paragraph to say, as today.
   - One group per ambiguity: the question, and under it, indented, its fallback marked
     "If no answer:" with its reason.
   - The closing question, visually apart below the groups.
   - Own question or statement, "You'll say", answer box, "Agreed", "Add answer" and "Add as my
     assumption", as today.

   Questions and fallbacks are both tickable and both can reach the tree: a question with the
   stakeholder's answer, a fallback as "my assumption" (or with the stakeholder's answer). The
   other Block A steps and Block B are unchanged.

4. **Check in code** (`checkGuideStep`, step 0 only): the options are one or two pairs (a
   question followed by a proposal), then exactly one question. Any other shape is rejected
   like any other invalid draft.

5. **Eval**: the two step 0 scenarios in `guide-scenarios.json` use the new shape; run
   `npm run eval:guide` and show the owner the step 0 output for both triggers.

6. **Docs**: update the step 0 row in the PRD capabilities and the architecture overview if
   they describe the options or `StepDef`.

Does not include:

- Splitting step 0 into two steps (decided 2026-11-10: one step).
- Separating questions from proposals in other Block A steps.
- Changes to any other step's purpose or options.
- Changing how cards are stored, merged or shown in the tree.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A new session with trigger "Design a fridge by Google" | Step 0 is generated | There are one or two ambiguities, each a question with its readings followed by a fallback with a reason, and one closing question on what "done" means |
| AC-02 | The step 0 draft | The owner reads the eval output | The ambiguities are on different axes (for example what is built and what Google's part is), and no reading is filler such as "a thinking exercise" |
| AC-03 | Step 0 is shown | The PM looks at it | The tip is one line under the title; each fallback is shown under its question, marked "If no answer:"; the closing question is apart below |
| AC-04 | A step 0 fallback is ticked | The stakeholder gives no answer and the PM clicks "Add as my assumption" | The card is added as "my assumption", as today |
| AC-05 | A step 0 question is ticked | The PM types the stakeholder's answer and clicks "Add answer" | The card is added with that answer, as today |
| AC-06 | A provider returns step 0 options in another shape (for example a fallback with no question before it, two closing questions, or three pairs) | The draft is checked | It is rejected as invalid, with a message, and the PM can retry |
| AC-07 | A step 0 draft with a number that was never said | It is checked | It is rejected by the number guard, as today |
| AC-08 | Any other Block A step, or a Block B step | It is shown | It has no tip and looks and behaves as before |

## Notes

- The closing question is ours, not the skill's: in a job interview there is no deliverable,
  but a real stakeholder has one in mind. Example wording: "Before we get into it: what do you
  need on the table to call this done? A business case, a prototype or a clear
  recommendation?"
- Pairing by order keeps the stored data and the provider schema as they are; the shape check
  makes the order reliable.
- Code checks the shape only; whether the ambiguities are on different axes is judged in the
  eval by the owner, since code cannot tell axes apart.
- Tests: `guide-step.test.ts` (AC-06, AC-07), `session-ui.test.tsx` (AC-03, AC-04, AC-05,
  AC-08); the simulated provider follows the new step 0 shape.
- Verification: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`.
