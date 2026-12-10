# Spec: CHG-006a | Block A step shape: a paragraph to say, options to tick

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
sections 3, 4 and 13. Section 16 ("Owner decisions", 2026-11-10) wins where it differs:
it approved the four Block A rule changes and split CHG-006 into this change and CHG-006b
(story line and Block A summary).

## Problem and goal

Block A fails in a real stakeholder interview because the Guide may only ask. Every step
waits for answers the stakeholder often cannot give (mission, why now, why unsolved). The
questions are generic, it feels like an interrogation, and nobody states the reasoning. A
stakeholder expects the PM to bring a point of view.

Goal: every Block A step shows one connected paragraph of reasoning, which the PM reads out
loud, and three to six options to tick. Each option is a proposal (a statement with a
one-line reason) or a question. Only what the PM ticks and adds reaches the tree. Each card
shows who said it: a card with an answer holds the stakeholder's word, and a proposal card
without one is the PM's assumption.

## Scope

Includes:

1. **Rule changes (Block A only, approved 2026-11-10).** Update `AGENTS.md` "Product rules
   that must not break":

   | Rule today | Becomes |
   | --- | --- |
   | Only answered things go in a tree | Everything in a tree is what the person answered, or a PM assumption marked as such |
   | Never name users, actors or facts that were not said | Allowed inside a proposal, with its reason; still forbidden in open questions |
   | Three fixed questions per step | A paragraph plus three to six options, which may be proposals |
   | Suggested hypotheses live only in the question area | A proposal the PM ticks and adds becomes a card |

   Block B keeps every user-interview rule. No invented number, quote, date, named place,
   internal fact or person, anywhere.

2. **What the PM sees in a Block A step** (`Session.tsx`, top to bottom):
   - **Say:** the paragraph, in a block that cannot be ticked.
   - **Options:** the existing tickable list, now three to six items. A proposal shows a
     "proposal" tag and its reason on a second line. A question looks as it does today.
   - The own-question field, relabelled "Or write your own question or statement".
   - The "You'll say" box (was "You'll ask"), showing the first ticked option.
   - The answer box, with an **Agreed** chip above it that fills the box with "Agreed". The
     text stays editable, so the PM can add a nuance.
   - **Add answer:** enabled when the box has text.
   - **Add as my assumption:** enabled when the box is empty and the current option is a
     proposal or an own statement.
   - Previous, Skip and Next, unchanged.

   In the tree: assumption cards have a dashed border and a "my assumption" tag. A counter
   reads, for example, "6 answered, 4 my assumptions". Block B steps look as they do today,
   including their separate "Hypothesis to confirm" item.

3. **Step contract.** Update `purpose` in `app/src/shared/steps.ts` to match:

   | Step | The paragraph covers | The options | Card |
   | --- | --- | --- | --- |
   | 0 Clarify | The intention behind the trigger, and that it can be read in different ways | Alternative readings of the request, as proposals; one question on what remains open | frame |
   | 1 Mission and vision | What the company is for, and how this request connects to it | The company's mission when it is public; two or three alternative missions for this product; at most one question | frame |
   | 2 Business goal | How this kind of company can gain from the request, and that the gains differ | Two or three alternative goals; one guardrail; one question on timing or money | frame |
   | 3 Rationale | The line of argument from the goal to the request | Candidate reasons: why it matters to people, why now, what exists and its gap, the unique strength; one question | frame |
   | 4 Evidence today | Which earlier claims carry the argument | Three questions, each asking whether one claim is data or opinion | evidence |
   | 5 Product goal | Why the goal must be a behavior, not a feature or a business result | Three alternative goals as "Help [who] [do what], so that [impact]"; one question on how success would be noticed | outcome |
   | 6 User types | Who touches the product, and that needs differ by what people are trying to do | Four or five candidate groups, each with what makes its need different; one question on who matters most | userTypes |
   | 7 Suspected pains | The journey of the chosen group, stage by stage | Four or five candidate frictions, each tied to a stage; one question on where it hurts most | hypothesis |
   | 8 Solution in mind | That a solution only makes sense now that the pain is named | Three options that differ in mechanism, each with impact and effort as its reason; one or two questions | idea |

   Rules for the options (in the prompt, checked by the eval):
   - Alternatives differ in substance, not in wording. No one good option and two weak ones.
   - A proposal is one sentence. Its reason is one sentence, taken from what was said or
     from how that kind of business works.
   - A product line is mentioned only when it is public knowledge.
   - Money stance and timing are always questions.
   - A goal is a behavior people show, not a feature or a business result.
   - A user group is defined by what changes its needs (goal, stakes, expertise,
     constraints, frequency), never by age or other demographics.
   - A pain is a friction in the person's words. A missing feature is not a pain.
   - A solution named in the trigger or an answer is one of the three options in step 8.
   - Step 4 is questions only.
   - With no grounded reasoning for a proposal, the Guide writes a question instead and
     still returns at least three options.
   - Qualitative signals only: no market size, percentage or figure that was not said.

