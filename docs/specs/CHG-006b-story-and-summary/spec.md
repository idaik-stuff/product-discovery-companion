# Spec: CHG-006b | Block A story line and closing summary

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 3 ("The story stays connected") and section 4 (4.3–4.7), split out of CHG-006 by
section 16 ("Owner decisions", 2026-11-10). Builds on [CHG-006a](../CHG-006a-block-a-step-shape/spec.md).

**Differs from the guide (owner decision, 2026-11-10):** the guide has `guideStep()` return
the story with each step's draft. Here the story is written by its own call, from the cards
said so far only, so it never leans towards the step being prepared.

## Problem and goal

CHG-006a gives every Block A step a paragraph of reasoning, but nothing carries the thread
across steps. The PM has no one-line view of what has been settled so far. When Block A
ends, nothing sums it up for the stakeholder to confirm.

Goal: while in Block A, the tree shows one line, "the story so far", built only from the
cards said up to now. When the PM leaves the last Block A step, the Guide writes a short
closing paragraph from the cards (for whom, which pain, which first bet). The PM reads it
back to the stakeholder. The closing paragraph is written once, flagged when a Block A card
changes afterwards, and rewritten only when the PM asks.

## Scope

Includes:

1. **Story line.**
   - New provider method `tellStory(input)` returns one line built only from the Block A
     cards, which are its only input besides the trigger. Answered cards are stated as facts.
     Assumption cards are worded as assumptions ("I'm assuming…"). It never mentions a step
     that has not happened yet.
   - It is written **in the background after every change to a Block A card**: a new answer,
     a new assumption, or an edit. It is stored on the session (`sessions.story`). A call
     overtaken by a newer change is dropped.
   - With no Block A cards there is no story and no call.
   - The tree shows it in a banner at the top while the current step is in Block A. While a
     newer line is being written, the banner keeps the last one with "updating…". If writing
     fails, the banner keeps the last line and offers **Retry** (`POST /api/sessions/:id/story`).
   - A session from before this change, with Block A cards and no story, gets one written
     the first time its current Block A step is opened.
2. **Closing summary.**
   - New provider method `summarizeBlockA(input)` returns one paragraph of two to five
     sentences. It covers for whom, which pain, and which first bet, built only from Block A
     cards, with assumptions worded as assumptions.
   - It is generated **once, in the background, when the PM leaves step 8** (Next or Skip),
     if the session has no summary yet and Block A has at least one card.
   - From then on, the tree banner shows the summary instead of the story line, under the
     heading "Block A in short", with a hint to read it back to the stakeholder.
   - **Stale:** adding, editing or turning into an assumption any Block A card after the
     summary exists sets `summary_stale`. The banner then shows "Block A changed since this
     was written" and a **Refresh** button.
   - **Refresh** (`POST /api/sessions/:id/summary`) writes it again from the current cards
     and clears the flag. It is never rewritten without the PM asking.
   - **Failure:** if generation fails or times out, no summary is stored, and the banner
     offers **Write summary**, which calls the same endpoint and shows the error.
3. **Provider contract** (`types.ts`). `guideStep()` does not change.
   - `tellStory(input: ProviderInput, options): Promise<string>` and
     `summarizeBlockA(input: ProviderInput, options): Promise<string>`. Their input holds the
     trigger and the Block A cards only, each with its kind and mark. The current step in
     that input is the last Block A step with a card, never a step still to come.
   - `claude-code.ts` adds a schema and a system prompt for each. `simulated.ts` returns
     template text built from the cards.
   - **Validation in code:**
     - `checkStory` rejects an empty line, one longer than 200 characters, or one with a
       line break.
     - `checkSummary` rejects an empty summary or one longer than 800 characters.
     - The number guard covers both. An invalid output is retried once, silently, as in
       CHG-006a.
4. **Prompts** (`prompt.ts`), in our own words. They share these rules:
   - you write what the PM says to the stakeholder, from the cards only;
   - state answered cards as facts and assumptions as assumptions;
   - when an answer disagrees with its proposal, the answer is the truth;
   - never invent a number, quote, date, named place, internal fact or person;
   - use short sentences a person can say out loud.

   `STORY_SYSTEM_PROMPT` adds: one line, only what has been settled so far, nothing about
   what comes next. `SUMMARY_SYSTEM_PROMPT` adds: name for whom, which pain and which
   first bet when the cards hold them, and say plainly what is still open when they don't.
5. **Storage: migration 6**, one transaction, rolled back whole on failure:

   | Table | Change |
   | --- | --- |
   | `sessions` | New columns `story TEXT`, `summary TEXT` and `summary_stale INTEGER NOT NULL DEFAULT 0` |
   | existing data | Nothing is rewritten. Old sessions get a story when a Block A step is next opened; sessions already past step 8 have no summary and show **Write summary** |

   Later changes move up by one: CHG-007 takes migration 7, and so on (guide section 16).
   Guide 4.5 put the story on `step_states`. One story per session is enough now that it no
   longer comes with a step.
6. **Engine and API:**
   - `SessionView` gains `story: { text: string | null; updating: boolean; failed: boolean }`
     and `summary: { text: string; stale: boolean } | null`, plus `summaryPending` while the
     summary is being written.
   - Story and summary calls go through the same timeout, logging (`purpose: "story"` or
     `"summary"`), and discarding of superseded results as other calls.
   - `POST /api/sessions/:id/story` rewrites the story; it is refused with 400 when Block A has
     no cards. `POST /api/sessions/:id/summary` writes or rewrites the summary; it is refused
     with 409 while the current step is in Block A, and with 400 when Block A has no cards.
     Both return the view.
