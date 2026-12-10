# Spec: CHG-029 | Segmentation, persona and pain points as in the product-sense skill

Status: `implemented` | Owner OK: `given 2026-11-11`.

Changed by [CHG-033](../CHG-033-model-pick-ecosystem-segments/spec.md): steps 6 and 7 have no
ratings; the model shows its pick with five criteria, and step 7 is at most 2×3, as a list.

Source: the owner's MVP test (2026-11-11). From step 8 on the flow does not work: Block B is
three loose questions per step, with no frame and no choice at the end. The owner wants the exact
structure and logic of deanpeters/Product-Manager-Skills, `product-sense-interview-answer`
(Step 4, Segment the market and pick a target; Step 5, Map pain points and prioritize one; its
`template.md`), copied as it is. What the skill makes up becomes the Guide's proposals.

License: that repo is CC BY-NC-SA 4.0. The text adapted from it keeps that license (attribution,
non-commercial, share alike): see [CREDITS.md](../../../CREDITS.md).

## Problem and goal

Today the flow after the product goal is:

- step 6 User types: candidate groups and one pick;
- step 7: the stakeholder's note;
- steps 8 to 11 (Block B): Context and habits, Journey moments, Current alternatives and
  Opportunities, each made of open questions.

Nothing builds from one step to the next. The PM never sees the ecosystem, the dimensions that
change needs, a persona, the journey or why one pain beats the others.

The skill's answer works because:

- every phase ends in one explicit choice with its reason;
- every phase uses a fixed frame (ecosystem players, two dimensions, reach / impact / strategic
  fit, a persona with no pains, 4–6 journey stages, pains lettered by stage, frequency ×
  severity);
- each phase feeds the next one.

Goal: the flow follows the skill, split between the two people who can answer:

- **Block A, with the stakeholder:** segmentation (skill Step 4, except the persona).
- **Block B, with a user of the chosen segment:** the persona, then pain points (the end of
  skill Step 4, then Step 5).
- **Solutions** (skill Step 6) are the trio's work, from the tree. They belong to Block C, in a
  later spec.

The picture: if this were a room with post-its, after Block B the wall shows the tree down to the
pain points, and the trio starts from there.

## The new flow

