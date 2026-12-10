# Spec: CHG-033 | Ecosystem and Segments: no ratings, the model's pick with its why

Status: `implemented` | Owner OK: `given 2026-11-12`.

Source: the owner, 2026-11-12, on the Ecosystem ratings in the MVP test. It changes what
[CHG-029](../CHG-029-product-sense-structure/spec.md) built for steps 6 and 7.

## Problem and goal

Steps 6 (Ecosystem) and 7 (Segments and target) show Reach, Impact and Fit (High, Medium or Low)
on every player and every cell. The model sets them with no definition of the three words, so the
labels look measured when they are guesses, and they change from run to run. CHG-029 meant them
only for the chosen player; the model rates every option. The step 7 grid also reaches 3×3 (nine
cells), more than a PM can weigh in a meeting, and nothing makes the two dimensions independent.

Neither source asks for this: the product-sense skill asks for one short reach, impact and
strategic fit rationale for the chosen segment, and Torres has no segmentation step at all.

Goal: steps 6 and 7 show the options as plain proposals, and the model says openly which one it
would pick and why, on five fixed criteria, with a "Why?" on every option. The PM decides.

## Scope

Includes:

1. **No ratings.** No Reach, Impact or Fit chips on players or segments, and no rating editor.
   The prompt no longer asks for them, and the schema drops `meta.rating`.
2. **Step 6, Ecosystem.** Three to five players as proposals, each with why it matters (as
   today), then one question on which player to serve first. The PM ticks one, or writes their
   own player and picks it.
