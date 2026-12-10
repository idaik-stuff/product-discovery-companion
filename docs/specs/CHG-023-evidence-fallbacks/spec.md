# Spec: CHG-023 | Evidence today: short questions, each with a "no evidence yet" fallback

Status: `implemented` | Owner OK: `given 2026-11-11`.

Source: the owner's MVP test of step 4 (2026-11-11).

## Problem and goal

Step 4 (Evidence today) asks, for up to three claims made earlier, whether each is backed by data
or is an opinion. Testing it showed:

1. The questions are long and read like a form, not like something said out loud: "Is the claim
   that many households throw away forgotten food and struggle to decide what to cook and buy
   backed by data, such as research or customer feedback, or is it an opinion?" The whole claim
   is repeated, then a fixed formula is added.
2. There is no fallback. Often the honest answer is "we have no data", or the stakeholder does
   not answer; today the PM can only type that as an answer. The step is "questions only, never
   a proposal" (enforced in code), so there is nothing to keep as "my assumption".

Goal: each claim is one short, spoken question, followed by its fallback, "No data yet: it's a
belief to check", that the PM can keep as their assumption when there is no evidence, the same
question-with-fallback pattern as steps 0, 1 and 3.

## Scope

Includes:

1. **Tip** (step 4): "Ask what backs each claim; if there's nothing, keep it as a belief to check."
2. **Step 4 contract** (`steps.ts` purpose and `GUIDE_STEP_SYSTEM_PROMPT`):
   - One to three claims, the ones the argument leans on most (from the thesis or the Rationale
     parts first). For each: a question, then its fallback.
   - **The question:** conversational and short, at most about 15 words. It names the claim in a
     few words, never repeats it whole, and asks what backs it. Examples: "Do you have data on
     households throwing food away, or is it a hunch?", "Have you seen people give up on typing
     in what they have?", "Has anyone tested whether the camera can tell what's inside?"
   - **The fallback:** a proposal of the same claim, worded as an assumption: "I'm assuming
     there's no data on this yet: it's a belief we'll need to check." With its reason.
   - No other options.
3. **Shape check in code** (`checkGuideStep`, step 4): one to three pairs, each a question
   followed by a proposal; questions at most 120 characters. Any other shape is rejected and
   retried. The old rule "questions only" is replaced.
4. **Screen and lock:** as in steps 0, 1 and 3: the fallback indented under its question, marked
   "If no answer:"; once the question or its fallback has a card, the other is covered; Change
   frees it. The fallback card keeps its question (CHG-018), so the tree reads "Asked: Do you
   have data on…? / My assumption: no data yet…".
5. Simulated provider and eval scenarios for step 4 (fridge and mall); run `npm run eval:guide`
   and show the owner the step 4 questions.

Does not include:

- Tying each question to a labelled Rationale part (a later change if wanted).
- Changing how evidence cards are merged: they stay `rationale` nodes, an assumption card
  marked "my assumption".

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 4 is generated | The draft is checked | It has one to three pairs, each a short question followed by a "no data yet" fallback |
| AC-02 | A draft with a question over 120 characters, a question without its fallback, a fallback first, or four pairs | It is checked | It is rejected as invalid, and the PM can retry |
| AC-03 | Step 4 is shown | The PM looks at it | Each fallback sits under its question, marked "If no answer:"; the tip reads as above |
| AC-04 | The stakeholder has no evidence | The PM ticks the fallback and clicks "Add as my assumption" | The card shows the question and "My assumption: …"; the question is covered |
| AC-05 | The stakeholder names a source | The PM ticks the question and adds the answer | The card holds the question and the answer; the fallback is covered |
| AC-06 | A session whose step 4 was generated before this change | Step 4 is shown | It looks and behaves as before |

## Notes

- `evidenceShape` (or a generalised pairs reader shared with step 0) in `steps.ts`;
  `fallbackShape` and `settledOptions` cover step 4.
- Eval: forbidden phrases in step 4 questions: "backed by data, such as", "or is it an opinion",
  "Is the claim that". Owner reviews the wording by hand.
- Step 4 may have two options (one pair); the guide schema's `minItems` is 2 and code holds other
  steps to three. Each fallback names its claim in a few words, so no two read the same (the
  existing "repeated options" check would reject identical ones).
- Tests: `evidence.test.ts` (AC-01, AC-02, AC-04 to AC-06), `web/evidence-ui.test.tsx` (AC-03).
- Verification: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`.