7. **Eval.**
   - Story scenarios: the fridge and the mall after steps 2, 5 and 8 of guide section 5, plus
     one with an assumption card. They print the line, run the number guard, and fail if the
     line names something from a later step (word list per scenario).
   - Summary scenarios: the fridge and the mall after all nine steps.
   - Run on sonnet.
8. **Docs:** architecture overview (flows, data, schema version 6), PRD (CAP-03).

Does not include:

- Any change to the shape of a Block A step, Block B, or the step order (CHG-006a).
- Showing the story or the summary anywhere but the session tree, or exporting them. The
  intent document is CHG-014.
- A per-session output language (Spanish), still a later change.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A Block A step | The PM adds an answer | A story line is written in the background from the cards so far, and the banner shows it |
| AC-02 | A session with no Block A cards | Any Block A step is open | No story call is made and no banner shows |
| AC-03 | The story input | It is built | It holds the trigger and the Block A cards only: no step still to come, no options, no Block B card |
| AC-04 | An assumption card | The story is written | The input marks it as an assumption (eval: the line words it as one) |
| AC-05 | Two changes in quick succession | Both story calls finish | Only the line from the newer change is kept |
| AC-06 | A story that is too long, has a line break, or states a number never said (failure case) | The provider returns it | It is retried once; if it fails again, the banner keeps the last line and offers Retry |
| AC-07 | An edit or a new assumption on a Block A card | It is saved | The story is written again |
| AC-08 | Block A has cards | The PM leaves step 8 with Next or Skip | A summary is written in the background, and the banner shows it under "Block A in short" |
| AC-09 | A session entered at Block B, or a Block A with no cards | The PM leaves step 8, or moves through Block B | No summary is written and no banner shows |
| AC-10 | A summary exists | The PM goes back to step 8 and leaves it again | The summary is not rewritten |
| AC-11 | A summary exists | The PM edits, adds or turns into an assumption a Block A card | The banner shows it changed and offers Refresh; the text stays the same |
| AC-12 | A stale summary | The PM clicks Refresh | It is rewritten from the current cards and is no longer stale |
| AC-13 | Summary generation fails or times out (failure case) | The PM looks at the tree | No summary is stored; Write summary and the error are shown; clicking it retries |
| AC-14 | A Block B step | Its input is built | It never receives the story or the summary |
| AC-15 | A database from before this change | The app starts and a Block A step with cards is opened | Nothing is lost, and a story is written; old sessions past step 8 show Write summary |
| AC-16 | Migration 6 fails partway (failure case) | The app starts | The database is unchanged |
| AC-17 | The story and summary scenarios | `npm run eval:guide` | The checks and the number guard pass; the owner reads the printed output before merge |

## Notes

- **Owner's check after merge (guide section 16):** run one real stakeholder interview.
- **Why a call of its own.** A story returned with a step's draft is written by a model that
  is reasoning about that step, so it tends to lean towards it. Its own call, with only the
  cards as input, keeps it to what was said. It costs one more short call per change; it
  runs in the background and never holds up a step.
- **No error column.** A failed story keeps the last line; a failed summary leaves `summary`
  empty. The error message comes back in the retry call's response, and the in-memory
  `failed` flag drives the banner until the next attempt.
- **What counts as a Block A change:** a new card on steps 0–8, an edit of one (question or
  answer), or an answer emptied into an assumption. Spelling fixes applied in the
  background do not count: they never change meaning (CHG-004).
- **Tests.** Unit: the story and summary checks, and the number guard on both. Engine: the
  story trigger on add, assumption and edit; no call without cards; input isolation;
  superseded results; failure and Retry. Summary: the trigger on Next and Skip and not on a
  second pass, staleness, Refresh, and failure. Storage: migration 6 on a v5 database, and
  rollback. UI: the banner with the story, "updating…", Retry, the summary, stale with
  Refresh, and Write summary. Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- The banner sits at the top of the session tree. In Block A it is "Story so far" (with
  "updating…" and Retry); past Block A it is "Block A in short · read it back to the
  stakeholder" (with Refresh when stale, or Write summary and the error). It shows nothing in
  a session with no Block A cards.
- `SessionView` also carries `summaryError`, the message of the last failed summary, so the
  banner can show it next to Write summary (scope item 2).
- The story prompt first asked for "under 200 characters", and sonnet often wrote 200–210:
  three of seven story scenarios needed the retry, and one failed twice. The prompt now asks
  for at most two sentences, about 20 words, under 160 characters, folding several cards into
  one clause. The code limit stays at 200.
- Verified: `npm run typecheck`, `npm test` (196 tests in 17 files, run three times in a row)
  and `npm run build` pass. The banner was checked in a browser on port 4318 with a scratch
  data folder and the simulated provider: the story line, the summary past step 8, the stale
  warning after a Block A edit, and Refresh.
- **Eval, 2026-11-10, sonnet.** The full set (44 scenarios) ran before the story prompt was
  tightened. The 9 CHG-006b scenarios then ran again with the final prompt:

  | Scenarios | Result | Retries | Median |
  | --- | --- | --- | --- |
  | 7 story lines | 7 of 7 pass | 0 | 2.8 s |
  | 2 summaries | 2 of 2 pass | 0 | 3.1 s |
  | 31 Block A steps (full run, prompt unchanged) | 30 of 31 pass | 0 | 6.2 s |
  | 4 Block B steps (full run, prompt unchanged) | 4 of 4 pass | 0 | 3.3 s |

  For the owner's hand review: no story line names anything from a later step. Assumptions
  are worded as such ("I'm assuming…", "waste is only a belief"). Both summaries name for
  whom, the pain and the first bet, and say what is still open.
- Found in passing, not changed here: the CHG-005 scenario "Step 1 mission, company not
  known" failed once on sonnet. The draft asks "What is the mall for, in your own words?",
  but the old check wants the literal word "mission". The Block A prompt did not change in
  this branch.
