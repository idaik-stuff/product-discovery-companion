# Spec: CHG-040a | Steps 9 to 11 by the trio, on two screens: the interview board

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
on branch `review-2026-11-12-specs`), and the owner's answers of 2026-11-13. Mockup:
[mockups/interview-board.html](mockups/interview-board.html). CHG-040 is split in two: this change
is the board for each interview; CHG-040b is the merge board and the consolidated board.

## Problem and goal

After CHG-039, the interview with the user ends at step 8, the story. Today, steps 9 to 11
(Journey, Pain points, Prioritize) are still asked to the user, and the tool proposes stages,
pains, frequency and severity to them (the CHG-029 departure). Torres puts that work with the
team: right after each interview, the trio makes a snapshot of what they heard and identifies
the opportunities in it.

Goal: steps 9 to 11 become the trio's work on **one board per interview**, built from the story
the user told and read left to right. Stages go in blue, what the user said in yellow, and the
pains in red.

## Scope

Includes:

1. **Steps 9 to 11 belong to the trio (Block C).** The step bar shows "Block C · the trio", with
   "Interview with Ana (her line)" and the steps. Nothing on them is asked to the
   user: there are no open questions and no "leads the user" warning. Proposals are made to the
   trio, as suggestions.
2. **The board** is one grid with three rows, laid out like the review's mockup:
   - **Stage (blue):** the journey stages, in time order.
   - **"Ana said" (yellow):** under each stage, the facts the user told, in their words.
   - **Opps (always red; a lighter, dashed red when left out):** under each stage, its
     opportunities. Post-its carry no letters (owner, 2026-11-13): the kind chip says what each
     one is, and the "also improves" list names them by their text.

   Every post-it in a row has the same fixed size. Extra post-its stack in their own cell, which
   grows taller without stretching the others. The board scrolls sideways inside its panel, never
   the page.
3. **Step 9 · Journey (stages and facts).**
   - **The model's draft:** from the step 8 cards only (the story, as questions and answers,
     CHG-032 neutral input), the model proposes 4–6 stages in order, distinct (MECE). For each
     stage it proposes the facts that belong there: **short excerpts of the user's answers**.
   - **Checked in code:**
     - every fact is found word for word in a step 8 answer;
     - every stage has at least one fact;
     - the draft passes the number guard.

     A fact that fails the check is left out (not shown), and so is a stage left with no fact
     (fix, 2026-11-14: one paraphrased fact no longer blocks the whole board). A draft with fewer
     than 4 stages left is invalid: it is retried once, then Retry.
   - **What the trio can do** (the stages and facts arrive as the model's proposals, with no mark;
     what the trio changes gets the person icon):
     - rename, add, remove or reorder a stage;
     - move a fact to another stage, remove it, or add their own.
   - **A fact not in the story:** a fact the trio types that is not in the user's answers is
     kept, with a warning: "Not in Ana's words". The PM is responsible for what is written
     (owner, 2026-11-13).
