# Spec: CHG-007 | Block B ends by naming opportunities

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 6 (Phase 2), with the renumbering of section 16: this change takes migration 7.
Builds on [CHG-006a](../CHG-006a-block-a-step-shape/spec.md) and
[CHG-006b](../CHG-006b-story-and-summary/spec.md).

## Problem and goal

Block B ends with the user's stories (steps 9–11) and no opportunities. The step where
discovery turns a story into an opportunity is missing. Nothing in the tree says which pain,
need or desire the user showed, or in which of their own words.

Goal: Block B gets a closing step, **12 Opportunities**. The Guide plays the story back and
proposes two to five opportunity statements built only from this user's answers, each with
a type (pain, need or desire) and an exact quote. The PM plays a statement back and records
the user's reaction. Code checks that every quote really is in the user's answers. Steps 10
and 11 ask so that the material for those statements comes up.

## Scope

Includes:

1. **New step 12, "Opportunities"** (Block B, after Current alternatives). `STEPS` gains it
   and `FINISHED` becomes 13. Its card type is `opportunity` and its mode is `options` (the
   CHG-006a shape: a paragraph to say plus options).
   - **Say:** a short playback of the story, using only what the user said.
   - **Options:** two to five opportunity statements as proposals, in the user's own words.
     Each has a tag (`pain`, `need` or `desire`), one verbatim **quote** from the user's
     answers, its **source cards**, and a one-line reason. One closing question: "Which of
     these matters most to you?"
   - **A wish that names a solution** ("an app that shows free spots") is not an
     opportunity. The Guide states the need behind it as an opportunity, and also offers the
     wish itself as an option tagged `idea` (a user idea), with its quote.
   - The PM ticks a statement, plays it back, and records the user's reaction in the answer
     box, as in Block A. The Agreed chip works the same way.
   - **Add as my assumption is not offered in Block B** (guide section 6.2, assumption 6 of
     section 15; see Notes). An opportunity the user did not react to does not enter the
     tree. The engine refuses an assumption in any Block B step, whatever its mode.
   - **No answers to build from:** when Block B has no cards, step 12 makes no provider call.
     It shows "Nothing to build opportunities from yet: no answers in this interview", and the
     PM can still write their own statement or question.
2. **Step 10, Journey moments:** its three questions become, in this order, one about a pain,
   one about a need, and one about a desire, all anchored in the occurrence just told. Code
   tags them by position (`pain`, `need`, `desire`), and a card added from one of them carries
   that tag. The playback hypothesis stays.
3. **Step 11, Current alternatives:** one of its three questions turns a workaround into a
   need ("When you do that, what are you trying to avoid?"). This is a prompt and purpose
   rule, checked in the eval.
4. **Opportunity cards:** a card from step 12 keeps its tag, its quote and its source card
   ids. The tree shows the tag as a badge and the quote under the statement. An `idea` card
   uses the existing idea look and is marked "user idea". **The tag stays editable:** the card
   editor offers pain, need, desire or idea for step 10 and step 12 cards.