3. **Step 7, Segments and target.**
   - **At most 2×3:** two dimensions that change needs (as today: job, stakes, expertise, workflow
     constraints, how often; never demographic). One dimension has two segments, the other two or
     three, so four or six proposals, one per combination, then one question on which segment to
     target first.
   - **Two different dimensions:** the prompt asks for two dimensions that are independent of each
     other (knowing someone's segment on one does not tell their segment on the other), and for
     segments on each dimension that are distinct and together cover the player (MECE, as the
     skill says).
   - **The PM always sees the dimensions:** above the cards, one line built in code from the
     cells: "Cut by: <dimension 1> × <dimension 2>". Each card names its segment on each dimension
     ("How they plan meals: improvises · Who they cook for: family"), then its name and its one-line
     reason. Cards keep the dimension order.
   - **The chosen segment** keeps its two dimensions and segments, so the target card and the
     round show which cut it came from.
   - **Tip:** "We cut the player on two dimensions. Pick one segment; the others wait for a later
     round." The tip itself does not name them; the line above the cards does.
4. **The model's pick (steps 6 and 7).** In the same call as the options, the model compares
   every option on five criteria, then picks one:
   - **Goal:** how much serving it moves the product goal and the business goal.
   - **Size:** how many of them there are, in words ("many", "a growing share"), never a number.
   - **Why us:** how well it fits the company's strength and stays inside the guardrail.
   - **Problem strength:** how often and how badly they feel the problem.
   - **Learn soon:** whether the team can find and interview them this week.
   It returns one line per criterion for **every** option, then its pick, a runner-up, and "Could
   be wrong if": what would make the pick wrong, as something to check.
   It reasons only from the session's cards as they are ([CHG-032](../CHG-032-neutral-model-input/spec.md)).
   No instruction ties a criterion to a particular card.
5. **On screen, nothing hidden:**
   - the picked card has a purple **Model's pick** chip and border; the runner-up has a grey
     **Runner-up** chip;
   - under the options, a box: "Model's pick: <option>", one line per criterion, "Could be wrong
     if", "Runner-up";
   - every option has a **Why?** link that opens and closes its five lines.
   Nothing is pre-ticked. If the PM picks another option, the chip stays where it was.
6. **It stays a suggestion.** The pick, the criteria lines and the runner-up never reach a card,
   the tree, a merge or a later prompt. Generated once per step, like any suggestion.
7. **Checks in code.** Step 6: three to five players. Step 7: two dimensions with different
   names, two segments on one and two or three on the other, every combination once (four or six
   cells), the same two dimension names on every cell. Whether the dimensions are independent
   cannot be checked in code; the owner reads it in the eval. Both: one line per criterion on every option; the pick and
   the runner-up are two different options of the step; the number guard runs on every line. An
   invalid draft is retried once, then the step shows Retry (unchanged).
8. **Simulated provider and eval.** The simulated provider returns the new shape. The fridge and
   mall scenarios for steps 6 and 7 check it and print each option's lines and the pick for the
   owner to read.
9. **Docs.** AGENTS.md (the CHG-029 rule on step 6 ratings and the step 7 grid), the CHG-029 spec
   (a note that CHG-033 changes steps 6 and 7), the architecture overview and the PRD.

Does not include:

- A separate reasoning model for the pick. If the picks read weak in the eval, that is a later
  change.
- Block B, and Block C's impact and effort comparison (C3).
- Old sessions: the product is in development and existing sessions will be deleted.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A session reaches step 6 | It is shown | Three to five players as proposals with their reason, no Reach, Impact or Fit, then the question |
| AC-02 | Step 6 | It is shown | One player has the Model's pick chip, another the Runner-up chip, and the box below shows the pick, the five lines, "Could be wrong if" and the runner-up |
| AC-03 | Step 6 or 7 | The PM clicks Why? on any option | Its five lines open; a second click closes them |
| AC-04 | Step 6 | The PM writes their own player and picks it | It is the chosen player; the Model's pick chip stays on the model's option |
| AC-05 | A session reaches step 7 | It is shown | "Cut by: <dimension 1> × <dimension 2>" above four or six segments as a list, each naming its segment on each dimension, its name and reason, no ratings, then the question; the tip says two dimensions without naming them |
| AC-06 | Step 7 | It is shown | The pick, runner-up, box and Why? work as in step 6 |
| AC-07 | Step 6 or 7 | It is shown | Nothing is pre-ticked |
| AC-08 | A draft with nine cells, two dimensions with the same name, a missing criterion line, a pick that is not one of the options, or a number not said (failure case) | It is checked | It is retried once, then the step shows Retry |
| AC-09 | The PM picks a segment and goes on | The next prompts are built | None includes the model's pick, criteria lines or runner-up |
| AC-10 | The eval scenarios for steps 6 and 7 | `npm run eval:guide` | They pass the code checks; the owner reads the options, lines and picks |

## Notes

- **Storage.** The criteria lines ride on each option's `meta` (`meta.criteria`); the pick, the
  runner-up and "Could be wrong if" are stored with the step's suggestions. The `meta.rating`
  field goes. No migration of old data.
- **Why fixed criteria.** With no definition, the model makes up its own each time. Size, Goal and
  Why us cover the skill's reach, impact and strategic fit; Problem strength and Learn soon are
  added, the second from OST (talk to the customers who drive the outcome, every week).
- **Cost.** Five lines for each of up to six options makes the step's answer longer; it takes a
  few seconds more to draft.
- **OST check.** Segmenting is not part of OST (stated in CHG-029). The pick is framed as who to
  interview first, and "Could be wrong if" turns it into something to check in the interviews.
  The decision stays the PM's: nothing is pre-ticked and the pick never reaches the tree.
- **Checked while building (AC-04):** step 6 kept the proposed players tickable after the PM
  wrote their own; `ownGroupChosen` now counts an own player at step 6 (and only the step's own
  cards).
- **Order:** after CHG-032, so the model reasons from neutral cards.
- **Open for the owner:** none known.

## How it was checked

- **Tests:** `tests/model-pick.test.ts` (AC-01, AC-02, AC-04, AC-05, AC-07, AC-08, AC-09: shape
  checks, no rating, 2×2 and 2×3, nine cells and the same dimension twice refused, a missing
  criterion line or pick refused, a number not said refused, the card and the next prompt hold
  none of the pick, an own player covers the others and the pick stays) and
  `tests/web/product-sense-ui.test.tsx` (AC-01 to AC-03, AC-05, AC-06 on screen: chips, box, Why?
  opens and closes, Cut by, each segment's dimensions, no table). 541 tests pass.
- **Eval (sonnet):** the four step 6 and 7 scenarios pass (fridge and mall). Fridge step 6 picks
  households ("could be wrong if families don't lose track of food"), runner-up grocers; step 7 is
  2×2 on how they decide what to cook × who manages the food, pick "shared households who
  improvise". Mall step 7 is 2×2 on how often they visit × why they come.
- **In the app (simulated):** step 6 and step 7 as in the mockup; the chosen player's card shows no
  rating. Found while checking: the criteria squeezed the option text; they now open on their own
  line under the option.