4. **Step 10 · Opportunities and the top one: one screen** (owner, 2026-11-13). The former step 11
   (Prioritize) is no longer a screen of its own: its frequency, severity and top opportunity are on the
   same board as the opportunities.
   - **The model's draft** comes in one call, from the stages and facts of step 9 (not the raw
     story). It proposes 3–10 opportunities **of the three kinds the story shows: needs, pains
     and desires** (owner, 2026-11-13), each with its kind, tied to one stage, in journey order.
     They are the user's side, never solutions: code rejects a proposal with a kind other than
     need, pain or desire, or one that names an app, a feature or a tool. For each it also gives
     a frequency and a severity, from the user's facts, each with its reason.
   - **The model's advice, openly** (as CHG-033): it marks the pains it would tick, "Model would
     tick", and the ★ top opportunity it would choose (the one with the biggest impact on the round's
     product goal), with the others it also improves. Each
     comes with "Why?" and "Could be wrong if". This is a suggestion only: nothing is pre-ticked
     or pre-chosen, and the advice never reaches a card, the tree or a later prompt.
     **Changed by CHG-047 (2026-11-14):** its ticks come ticked and its ★ top comes as the top,
     once, said openly; the "Model would tick" chip goes.
   - **A check per pain.** Pains are always red:
     - When the screen opens, they are all red and none is ticked. The trio ticks the ones they
       want.
     - Once one is ticked, the others show as left out: a lighter red with a dashed red border,
       never grey.
     - A pain left out never reaches the tree; CHG-040b shows it on the merge board.
   - **"+ opportunity" in each stage's column of the Opps row** adds the trio's own opportunity to that
     stage, ticked (unless the model classifies it as a solution, below). Its text can be
     edited.
   - **Ticking validates (owner, 2026-11-13):** only what the trio ticks counts as an
     opportunity heard in this interview.
   - **The kind of each opportunity: need, pain or desire** (Torres), shown as a chip on each
     post-it, each kind in its own colour (owner, 2026-11-13): need light blue, pain red, desire
     green, solution amber with its alert. All of a post-it's chips sit at its bottom right (kind, "Model would tick",
     the person icon, "★ top"):
     - The model's proposals carry the kind it gave (need, pain or desire); a click changes it,
       and the person icon shows the trio changed it.
     - An opportunity the trio adds with (+) is **checked and classified by the model**
       (owner, 2026-11-13). A small call, `classifyOpportunity`, receives that one text, its
       stage and the stage's facts. It returns its kind with a reason: need, pain, desire, or
       "solution" when it names a product, a feature or a way to solve it.
       - While it runs, the chip shows "…".
       - The model's kind fills the chip. Between need, pain and desire, a click changes it.
       - **A "solution" cannot be ticked** (owner, 2026-11-13). It stays on the board unticked
         and left out (lighter, dashed red), with an alert on the post-it: "Sounds like a
         solution: …", the reason, and the existing reframe hint ("What need is behind it?").
         It never reaches the tree. To use it, the trio rewords it as the need behind it; the
         new text is classified again.
       - If the call fails, the chip shows "?" with Retry, and the trio can set the kind
         themselves.
       - Editing the text checks and classifies it again, unless the trio set the kind by hand.
     - The kind goes with the opportunity to the tree, as the node's tag (pain, need, desire, as
       in the earlier steps 10 and 14).
   - **Frequency and severity** can be changed on each ticked pain (▾). A changed value gets the person
     icon.
   - **One ★ top opportunity** (owner, 2026-11-13): the one whose solving would have the biggest
     impact on the round's product goal. It can be any ticked need, pain or desire, never one
     marked "solution". Frequency and severity help, but they are not the rule.
     - The trio chooses it with ★ on a ticked post-it, plus the others it also improves.
     - Its post-it shows a thicker border and "★ top · also improves “Older food gets hidden”".
     - The model's ★ advice explains its pick by the impact on the product goal, as its "Why?".
   - **To finish:** at least one opportunity ticked and a top opportunity chosen.
5. **The step bar** for the trio shows two steps: "9 Journey" and "10 Opportunities" (owner,
   2026-11-13: the step is about opportunities; "pain" is only one of the kinds). The step is
   called "Opportunities" ("Step 10 · Opportunities"); stored id unchanged (17).
6. **Finish this interview's board:** this ends the session, as the end of Block B does today,
   and leads to the merge review.
7. **What reaches the product tree at the merge** (owner, 2026-11-13: facts and kept pains):
   - **Ticked opportunities** become opportunity nodes, each under its stage and with its kind
     (need, pain or desire).
   - **Facts** become context: they are shown in the product tree and are not nodes to choose
     from.
   - **Stages** stay what groups them, as moment nodes. C1 (the wall) and CHG-041 need them as
     parents.
   - **Never in the tree:** pains left out, frequency, severity and the ★ top.
   - **The merge review stays as today:** the ★ top first and the opportunities it covers under
     it.
     CHG-040b replaces it with the merge board.
8. **Earlier sessions:** step 16–18 cards made before this change (asked to the user) stay as they
   are, as read-only cards, not as a board. Merging them works as today.
9. **The framework line (CHG-045)** for the trio's two screens:
   - 9: "The trio maps the moments of the story as the user lived them. Keep their words."
   - 10: "The team finds the opportunities in what the user told: needs, pains and desires, never solutions. Choose the one with the biggest impact on the product goal; don't score."

   In each case, the app's part reads: "proposes; the trio ticks or changes".
10. **The person icon (owner, 2026-11-13):** on the board, what the model proposed has no mark,
    and what the team wrote or changed shows a person icon instead of the word "suggested". That
    covers a stage, a fact (its text or its place), a frequency, a severity, a kind, and an
    opportunity the trio added. Its tooltip and accessible name read "Written or changed by the
    team".
    - **One shared component**, to be used wherever a person wrote something next to the
      model's proposals: a white person on a solid green disc, 16 px, with a white ring and a
      thin dark outline, so it reads on every background (white, blue, yellow, red, the lighter
      red, buttons and dark mode).
    - Other screens keep "suggested" for now.
11. **Docs:**
    - AGENTS.md: the Block B rules move to the trio, and the CHG-029 departure shrinks.
    - The PRD (CAP-02, and Block C) and the architecture overview.
    - The eval scenarios for steps 16–18: they are rewritten, and run in the final batched eval.

Does not include:

- The merge board (by interview and unified), stage alignment between interviews, and the
  consolidated board (CHG-040b).
- C2 Prioritize across interviews (CHG-041).
- Logins or roles for the trio. The PM runs the board on a screen share, as Block C does today
  (CHG-030).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A session with step 8 cards | The PM goes on from step 8 | Step 9 shows "Block C · the trio" and the board, with no question to the user and no "leads the user" warning |