5. **Provider contract** (`types.ts`):
   - `GuideOption` gains three optional fields, used only in step 12: `tag` (`pain`, `need`,
     `desire`, `idea`), `quote`, and `sources` (the 1-based positions of the source cards in
     the input's card list). The engine maps positions to card ids. The input never carries
     card ids.
   - `checkGuideStep` for step 12 rejects, as `invalid-output`:
     - fewer than two or more than five proposals, or more than one question;
     - a proposal without a tag, a quote or at least one source, or with a source position
       outside the card list;
     - **quote check:** a quote that is not an exact substring of the answer of one of its
       source cards. Surrounding whitespace and quote marks are trimmed; nothing else is
       normalised.

     The CHG-006a rules still apply: reasons, the number guard, and one silent retry.
   - `simulated.ts` builds step 12 from the Block B answers, with real quotes.
6. **Isolation in code.** The step 12 input holds the trigger and **Block B cards only**:
   no Block A card of any kind, nor the story or the summary. Steps 9–11 keep the CHG-006a
   filter (no Block A proposals, no step 7–8 cards).
7. **Prompt:** the Block B prompt gets the step 10 and step 11 rules. A new
   `OPPORTUNITIES_SYSTEM_PROMPT`, in our own words, covers:
   - playing back only what this user said;
   - statements written as the user would say them;
   - one tag each, and one exact quote copied from the user's answers;
   - turning a named solution into the need behind it, plus an `idea` option;
   - never a pain, need or wish the user did not express;
   - no invented specifics.
8. **Storage: migration 7**, one transaction, rolled back whole on failure:

   | Table | Change |
   | --- | --- |
   | `suggestions` | New columns `tag TEXT`, `quote TEXT`, `source_card_ids TEXT` (JSON array), for step 12 options and the step 10 question tags |
   | `cards` | New columns `tag TEXT` (`pain`, `need`, `desire`, `idea`, or null), `quote TEXT`, `source_card_ids TEXT` (JSON array) |
   | `step_states` | A step 12 row for every session: `skipped` for a session already finished, `pending` otherwise |
   | `sessions` | A finished session moves from `current_step` 12 to 13, so it stays finished |

9. **API:** the card edit accepts an optional `tag` for step 10 and step 12 cards, and refuses
   it elsewhere with 400.
10. **Eval:**
    - Step 12 scenarios: the mall and the fridge users, built from a short Block B story each,
      plus one with a wish that names a solution and one with Block A suspected pains the user
      never mentioned.
    - They print the paragraph and every option with its tag, quote and sources.
    - The eval **flags** (does not fail) words in a statement that never appear in this user's
      answers, for the owner to read.
    - The step 10 scenarios check the pain/need/desire order. A step 11 scenario after a
      workaround requires the "trying to avoid" question.
    - Run on sonnet.
11. **Docs:** architecture overview, PRD (CAP-02, CAP-03), `AGENTS.md` (the step count and the
    Block B rule).

Does not include:

- Merging opportunities across sessions, or into the product tree (CHG-008).
- Prioritizing opportunities (CHG-009).
- A story line or summary for Block B.
- Spanish.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A Block B session with answers in steps 9 to 11 | Step 12 opens | A playback paragraph and two to five opportunity lines appear, each with its tag, quote and reason, plus one closing question |
| AC-02 | A proposed opportunity whose quote is not an exact part of a source answer (failure case) | The provider returns it | It is retried once; if it fails again, the step shows Retry |
| AC-03 | A session where Block A held suspected pains and other cards | Step 12's input is built | It holds Block B cards only (eval: no proposal names a pain only the stakeholder mentioned) |
| AC-04 | An opportunity line the user corrects | The PM records their words | The card keeps the user's words, the quote and the sources; its tag can be changed in the editor |
| AC-05 | A user wish that names a solution | Step 12 is generated | One line states the need behind it; the wish itself is offered as a user idea, which becomes an `idea` card if added |
| AC-06 | Block B with no answers at all | Step 12 opens | No provider call is made; the message says there is nothing to build from; the PM can still add their own |
| AC-07 | A session finished before this change | The app starts | It stays finished, with step 12 marked skipped |
| AC-08 | Step 12, or any Block B step | The PM tries Add as my assumption | It is not offered on screen, and the API refuses it with 400 |
| AC-09 | Step 10's three questions | A card is added from one of them | It carries the tag of that question's position (pain, need, desire) |
| AC-10 | A tag sent for a card outside steps 10 and 12 | The card is saved | It is refused with 400 |
| AC-11 | Migration 7 fails partway (failure case) | The app starts | The database is unchanged |
| AC-12 | The step 10, 11 and 12 scenarios | `npm run eval:guide` | Counts, tags, the quote check and the number guard pass; flagged words and the output are printed for the owner to read before merge |

## Notes

- **To confirm before Owner OK: no "Add as my assumption" in Block B** (assumption 6 of
  guide section 15, still open). I recommend keeping the guide's rule. A Block B opportunity
  is the user's evidence, and an unconfirmed one would mix the PM's guess into it. Block A
  already keeps the PM's assumptions.
- **User ideas as a tag.** The guide keeps a named solution "as a user idea, on a card of type
  `idea`". Card types are fixed per step today, so here the idea is a step 12 option with tag
  `idea`, and its card shows the idea look. This avoids adding a per-card type, and
  Solution Ideation (CHG-010) can still find these cards by tag.
- **Sources as positions.** The model refers to cards by position in the list it receives,
  and code maps positions to ids. Ids never go to the provider, and a wrong position is
  caught by the quote check.
- **Step 10 tags by position.** Making the model return tags for questions would add a new
  shape to `suggest()`. The prompt fixes the order (pain, need, desire) and code tags by
  position, following "process in code, language in the model". An own question gets no
  tag; the PM can set one by editing the card.
- **Editing a source card.** If the PM later edits a card that an opportunity quotes, the
  opportunity card gets the existing "check: earlier answer changed" flag (CHG-003),
  because step 12 comes after it. The quote is not rewritten.
- **Owner's check after merge (guide section 14):** run one real user interview.
- **Tests:**
  - Unit: the step 12 rules of `checkGuideStep`, including the quote check, and position
    mapping.
  - Engine: step 12 input isolation, the no-answers case, the assumption refusal in Block B,
    step 10 tagging, cards carrying tag, quote and sources, and tag editing rules.
  - Storage: migration 7 on a v6 database with finished and open sessions, and rollback.
  - UI: the options with tag and quote, the opportunity card, the tag editor, the
    no-answers message, and no assumption button in Block B.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- **Add as my assumption** stays out of Block B, as recommended. The owner approved the spec with
  that choice. The engine now refuses it by block, not by step shape.
- Step 12's prompt numbers the answers ("1.", "2.", …) so the model can name its sources. Other
  steps keep the "-" list.
- An opportunity option shows its tag ("pain", "need", "desire", "user idea") on the first line
  with its reason, and the quote under the statement. A card shows "From their words: “…”" and
  its tag. Step 10 questions show their tag too.
- The step 12 "nothing to build from" state is stored on the step as error code
  `nothing-to-build`, shown as a notice (not "Suggestions unavailable") with **Try again**.
- Verified: `npm run typecheck`, `npm test` (222 tests in 19 files, three runs in a row) and
  `npm run build` pass. Step 12 was checked in a browser on port 4318 with a scratch data folder
  and the simulated provider: the playback paragraph; the pain, need and user idea statements
  with quotes; and no assumption button.
- **Eval, 2026-11-10, sonnet** (`npm run eval:guide`, 49 scenarios):

  | Scenarios | Result |
  | --- | --- |
  | 5 CHG-007 (steps 10, 11, 12) | 5 of 5 pass after one fix to a word list (below); every quote passed the code check on the first try |
  | 9 CHG-006b story and summary | 9 of 9 pass |
  | 31 Block A steps | 30 of 31 pass (the "mission" scenario, as in CHG-006b) |
  | 4 older Block B steps (prompt changed) | 4 of 4 pass |

  The first run failed the "wish for an app" scenario on the word "lost" ("I lost twenty minutes
  driving round…"). "lost" was in the list to catch "lost the car", a stakeholder pain the user
  never mentioned, so it was a false alarm and was removed from the CHG-007 lists.

  For the owner's hand review:
  - Step 10 asks pain, need and desire in that order. Step 11 asks "what were you trying to
    avoid?" after the workaround.
  - Step 12 plays the story back faithfully and writes the statements in the first person.
  - A wish for an app becomes a need ("I need to know where there are free spots before I get
    there") plus a user idea.
  - Flagged for reading: one mall statement interprets more than the user said ("I'd rather have
    a place to park that I know will work…"). One fridge statement tags a workaround as a need
    ("I have to remember to take a photo of the fridge…").
- Still open (not this change): the CHG-005 "Step 1 mission, company not known" scenario fails
  on sonnet because it wants the literal word "mission"; the drafts ask "What is the mall for?".