4. **Provider contract** (`app/src/server/providers/types.ts`). `suggest()` stays for
   Block B. Add:

   ```ts
   /** Block A, CHG-006a. CHG-006b adds `story`. */
   export interface GuideStep {
     say: string; // one paragraph, two to four sentences
     options: { kind: "proposal" | "question"; text: string; why: string | null }[]; // three to six
   }
   guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep>;
   ```

   - `StepDef` gains `mode: "options" | "questions"`: `options` for steps 0–8 and
     `questions` for 9–11. The engine calls `guideStep()` or `suggest()` by mode.
   - Each item of `ProviderInput.previous` gains `kind` (`question` | `proposal`) and
     `mark` (`answered` | `assumption`).
   - `claude-code.ts` gets a JSON schema and the new system prompt. `simulated.ts` returns
     template text that passes validation, including the fail and timeout modes.
   - **Validation in code** (`checkGuideStep`, next to `checkSuggestions`). The output is
     `invalid-output` when:
     - `say` is empty or longer than 600 characters;
     - there are fewer than three or more than six options, or an option is empty, or two
       options are identical;
     - a proposal has no `why`, or a question does not end with a question mark;
     - step 4 contains a proposal;
     - **number guard:** `say`, an option or a reason contains a number that does not
       appear in the trigger or the cards. It checks digits, percentages and the words
       hundred, thousand, million and billion. Small number words ("one", "two") are
       allowed. It lives in code, like the spelling guard.
   - **One silent retry (owner decision):** when `guideStep()` output fails validation, the
     engine calls it once more without telling the PM. If that fails too, the step shows
     the error with Retry, as today. Timeouts and unavailable errors are not retried.