| AC-02 | Step 9 opens | The draft is ready | 4–6 blue stages in order, each with yellow facts that are excerpts of the user's answers |
| AC-03 | A draft with a fact not found in the user's answers, or a stage with no fact (failure case) | It is checked | That fact, or that stage, is left out; only when fewer than 4 stages remain is it retried once, then Retry |
| AC-04 | The trio types a fact that is not in the user's answers | It is saved | It is kept, with the warning "Not in Ana's words" |
| AC-05 | Step 10 opens | The draft is ready | 3–10 red opportunities, each under one stage with its kind chip (need, pain or desire), none ticked, each with a suggested frequency and severity; "Model would tick" on some and the model's ★ top, explained by its impact on the product goal, each with "Why?" and "Could be wrong if" |
| AC-06 | Opportunities are shown | The trio ticks one | It stays solid red; the unticked ones turn a lighter, dashed red (never grey) |
| AC-07 | A stage's column | The trio clicks (+) and types an opportunity | It is added under that stage, ticked; the model classifies it, and its chip (bottom right) shows need, pain or desire, which a click can change; the model's proposals show the kind it gave, which a click changes too |
| AC-07b | The trio adds "An app that lists what's in the fridge" (failure case) | The model checks it | The post-it shows the "solution" chip and the alert with the reason; it is unticked and cannot be ticked; reworded as a need, it is classified again and can be ticked; if the call fails, the chip shows "?" with Retry |
| AC-08 | The trio puts ★ on a ticked need (failure cases: on a "solution"; none ticked or no ★) | They finish | The need shows the thicker border and "★ top · also improves …"; ★ is not offered on a "solution"; without a ticked opportunity and a ★ top, the board cannot be finished |
| AC-09 | A row with one stage holding two facts | The board is shown | Every post-it in the row has the same size, and only that cell grows taller |
| AC-10 | A finished board | The merge review opens | Ticked opportunities are proposed under their stages with their kind; facts are context; pains left out, frequency, severity and the ★ top are not nodes |
| AC-11 | A session with step 16–18 cards from before this change | It is opened | Its cards show read-only, as before, and its merge works as today |

## Notes

- **OST check:** this is closer to Torres. Synthesising each interview and identifying
  opportunities is the team's work, and pains are no longer proposed to the user. The CHG-029
  departure shrinks to the proposed stories of step 8, with the open question first and the
  warning as safeguards.
- **Stored ids stay 16, 17 and 18.** The step definition gets a new flag, "with the trio", for the
  screen and the framework line. Inside, the block stays "B": the facts and pains are the user's
  evidence (role "user" in the tree, counted in "heard from").
- **What each model call receives:**
  - Journey: the step 8 cards only.
  - Opportunities (pains proposed with frequency, severity and the model's advice): the board's stages and facts,
    and the round's product goal (for the ★ advice).
  - classifyOpportunity: one opportunity the trio typed, its stage and that stage's facts only.

  Never Block A's unchosen proposals, the summary or the stakeholder's note (the CHG-029 rule
  holds).
- **Storage (as built):** the board is one JSON document per session (`interview_boards`,
  migration 31): stages, facts and opportunities, each with who set it (`model` or `team`; the
  team's show the person icon), the ★ top, and the model's advice. A session gets a board when it
  reaches step 16 with no step 16 to 18 cards. "Finish this interview's board" writes the cards the
  merge and the wall already read: step 16 stages (proposals) and facts (`meta.fact`, context in
  the tree), step 17 ticked opportunities with their kind as the tag and their letter (kept inside,
  never shown), and step 18 rows (frequency, severity) and the ★ top (letter, covers). Previous
  from the finished session reopens the board and removes those cards until Finish writes them
  again. Next at step 10 without Finish ends the session with no board cards.
- **The solution check in code:** besides the prompt, a pain the model proposes may not name an
  app, a feature, a tool or similar product words (`SOLUTION_WORDS`); a draft that does is redrafted
  once, then Retry.
- **Verified:** `npm run typecheck`, `npm test` and `npm run build`; new tests
  `tests/interview-board.test.ts` (engine and checks, by AC) and `tests/web/board-ui.test.tsx`; the
  tests that walk steps 16 to 18 the old way run as sessions from before the board
  (`withoutBoard()`). Checked in the app with the simulated provider. The eval scenarios for the
  board (journey, opportunities, classification; fridge and mall) wait for the final batched eval.
- **The fact check** uses the same normalisation as the quote checks (case, spacing and
  punctuation).
- **Open for the owner:** the owner chose "facts and kept pains" for the tree. Stages are still
  moment nodes, since C1 and CHG-041 hang pains under them. If stages should not be nodes either,
  say so.
- **Order:** this change goes first, then CHG-040b, which builds the merge board from these boards.