| On screen | Step | Who | Skill part | Ends in |
| --- | --- | --- | --- | --- |
| 0–5 | Clarify, Mission, Business goal, Rationale, Evidence, Product goal | Stakeholder | Steps 1–3 | Unchanged |
| 6 | **Ecosystem** | Stakeholder | Step 4: ecosystem players, chosen player | One player |
| 7 | **Segments and target** | Stakeholder | Step 4: two dimensions, chosen segment | One target segment (the round's user type) |
| 8 | **Persona** | User | Step 4: two-sentence persona | The user's persona |
| 9 | **Journey** | User | Step 5: journey stages | 4–6 stages |
| 10 | **Pain points** | User | Step 5: frictions across the journey | Pains A, B, C… tied to stages |
| 11 | **Prioritize** | User | Step 5: frequency, severity, top pain | One top pain, with its reason |

## Scope

Includes:

1. **Step 6, Ecosystem** (replaces User types). Shape: the paragraph to say plus options
   (CHG-006a).
   - **Options:** three to five ecosystem players as proposals, each with why it matters. The
     players cover the ecosystem without overlap (MECE). The step ends with one question: which
     player do we serve first?
   - **The choice:** the PM marks one player as the focus, like the product goal lock (CHG-024),
     with "Change my pick".
   - **Rating:** the chosen player shows **Reach, Impact and Strategic fit**, each High, Medium
     or Low with a one-line why. The Guide proposes them; the stakeholder confirms or corrects.
2. **Step 7, Segments and target** (replaces the stakeholder's note). Its job is to cut the
   chosen player.
   - **Two dimensions that change needs:** goal or job to be done, stakes or consequence level,
     expertise level, workflow constraints, or frequency of the problem. Never a demographic cut
     that does not change the product. The first is the primary dimension and the second the
     secondary one.
   - **Segments:** two or three per dimension, as proposals, with a reason.
   - **The grid:** with two segments on each dimension, a 2×2 grid shows one short line per cell
     (for example "Highest waste + highest mental load"). With three, a 3×2 or 3×3 grid does the
     same.
   - **The target:** one cell, marked like a goal, with its Reach, Impact and Strategic fit
     (High, Medium or Low, plus why).
   - **Rounds:** the target is the round's user type (CHG-025). The other cells show as "later
     round". "Another user type" starts a new round at step 7, with steps 0–6 copied read-only.
3. **The stakeholder's note is retired** (CHG-028).
   - Step 7 no longer asks for it.
   - Notes already kept stay read-only under "Earlier format: the stakeholder's note", where they
     show today (product tree, Prioritization, Ideation).
4. **Block B: steps 8 to 11.** Each step has a short paragraph to say, then options.
   - **Open question first:** the opening question asks the user to tell it in their own words.
   - **The skill's proposals underneath,** under "If no answer", as in step 0. The user confirms,
     corrects or rejects them.
   - **Leading-the-user warning:** every Block B proposal shows the alert icon with the hint that
     saying it leads the user (the owner's 2026-11-11 decision).
   - **What reaches the tree:** a proposal the user reacted to goes into the tree as an answer,
     the user's reaction as its text, with no extra mark. A proposal with no reaction stays out.
     "Add as my assumption" stays off in Block B.
   - **Step input:** each step receives the product goal, the chosen player and the target
     segment from Block A, plus this user's Block B cards. It never receives Block A proposals
     that were not chosen, the story or the summary.
5. **Step 8, Persona.**
   - **Opening question:** who they are and what they care about, in their words.
   - **Proposal:** the two-sentence persona: who they are in one sentence, what they care about
     in one sentence. No pain points, because those come in step 10.
   - **Made-up details:** a proposal may name a person, an age, the family and the routine, as
     the skill does ("Maria, 38, works full time, two kids aged 6 and 10"). The number guard does
     not apply to Block B proposals; it still applies to paragraphs and Block A.
6. **Step 9, Journey.**
   - **Opening question:** walk through the last time they did this, from start to end.
   - **Proposal:** 4–6 journey stages for this persona's job, in order, with no overlap (for
     example Plan, Shop, Store, Track and use, Dispose).
   - **The user's stages:** the stages the user confirms or corrects become this interview's
     stages.
7. **Step 10, Pain points.**
   - **Opening question:** what was hard or went wrong at each stage.
   - **Proposals:** three to ten frictions, each tied to one stage and lettered A, B, C… in
     journey order.
   - **Friction, not missing features:** "food goes bad at the back of the fridge" is a pain;
     "no expiry tracker" is already a solution. Pain points do not overlap.
8. **Step 11, Prioritize.**
   - **Table:** one row per pain kept in step 10, with Frequency (how often the user hits it) and
     Severity (how badly it blocks the job, how underserved it is, the emotional cost). The Guide
     proposes both values. The user confirms or corrects them, and the table shows the corrected
     values.
   - **The top pain:** one row is marked as the top pain, with its reason. The reason may say it is
     the root cause that improves others ("if we solve visibility, A, D and E get better too").
   - **Tree:** the top pain is this interview's opportunity, and the other pains are opportunities
     too. The merge review (CHG-008) puts the top pain at the top and shows the others under it
     when the reason names them, for the PM to accept or change.
9. **Retired Block B steps:** Context and habits, Journey moments, Current alternatives and
   Opportunities.
   - Old sessions keep their cards, read-only, under "Earlier format".
   - Cards already merged stay in the tree.
10. **Prompts and eval.**
    - The step purposes and the Block B prompt use the skill's text: Step 4, Step 5, the
      template's fields and the delivery rules (MECE lists, short spoken sentences, explicit
      choices with reasons).
    - Eval scenarios: the mall and the fridge, from step 6 to step 11. They print every option
      for the owner.
11. **Docs:**
    - **AGENTS.md:** these rules change.
      - The Block A rules: User types, the stakeholder's note (CHG-026, CHG-028).
      - The Block B rules: "keeps every user-interview rule", "never receives block A proposals",
        step 12 Opportunities (CHG-007).
      - The number guard's scope.
      - The departures, stated once (see Notes).
    - **Also updated:** the architecture overview and the PRD.

Does not include:

- **Block C**, the trio working on the tree, and skill Step 6 (solutions, MVP, v1 exclusions,
  risks, closing sentence). These come in the next spec, with Ideation.
- **The post-it-style tree redesign.**
- **Changes to steps 0–5** (other than the step 4 and step 5 items already noted).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A stakeholder session past the product goal | Step 6 opens | Three to five ecosystem players appear as proposals with reasons, plus one question on which to serve |
| AC-02 | Step 6 | The PM marks a player | It is the only focus; it shows Reach, Impact and Strategic fit (High, Medium or Low, with why), editable; "Change my pick" switches it |
| AC-03 | Step 7 | It opens | Two dimensions appear, each with two or three segments, then the grid with one line per cell; no dimension is demographic only |
| AC-04 | Step 7 | The PM marks a cell | It becomes the target and the round's user type, with its Reach, Impact and Strategic fit; the other cells show as "later round" |
| AC-05 | No player chosen at step 6 (failure case) | Step 7 opens | It says to choose a player first and makes no provider call |
| AC-06 | A user interview in the target segment | Step 8 opens | One opening question, then a two-sentence persona proposal under "If no answer", with the alert icon; the persona has no pain points |
| AC-07 | Step 8 with a persona that names an age and a name nobody said | The provider returns it | It is accepted (no number guard on Block B proposals) |
| AC-08 | Step 9 | It opens | An opening question and 4–6 ordered journey stages as proposals |
| AC-09 | Step 10 | It opens | Three to ten pains, lettered A, B, C…, each tied to one of the user's stages |
| AC-10 | Step 11 | It opens | A table with each pain kept in step 10, its proposed frequency and severity, and a proposed top pain with its reason |
| AC-11 | Step 11 | The user corrects a frequency or severity | The table shows the user's value |
| AC-12 | A Block B proposal the user did not react to | The interview is merged | It is not in the merge review |
| AC-13 | An interview with a top pain | The PM opens the merge review | The top pain comes first, the other pains it names under it, each editable before it reaches the tree |
| AC-14 | Any Block B step's input | It is built | It holds the product goal, the chosen player, the target segment and this user's Block B cards only; no unchosen Block A proposal, story, summary or note |
| AC-15 | A session from before this change, with User types, a note, or the old Block B steps | It is opened | Its cards show read-only under "Earlier format"; nothing is lost |
| AC-16 | A Block B step whose provider output breaks the shape (for example two stages, or a pain with no stage) | It is returned | It is retried once silently, then the step shows Retry |

## Notes

- **OST departures (owner's decision, 2026-11-11), stated once:**
  - Pain points, frequency and severity are proposed to the user, which can lead them. Torres
    and the Mom Test say pains come only from the user's own story. Safeguards: the open
    question goes first, the proposals carry the alert icon, and only what the user reacted to
    reaches the tree.
  - The persona is a made-up proposal that the real user confirms or corrects.
  - Block B receives Block A's chosen player and segment.

  The OST shape itself stays: a desired outcome at the root, opportunities under it, one target
  chosen later in Prioritization, and solutions by the trio.
- **Change from the skill:** the skill writes the persona at the end of segmentation. Here it
  opens Block B, because a real user is there to confirm it.
- **Stored step ids:**
  - New steps get new stored ids after 12. Retired steps keep their ids, so old cards keep
    theirs.
  - The flow order must come from the position in `STEPS`, not from the numeric id:
    `nextActiveStep`, `previousActiveStep` and `FIRST_STEP_OF_BLOCK` use ids today.
  - `displayNumber` already numbers the screen 0–11.
- **Card types and storage:**
  - New card types: `player`, `segment`, `persona`, `stage`, `pain`.
  - New card fields: `rating` (reach, impact, fit), `stage` (for pains), `frequency` and
    `severity`.
  - The step 7 grid is stored as the two dimensions and their segments. A migration adds the
    fields.
- **Prioritization (CHG-009):** a target needs a user quote. For Block B nodes from this change,
  the user's own reaction text counts as the quote. The exact-quote check of CHG-007 belonged to
  the retired Opportunities step.
- **Code to touch:**
  - `shared/steps.ts`: steps, shapes, constants.
  - `session-engine.ts`: flow, inputs, single-choice marks.
  - `rounds.ts`: the user type comes from step 7.
  - `prompt.ts`, `simulated.ts`, `claude-code.ts`, `types.ts`: shapes and checks.
  - `merge-engine.ts`: pains under the top pain.
  - `prioritization-engine.ts`, `testing-engine.ts`: they use `OPPORTUNITIES_STEP`.
  - `Session.tsx`: the grid, ratings and the table.
- **Checks:** `npm run typecheck`, `npm test`, `npm run build`, and `npm run eval:guide` with the
  questions shown to the owner.
- **Open for the owner:** none known. Block C comes in the next spec.

### Implementation notes (2026-11-11)

- **Stored ids:** migration 26 moves the old Block B steps 9–12 to 11–14 (retired), so the new
  steps sit in flow order: 9 Ecosystem, 10 Segments and target, 15 Persona, 16 Journey, 17 Pain
  points, 18 Prioritize; a finished session is 19. This keeps the existing "flow follows the id"
  code (`nextActiveStep`, `previousActiveStep`, `displayNumber`) instead of ordering by array
  position. `FIRST_STEP_OF_BLOCK.B` is the entry step (15); a step's block is read from
  `stepDef(step).block`, never from a number comparison. Sessions standing on User types or the
  note move to Ecosystem; those in the old Block B move to Persona.
- **Meta:** one JSON column, `meta`, on suggestions and cards (`OptionMeta`: rating, cell,
  stage, letter, frequency, severity, top, covers) instead of one column per field. Pains are
  lettered in code by order; an own pain gets the next free letter. A card's meta is edited with
  its card (`PATCH …/cards/:id` with `meta`, checked by `checkCardMeta`); a change flags later
  cards like an answer change.
- **Shapes and checks:** `ecosystemShape`, `gridShape`, `openingShape`, `prioritizeShape` in
  `shared/steps.ts`; `checkGuideStep` checks them, ties each pain to one of the user's stage
  cards (case-insensitive, stored with the card's wording), and holds Prioritize rows to the
  user's pain letters, each at most once, with the top pain among them (a pain the user clearly
  rejected may be left out: the eval showed the Guide doing so for "Not really"). The top pain
  may repeat its row's text. The number guard skips Block B proposals only.
- **Grid:** the cells are the proposals (2×2 to 3×3), each naming its two segments; the grid
  is rebuilt from them, so no step-level storage is needed. The chosen cell is the round's user
  type (`chosenGroupCard` reads step 10 first, then step 6 for rounds from before). A new round
  copies steps 0–5 and 9 and the round's grid, with the chosen cells locked as explored.
- **Prompts:** Block A steps 9 and 10 are rules in `GUIDE_STEP_SYSTEM_PROMPT`; Block B uses
  `USER_STEP_SYSTEM_PROMPT` (the skill's text and worked example). The schema gains `meta` and
  allows up to twelve options; code holds each step to its own count.
- **Merge:** Prioritize cards are not merged; `topPainOf` orders the review and proposes the
  covered pains as children of the top pain (unless the Scribe placed them on an existing node).
- **Tests:** `tests/product-sense.test.ts` (flow, AC-01 to AC-16, rounds, migration 26) and
  `tests/web/product-sense-ui.test.tsx` (players, grid, pains, Prioritize table and editing).
  The tests of the retired steps (Opportunities, the note step, User types rounds) were removed;
  fixtures that walked the old Block B now reach Journey and Pain points.
- **Checked:** typecheck, all tests (533), build. In the app (simulated provider, throwaway
  data folder): Ecosystem with rated players, the 2×2 grid at Segments and target (the reason
  now wraps under the tag in a narrow pane), the user type chip, and Prioritize with lettered
  rows, frequency and severity, the warning icon and the top pain covering B and C; no console
  errors.
- **Eval (sonnet, 12 CHG-029 scenarios):** all pass after two fixes found by the eval (the top
  pain repeating its row's text; a rejected pain left out of Prioritize). The output is in the
  PR for the owner to read: rated players, a 2×2 fridge grid (and a 3×3 mall grid), personas
  with a made-up name and age ("Maria, 38…"), 4–6 stages, pains tied to stages, and Prioritize
  rows with a top pain such as "B, also improves A, C".