5. **Prompt** (`prompt.ts`). A new `GUIDE_STEP_SYSTEM_PROMPT`, in our own words, stating:
   - You draft what an experienced PM would say to a decision-maker. The PM says it; you
     never address the stakeholder yourself.
   - Reason first: write the paragraph, then the options that follow from it.
   - The paragraph picks up what was chosen before, gives this step's reasoning and opens
     the options. It never concludes on one answer.
   - Reason from the trigger, the cards, public knowledge of a well-known company, and how
     that kind of business works. For an unknown company, reason from the business type.
   - State answered cards as facts. Word assumption cards as assumptions ("I'm
     assuming…").
   - When a card's answer disagrees with its proposal, the answer is the truth.
   - Never invent a number, quote, date, named place, internal fact or person.
   - Short sentences a person can say out loud, without jargon such as "product family"
     or "value proposition".
   - Fix typos in the trigger silently; never quote it back whole.
   - Return the fewest options that cover the real alternatives the step asks for, never
     more than six.

   The existing prompt stays for Block B; its Block A part is deleted. After reading the eval
   comparison, the owner made sonnet the default model (see Implementation notes).

6. **Storage: migration 5** (`app/src/server/storage/migrations/index.ts`), one
   transaction, rolled back whole on failure:

   | Table | Change |
   | --- | --- |
   | `suggestions` | New column `why TEXT`. Proposals are stored with the existing kind `hypothesis`, so its CHECK stays as it is |
   | `step_states` | New column `say TEXT` |
   | `cards` | New column `kind TEXT NOT NULL DEFAULT 'question'` with CHECK `question` or `proposal` |
   | existing data | Cards keep `kind = question`. Suggestions and step errors of Block A steps not yet reached are deleted, so they are generated in the new shape. Reached steps keep their three questions and hypothesis, which render in the options list, the hypothesis as a proposal without a reason and with no paragraph above |

7. **Engine** (`session-engine.ts`):
   - `addAnswer` on a proposal stores a card with `kind = proposal`, `asked` = the
     proposal, and `answer` = the typed text. An own text with an answer is stored as
     `question` when it ends with "?", and as `proposal` otherwise.
   - New `addAssumption(sessionId, ownStatement?)`: the option being asked must be a
     proposal, or `ownStatement` must be given. It stores a proposal card with an empty
     answer. It is refused with 400 for a question. The spelling check runs on an own
     statement, as on any typed text.
   - `editCard` accepts an empty answer only for a proposal card. Typing an answer into an
     assumption card makes it answered and changes nothing else. Later steps are flagged
     and recalculated as for any changed answer today.
   - The mark is never stored. It is derived: a proposal card with an empty answer is an
     assumption, and every other card is answered.
   - `buildInput` passes `kind` and `mark` per card. **Block B isolation in code (owner
     decision):** for a Block B step, the input leaves out every Block A proposal card,
     answered or not, and every card of steps 7 and 8 (types `hypothesis` and `idea`).
     Today the rule rests on the prompt alone.
   - Generation stores `say` and the options with their `why`. `SessionView` gains the
     current step's `say` and the counts of answered and assumption cards. `Card` gains
     `kind` and `mark`, and `Suggestion` gains `why`.
   - Coming up shows the first option of the next step.
   - Everything else stays: generated once per step, replaceable until reached,
     superseded results discarded, errors with Retry, spelling check on typed text only.

8. **API** (`routes/api.ts`): `POST /api/sessions/:id/assumptions` with an optional
   `{ ownStatement }`. The tick index maximum goes from 3 to 5. The card edit schema allows
   an empty answer, and the engine decides whether it is accepted.

9. **Eval.** Extend `guide-scenarios.json` and `scripts/eval-guide.ts` with
   `minOptions`, `maxOptions`, `mustBeQuestionsOnly` and per-scenario `forbidden` lists,
   which still apply to questions. Add one scenario per Block A step for each of the two
   triggers of guide section 5 ("Design a fridge by Google" and "We want a car park for our
   new mall"), with that section's earlier cards as `previous`. The script prints the
   paragraph and every option with its reason, checks the number guard, and records
   durations. Run it on haiku and on one stronger model so the owner can compare.

10. **Docs.** Update the architecture overview, the PRD (CAP-02, CAP-03 and the rule on what
    goes in a tree) and `AGENTS.md` product rules.

Does not include:

- The "story so far" banner, the `story` field, the Block A summary, `summarizeBlockA()`
  and migration 6. These are CHG-006b.
- A per-session output language (Spanish). It is a later change.
- Any change to Block B steps 9–11, the step order or the step numbers.
- The Block B Opportunities step and its quote check (CHG-007).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Any Block A step | Suggestions arrive | One paragraph and three to six options appear; each proposal shows its tag and reason |
| AC-02 | A ticked proposal | The PM clicks Agreed, then Add answer | A card shows the proposal and "Agreed", with a solid border |
| AC-03 | A ticked proposal | The PM types the stakeholder's words and adds them | The card shows the proposal and those exact words |
| AC-04 | A ticked proposal and an empty answer box | The PM clicks Add as my assumption | A card shows the proposal alone, dashed, tagged "my assumption" |
| AC-05 | A ticked question and an empty answer box | The PM looks for Add as my assumption | It is disabled, and the API refuses the call with 400 |
| AC-06 | An own statement and an empty answer box | The PM clicks Add as my assumption | A proposal card with the statement alone is stored as an assumption |
| AC-07 | An assumption card | The PM edits it and types an answer | The border turns solid and no new card is created |
| AC-08 | An answered card | The PM edits it to an empty answer | It is refused unless the card is a proposal card |
| AC-09 | Options the PM never ticked | The PM moves to the next step | None of them is in the tree |
| AC-10 | Cards of both marks | The tree is shown | The counter shows the right number of answered and assumption cards |
| AC-11 | A step after an assumption card | Its paragraph is generated | The provider input marks that card as an assumption (eval: the paragraph words it as one) |
| AC-12 | A proposal answered with a disagreement | The next step is generated | The input carries the answer; in the eval the paragraph follows the answer, not the proposal |
| AC-13 | Provider output with a number that was never said (failure case) | It is returned twice in a row | The first is retried silently; after the second, the step shows Retry |
| AC-14 | Invalid output once, then valid output | The step is generated | The valid options appear with no error shown |
| AC-15 | A Block B step in a session with Block A proposal cards and step 7–8 cards | Its input is built | None of those cards is in it; Block A question cards still are |
| AC-16 | Block B steps | Suggestions arrive | Behavior is unchanged: three questions and an optional playback hypothesis |
| AC-17 | A session created before this change, on a reached Block A step | It opens | Its old questions and hypothesis still show and can be answered |
| AC-18 | A session created before this change, before step 8 | It moves to an unreached Block A step | That step is generated in the new shape |
| AC-19 | Migration 5 fails partway (failure case) | The app starts | The database is unchanged |
| AC-20 | The eval scenarios for all nine Block A steps, both triggers | `npm run eval:guide` | Option counts, questions-only on step 4, forbidden words and the number guard pass; the owner reads the printed output and the model comparison before merge |

## Notes

- **Before Owner OK:** the owner approves the two worked examples of guide section 5 as
  written, or says which lines change. They become the eval scenarios, so they should be
  settled before the prompt is written.
- **Decisions taken in this spec (2026-11-10):** one silent retry on invalid output; six
  options as the hard limit, with the prompt asking for the fewest that cover the real
  alternatives; Block B isolation filter in code in this change; Spanish deferred; haiku
  stays the default, with the eval comparing it against one stronger model.
- **Retry scope.** The retry covers any `invalid-output` from `guideStep()`, not only the
  number guard, because the mechanism is the same. The worst case is two timeouts long, so
  the eval records the duration of both attempts.
- **Why proposals reuse kind `hypothesis`.** Its CHECK stays, so no table is rebuilt. Old
  CHG-005 hypotheses on reached steps therefore also count as proposals, and Add as my
  assumption works on them. That fits, because they were guesses to confirm.
- **Regeneration after answering an assumption.** Typing a late answer into an assumption
  card counts as a changed answer, so unreached prepared steps are regenerated as today.
  This answers the open question of guide section 15 by keeping current behavior.
- **Latency (NFR-01)** is still open. A Block A output is longer than three questions (the
  last median was about 8 s with haiku), so the eval measures it again before the owner
  sets a limit.
- **Tests.** Unit: `checkGuideStep` (every rejection) and the number guard. Engine:
  `addAnswer` on a proposal, `addAssumption` and its refusal, an own statement, answering an
  assumption by edit, the empty-answer refusal, derived counts, the retry, the Block B
  filter. Storage: migration 5 on a database with old sessions, and rollback. UI: the
  paragraph and options render, Agreed fills the box, both buttons enable correctly, and an
  old-format step still renders. Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide`, tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** The ideas come from deanpeters/Product-Manager-Skills (CC BY-NC-SA 4.0). All
  wording in the prompt, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- The owner's "approved, implement" was taken as approval of the section 5 examples as
  written. They are the 18 new eval scenarios: each step assumes the first option of the step
  before was chosen. Two more check AC-11 (an assumption worded as one) and AC-12 (the
  paragraph follows a nuanced answer). The 15 earlier scenarios stay; in block A their
  `required` patterns now match the paragraph and options.
- Add as my assumption is refused in block B (400), in line with "Block A only". An own text
  ending in "?" can never be an assumption, on screen or through the API.
- A dashed border now means only "my assumption". Step 7–8 cards (CHG-005) were dashed by
  type; they are now solid, and their "stakeholder hypothesis" and "stakeholder idea" tags
  still say they need users to confirm them.
- The block A step header no longer shows the step's purpose under its title: the purpose
  is now a brief for the model ("Paragraph: …. Options: …"), and the paragraph does that job
  on screen. Block B still shows it.
- Agreed moves the focus to the answer box, so a nuance can be typed straight away (found
  while checking the screen in a browser).
- Verified: `npm run typecheck`, `npm test` (168 tests, 15 files) and `npm run build` pass. The
  screen was checked in a browser on port 4318 with a scratch data folder and the simulated
  provider: paragraph, proposal tag and reason, Agreed, the dashed assumption card, the counter
  and Coming up.
- **Eval, 2026-11-10** (`npm run eval:guide`, Claude Code 2.1.317 through `DC_CLAUDE_BIN`, 35
  scenarios, both models run at the same time, so durations are higher than for a single run):

  | Model | Code checks | Retries | Block A median (min–max) | Block B median |
  | --- | --- | --- | --- | --- |
  | sonnet | 35 of 35 pass | 0 | 6.2 s (4.0–8.7 s) | 3.3 s |
  | haiku | 34 of 35 pass | 0 | 11.3 s (7.6–15.1 s) | 7.8 s |

  The haiku failure was the CHG-005 step 7 scenario: its `required` words predate this change,
  and the closing question used "hurts", as the step 7 contract asks ("where it hurts most").
  "hurt" and "friction" were added to that pattern; the scenario was not run again. For the
  owner's hand review: both models reason from how the business works, offer real
  alternatives, word assumptions as assumptions, follow the nuanced answer (AC-12) and invent
  no numbers or places. Haiku's paragraphs often run to five sentences (the rule says two to
  four) and say "I'm assuming" more than needed; sonnet's do so less often. Haiku named
  public Google products (Nest, Google Home) in step 0, which the prompt allows.
- **Model (owner decision, 2026-11-10, after reading the eval):** sonnet becomes the default
  model for Claude Code, and `npm run eval:guide` runs it by default. Haiku and opus stay
  selectable in Settings. A model already chosen in Settings is kept.
- Found in passing, not fixed here: the Claude Code provider reports that expired login as
  "Claude Code reported an error" instead of its "not logged in" message, because its login
  pattern does not match "Failed to authenticate".
