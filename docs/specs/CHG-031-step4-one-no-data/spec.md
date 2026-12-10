# Spec: CHG-031 | Evidence today: one "no data" option for the whole step

Status: `implemented` | Owner OK: `given 2026-11-12`.

Source: the owner's MVP test of step 4 (noted 2026-11-11, raised again 2026-11-12). It changes
what [CHG-023](../CHG-023-evidence-fallbacks/spec.md) and PR #46 ("No data on any of these")
built.

## Problem and goal

Step 4 (Evidence today) asks, for one to three claims, what backs each. Since CHG-023, every
question has its own fallback, "I'm assuming there's no data yet on X", so the screen shows up to
three near-identical "no data yet" options. PR #46 added a button that turns all of them into
cards at once. The owner wants **one** option for the whole step that says there is no data on
any of them, not one per claim.

Goal: step 4 shows the short questions, then a single option, "No data on any of these yet: they
are beliefs to check." Choosing it makes one card. A claim the stakeholder does back with data is
answered under its own question and left out of that card.

## Scope

Includes:

1. **Step 4 shape:**
   - **Questions:** one to three short spoken questions, one per claim, as today (about 15
     words, naming the claim in a few words, never the old "Is the claim that… or is it an
     opinion?" formula). Each carries a short label of its claim (a few words, for example
     "food waste at home"). No fallback under any question.
   - **One closing option:** a proposal, "No data on any of these yet: they are beliefs to
     check", with its reason. It is built in code, not by the model.
2. **What the option records.** The PM ticks it and records the stakeholder's answer as usual
   ("Agreed", or "Right, nothing yet", or a correction). It is a shortcut: the stakeholder still
   confirms it. There is no "Add as my assumption" ([CHG-032](../CHG-032-neutral-model-input/spec.md)
   removes it).
   - **One card.** Its text names the claims still open: "No data yet on: food waste at home;
     typing in what they have. They are beliefs to check."
   - **Open claims:** a claim whose question already has a card is left out of that text.
   - **Nothing open:** once every question has a card, the option is shown as covered and
     cannot be ticked.
3. **The tip** (step 4): "Ask what backs each claim; if there's nothing, keep them as beliefs to
   check in one go."
4. **The "No data on any of these" button (#46) is removed.** The single option replaces it.
5. **Shape check in code** (`checkGuideStep`, step 4): one to three questions, each with a claim
   label, each at most 120 characters; no proposal from the model. An invalid draft is retried
   once, then the step shows Retry (unchanged).
6. **Prompt** (`GUIDE_STEP_SYSTEM_PROMPT`, step 4): only the questions and their claim labels;
   the fallback lines go. **Simulated provider:** the same shape.
7. **Eval:** the fridge and mall step 4 scenarios check the new shape and print the questions,
   their claim labels and the single option.
8. **Docs:** architecture overview and PRD (CAP-02).

Does not include:

- Splitting the single card into one assumption per claim. Assumptions (CHG-011) offers the
  card as one strategy assumption ([CHG-032](../CHG-032-neutral-model-input/spec.md)); the team
  can split or reword it there.
- Keeping old sessions working: the product is in development and existing sessions will be
  deleted.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A session reaches step 4 | Its options are drafted | One to three short questions are shown with no fallback under any of them, then one option: "No data on any of these yet: they are beliefs to check" |
| AC-02 | No question has a card yet | The PM ticks the single option and adds the stakeholder's answer ("Agreed") | One card is made; its text names every claim; its answer is the stakeholder's |
| AC-03 | One question was answered with data | The PM adds the single option | The card names only the claims still open |
| AC-04 | Every question has a card | The step is shown | The single option shows as covered and cannot be ticked |
| AC-05 | Step 4 | It is shown | There is no "No data on any of these" button |
| AC-06 | A draft with a proposal, more than three questions or a question with no claim label (failure case) | It is checked | It is retried once, then the step shows Retry |
| AC-07 | The step 4 eval scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the questions, labels and the single option |

## Notes

- **Why the option is built in code.** Its text depends on which claims are still open when the
  PM adds it, so code builds it from the claim labels of the questions with no card yet. The model
  writes only the questions and their labels; nothing is invented.
- **Storage:** no migration. The claim label rides on the question's suggestion as `meta.claim`
  (the CHG-029 `meta` column); the single option is a stored proposal with `meta.noData`.
- **OST check:** unchanged. Claims with no data stay visible as beliefs to check, and they reach
  Assumptions and Map as one assumption instead of several (offered there by CHG-032).
- **Order:** CHG-031 is built before CHG-032, which makes Assumptions offer this card.
- **Open for the owner:** none known.

## How it was checked

- **Tests:** `tests/evidence.test.ts` (AC-01 to AC-04, AC-06: shape check, the option built in
  code, the card naming the open claims, a claim answered with data left out, the option covered
  once every question has a card) and `tests/web/evidence-ui.test.tsx` (AC-01, AC-02, AC-05 on
  screen). The old button's tests are removed with it.
- **Eval (sonnet):** both step 4 scenarios pass (fridge and mall): three short questions each, each
  with a distinct claim label, no proposals.
- **In the app (simulated):** step 4 shows two questions and the single option; ticking it,
  "You'll say" reads "No data yet on: the problem itself; how often it happens. They are beliefs to
  check."
