# System architecture

Status: `draft` | Owner: `idaik-stuff` | Validated by / date: `TBD`.

## Actual state

Discovery Companion is a local web app in `app/`, built by
[CHG-002](../specs/CHG-002-live-session/plan.md) following
[ADR-0001](../adr/0001-local-web-app-stack.md). It covers the live session only: products,
sessions with blocks A and B, three suggested questions plus an optional hypothesis to
confirm per step, answers as cards, card editing with review flags, and settings. CHG-003 added
editing (its "Coming up" preview was removed by CHG-021); CHG-005 added the Rationale, Suspected pains and
Solution in mind steps and the hypothesis. CHG-006a reshaped block A: each step is a paragraph
to say plus three to six options (proposals with a reason, or questions); since CHG-032 every
card needs the person's answer. CHG-006b added the story line and the Block A summary in a
banner at the top of the tree. CHG-026 retired Suspected pains and Solution in mind (steps 7
and 8 keep their stored ids, so Block B stays 9 to 12 in storage) and added the stakeholder's
note; CHG-028 made the note step 7 (stored id 7, mode `note`), so Block B is numbered 8 to 11 on
screen. CHG-029 copied the product-sense skill's segmentation, persona and pain points: Block A
ends with Ecosystem (stored 9) and Segments and target (10); Block B is Story (15, CHG-039; it was Persona), Journey
(16), Pain points (17) and Prioritize (18), shown as 6 to 11. CHG-040a: for new sessions, 16 and 17
are the trio's interview board (on screen "Block C · the trio", steps 9 Journey and 10 Opportunities); 18 is not a screen
any more and only receives the cards Finish writes. User types (6), the note (7) and the
earlier Block B (11 to 14 since migration 26) are retired: their cards stay read-only. The flow
order follows the stored ids, so `nextActiveStep` and `previousActiveStep` pass over retired steps,
and a step's block is read from `stepDef(step).block`. It runs on one machine for one PM.

## Context and boundaries

- **PM:** the only user; opens the app in a browser at `http://127.0.0.1:4317`.
- **Local server:** a Node.js process on the PM's machine, reachable only from that machine.
- **Model providers:** Claude Code (default; the local `claude` CLI, which calls Anthropic
  with the PM's Claude Code login) and Simulated (in process, no network; tests and
  development only, shown when `DC_SIMULATED=1`). No API-key provider exists yet.

## Components and dependencies

| Existing component | Responsibility | Interfaces / dependencies | Code or contract path |
| --- | --- | --- | --- |
| Web UI | Products, session screen (tree and question area), settings. CHG-049: `ProductBar` (`block-c.tsx`) on every product screen (Sessions, Tree, C1 to C5, done ✓, greyed with why), fed by `GET /api/products/:id/progress` (stored data only); session states and Continue / Merge / View merge links; a merged session's merge opens read-only (`GET /api/sessions/:id/merge`, a disabled fieldset); Finish merge asks first | Local HTTP API; React, Vite | `app/src/web/` |
| HTTP API | Validates input, maps errors to status codes | Fastify; engine, store, settings | `app/src/server/routes/api.ts` |
| Merge engine (CHG-008a) | Closing sessions, the merge review (Scribe proposals, PM decisions, finish in one transaction), the product tree with derived counters | Store and tree store, provider registry, settings | `app/src/server/engine/merge-engine.ts`, `app/src/server/providers/scribe.ts`, `app/src/server/storage/tree-store.ts` |
| Prioritization engine (CHG-009) | Levels of sibling opportunities, hints assembled in code from the tree, ratings, the target decision with its evidence snapshot, the review notice, who to interview next | Store (prioritization store), merge engine (tree) | `app/src/server/engine/prioritization-engine.ts`, `app/src/server/storage/prioritization-store.ts` |
| Lever wall (CHG-042a) | C3's `prepare` makes, once and in order, the How-might-we line (`howMightWe`), the Explorer's ideas with lever, quote, mechanism, differs and riskiest assumption, the model's pick of three (`pickIdeas`, ticked when nothing is ticked), and the drafts of the ticked options for the table; the target's evidence is what its users said in that stage (`evidenceOf`); ideas keep their lever and answer (migration 33), and `ideation_meta` keeps the line, whether the Explorer ran and the pick | Ideation engine, provider registry | `app/src/server/engine/ideation-engine.ts`, `app/src/server/providers/ideation.ts`, `app/src/web/pages/Ideate.tsx` |
| Critic (CHG-042b) | `critiqueIdeas` checks the ideas on the wall (the target, its quotes and the ideas only); flags, "differs" and dependencies are stored on each idea (migration 34, with `ideation_meta.critic_stale` set when the wall changes); a flagged Explorer idea is drafted again once in `exploreRound`; the independence line is computed in code from the ticked ideas' dependencies | Ideation engine | `app/src/server/engine/ideation-engine.ts`, `app/src/server/providers/ideation.ts` |
| C4 engine (CHG-043) | C4 Assumptions and experiments on what exists: the table (five categories × the ticked options; CHG-053: per cell one suggestion not yet added, from `AssumptionsEngine`'s Devil's Advocate reasons then the Guide's (`candidates`), `suggestAll` running the Guide once per solution with a story map, `addSuggestion` adding a cell's suggestion with its origin and exercise, `preMortem` adding the trio's reason then running the Devil's Advocate; the board's `suggestions` and `help`), the importance × evidence map (CHG-012) with at most 2 test-first per option, the model's pick (`pickCritical`: the target and each option's test-first candidates only, checked by `checkCriticalPick`, stored in `c4_meta`, migration 35) ticking an option with none ticked, one suggested experiment per ticked assumption (`suggestTests`, CHG-013b), what happened and Met? on the test (`tests.outcome`, `tests.met`), and going forward (`chooseMvp`, CHG-030) | Store, assumptions, mapping, testing and ideation engines, provider registry | `app/src/server/engine/c4-engine.ts`, `app/src/server/providers/c4.ts`, `app/src/web/pages/C4.tsx`, `app/src/web/pages/Mvp.tsx` |
| intent.md engine (CHG-046) | C5: one Markdown text per solution decision (migration 36, `intent_md`, earlier texts superseded as versions), assembled in code (`buildIntentMd`) from the tree, the ideation board and MVP, and the solution's experiments (`experimentsOf`); `draftIntentMd` writes two paragraphs (checked by `checkIntentMdProse`); C4's Go forward records the MVP and the solution decision together; the editor previews with `marked` (pinned, raw HTML escaped) | Store, merge, prioritization, ideation and testing engines, provider registry | `app/src/server/engine/intent-md.ts`, `app/src/web/pages/Mvp.tsx` |
| Ideation engine (CHG-010) | The idea board for the target, seeds from the tree, choosing (max three, type warning), the Explorer and solution drafts with isolated inputs, story maps | Store (ideation store), merge and prioritization engines, provider registry | `app/src/server/engine/ideation-engine.ts`, `app/src/server/providers/ideation.ts`, `app/src/server/storage/ideation-store.ts` |
| Assumptions engine (CHG-011) | Assumptions of the chosen solutions: the walk per step, line checks, strategy offers from Block A, the pre-mortem gate, merges that keep links, coverage, and the isolated inputs of the Guide and the Devil's Advocate | Store (assumptions store), merge and ideation engines, provider registry | `app/src/server/engine/assumptions-engine.ts`, `app/src/server/providers/assumptions.ts`, `app/src/server/storage/assumptions-store.ts` |
| Mapping engine (CHG-012) | The importance × evidence map: positions (one per assumption), the test-first rule, the evidence hint built once from stored rows with its suggested side, and the isolated `findEvidence` input | Store (assumptions store), merge and ideation engines, provider registry | `app/src/server/engine/mapping-engine.ts`, `app/src/server/providers/assumptions.ts` |
| Testing engine (CHG-013b) | Test and learning cards for test-first assumptions, the criterion lock, Guide test ideas generated once with an isolated input, Compare, and the solution decision | Store (testing store), ideation engine, provider registry | `app/src/server/engine/testing-engine.ts`, `app/src/server/storage/testing-store.ts`, `app/src/shared/testing.ts` |
| Intent engine (CHG-014) | The intent document per solution decision: facts gathered in code, the Guide's draft checked against them, edits never overwritten, the evidence-changed notice, Markdown export | Store (intent store), merge, prioritization and testing engines, provider registry | `app/src/server/engine/intent-engine.ts`, `app/src/server/storage/intent-store.ts`, `app/src/server/providers/intent.ts`, `app/src/shared/intent.ts` |
| Phase go-back (CHG-050, part 2) | `GoBackEngine`: the popup's list (`preview`) and `goBack` for C2 (`target`) or C4 (`forward`), in one transaction: the current target (`supersedeTarget`) and/or solution decision (`supersedeSolutionDecision`) get `superseded_by = 'go-back'` and `superseded_at` (migration 37; newer decisions now set it too), the target's MVP (`supersedeMvp`) and the decision's intent.md (`supersedeMd`) their `superseded_at`; nothing is deleted; a superseded MVP is read-only (`requireCurrentMvp`); C3's wall and options, assumptions and experiments are untouched | Store | `app/src/server/engine/go-back.ts`, `app/src/web/block-c.tsx` (`GoBackButton`) |
| Undo a merge (CHG-050, part 3) | `UndoMergeEngine`: `preview` and `undo` for a closed session and a step (`closedGoBackTargets`). A pending session reopens. A merged one: a node's maker is the session of its first evidence; later merged sessions with evidence on, nodes under, or contradictions with nodes the undone merges made are undone too, repeatedly; in one transaction their evidence and reviews go (`removeSessionEvidence`, `deleteMergeChoice`), the nodes they made get `removed_at` (migration 38; `listNodes`, `getNode` and `listConflicts` leave them out, `nodeText` still reads them for history), dependants become pending and the session open; a target whose node left or that their merge board chose is superseded through `GoBackEngine.supersede`; then `SessionEngine.goTo` | Store, Session engine, Phase go-back | `app/src/server/engine/undo-merge.ts`, `app/src/web/pages/Session.tsx` (`UndoMergeDialog`) |
| OST view (CHG-013a) | The product tree's branches below each target (solutions, assumptions), built in code from the phase tables, read-only | Store | `app/src/server/engine/ost-view.ts` |
| Rounds (CHG-025, CHG-029) | A round is Segments and target (step 10; step 6 for rounds from before) plus Block B for one target segment: each session's round, the chosen group, the groups explored (with their interviews) and those left for later, all read from stored data | Store | `app/src/server/engine/rounds.ts` |
| Merge board (CHG-040b) | For a session with a finished interview board, the merge review becomes the merge board: `buildMergeBoard` (stored data only) gives the unified stages, one lane per interview of the round, and the merged board as it will be (facts with who said them, opportunities with users and top-for, left-out ones counted from the boards); the Scribe's proposals are applied as they are on Finish; `pickOpportunity` (merged opportunities and product goal only) gives the model's pick, ticked by default; the pick and the PM's choice are stored in `merge_choices` (migration 32); Finish sets the target through the prioritization engine and opens Ideation | Merge engine, Prioritization engine | `app/src/server/engine/merge-board.ts`, `app/src/server/engine/merge-engine.ts`, `app/src/web/merge-board.tsx` |
| Moment and target (CHG-041) | The merge board's two rounds: `buildMergeBoard` also gives each stage's Moment summary and, per stage, the Target rows on the four factors (size, customer per user, market from alternative nodes, company from the product goal, guardrails and rationale, and the evidence: what the opportunity's users said in that stage); `pickMoment` and `pickOpportunity` (that moment only) give the model's picks, ticked by default; CHG-051: `pickOpportunity` also receives each row's Customer and Market data and Company, and returns the four levels per opportunity (`checkPick` drops a level where the column has no data), stored as `picks.levels` and shown as "suggested" until the trio sets one (`choice.ratings`, `null` = emptied); picks, ticks, reasons and factors per stage are kept in `merge_choices`; Finish sets the target and writes the factors as prioritization ratings | Merge engine, Prioritization engine | `app/src/server/engine/merge-board.ts`, `app/src/server/engine/merge-engine.ts`, `app/src/web/merge-board.tsx` |
| Interview board (CHG-040a) | Steps 16 and 17 as the trio's board: one JSON document per session (`interview_boards`, migration 31) with stages, facts, opportunities and the ★ top; `draftJourney` (step 8 cards only; facts checked to be the user's words), `draftOpportunities` (stages, facts, product goal; pains with frequency, severity and the model's advice; the ★ top comes with no covers since 2026-11-17, and the screen shows only "Why the ★?") and `classifyOpportunity` (one typed opportunity, its stage and that stage's facts); Finish writes step 16 to 18 cards for the merge and the wall | Provider registry, Store | `app/src/server/engine/board-engine.ts`, `app/src/shared/board.ts`, `app/src/web/board.tsx` |
| Story interview (CHG-039) | Step 8's opening ("Tell me about the last time") and stories with four parts checked in `checkGuideStep`; after each step 8 card, `judgeStory` (step 8 cards only) marks the parts told and words follow-ups for the missing ones (`checkStoryJudgment`); the PM's marks win; stored in `story_checks` (migration 30) | Provider registry | `app/src/server/engine/session-engine.ts`, `app/src/server/providers/prompt.ts` |
| Framework line (CHG-045) | What the method recommends on each step and Block C screen, and the app's stated departures: fixed texts, no model call | — | `app/src/shared/framework.ts`, `app/src/web/framework.tsx` |
| Session engine | Step order, entry block, shortlist states, cards (always answered, CHG-032), block B isolation, suggestion generation once per step (CHG-048: adding, removing or changing a card of the current step while later steps have answers marks the step changed (in memory, `changedSteps`; the view's `laterChoiceDue`); `next`/`skip` from a changed step need `later` = `regenerate` (later own cards and suggestions go, `BoardEngine.reset` empties the board) or `keep` (later cards flagged), else 409; `shared/regenerate.ts` decides what counts), except Clarify's second round (CHG-044: once round 1 is used, `ensureSuggestions` writes it once and the store appends it with `meta.round` 2; `clarifyRounds`, `clarifyRound2Due` in `shared/steps.ts`; with round 2 unused, a removed or changed round 1 answer drops it; with a round 2 card, the round 1 card cannot be removed); `goTo` (CHG-050, part 1) moves an open session to any earlier step of the flow (`goBackTargets` in `shared/steps.ts`; `previous` is its one-step case), every card kept, a finished board reopened; `removeCard` for the bin on a card of the current step (CHG-035: an option's card goes the way of `unpick`, an own card is deleted, then the same follow-up); an answer that is just "Agreed" (`isAgreed`) is not sent for a spelling check | Store, provider registry, settings | `app/src/server/engine/session-engine.ts` |
| Provider interface and registry | App-owned contract: `guideStep()` (block A: paragraph and three to six options, checked by `checkGuideStep`; step 0 as question/fallback pairs plus a closing question, CHG-016, and two questions that share most of their content words (`clarifyQuestionsOverlap`) are invalid, CHG-036; CHG-044: with `clarifyRound: 2` in the input, Clarify's second round, one or two pairs and nothing else (`clarifyRound2Shape`), none asking again what a step 0 card asked; step 1 as one question and its fallbacks, CHG-017; step 2 as two or three goals, a "Guardrail:" proposal and a question, CHG-019, read by `goalShape`; step 3 as four labelled parts, CHG-020, and `writeThesis()` checked by `checkThesis` (at most 30 words, CHG-036); step 4 as one to three questions, each with its claim label in `meta.claim`, CHG-031, after which the engine adds one "no data" option built in code (`meta.noData`; once added, its card names the claims still open), read by `evidenceShape`; both read by `fallbackShape` in `shared/steps.ts`; step 6 as four or five groups and the question last, CHG-025, read by `userTypesShape`) and `suggest()` (block B: three questions and an optional hypothesis) | Adapters | `app/src/server/providers/types.ts`, `registry.ts` |
| Number guard | Rejects a block A draft that states a number never said (digits, percentages, hundred/thousand/million/billion) | None | `app/src/server/providers/number-guard.ts` |
| Simulated provider | Template questions from the trigger and the interviewee's words | None | `app/src/server/providers/simulated.ts` |
| Claude Code provider | Runs `claude --print` with the chosen model, tools off, JSON schema, login only; one system prompt per block | `claude` CLI | `app/src/server/providers/claude-code.ts`, `prompt.ts` |
| Settings and key store | Provider, model, simulated mode; API key stored and masked | Store | `app/src/server/settings.ts`, `app/src/server/secrets/key-store.ts` |
| Store | All SQL; migrations | `node:sqlite` | `app/src/server/storage/` |
| Spelling service | CHG-022: checks every team-written text saved outside session cards in the background (the stores tell it through `SpellingStore`), applies a spelling-only fix compare-and-set and keeps the original for Undo | Provider `fixSpelling`, `spelling-guard.ts` | `app/src/server/engine/spelling-service.ts`, `storage/spelling-store.ts` |
| Shared types and steps | Types and the fixed step list (block A 0–8, block B 9–11; see CHG-005) | None | `app/src/shared/` |

## Main flows

1. **Open a step:** the UI asks for suggestions; if the step has none, the engine builds the
   provider input from the current session only, calls the selected provider with a 60 s
   limit, and stores the result. They are never regenerated for that step once reached.
   CHG-021: only the current step's suggestions are made; nothing is prepared ahead, so a step
   is built from every card in the session at the moment it opens. A step reached for the
   first time drops suggestions an older version prepared ahead for it.
   - **Block A (CHG-006a):** `guideStep()` returns a paragraph (stored on the step as `say`)
     and three to six options in order; a proposal is stored as kind `hypothesis` with its
     reason in `why`. An invalid draft (validation or number guard) is retried once, silently;
     a second failure shows Retry. Timeouts are not retried.
   - **Block B:** `suggest()` returns three questions (indexes 0–2) and, when the Guide has a
     grounded playback, one hypothesis (index 3, kind `hypothesis`). Its input never contains a
     block A proposal card nor any card of steps 7–8, so users are never led. Step 10's three
     questions are tagged by position (pain, need, desire).
   - **The product-sense steps (CHG-029):** `guideStep()` for 9, 10 and 15 to 18; Block B uses
     `USER_STEP_SYSTEM_PROMPT` (the skill's text, adapted, with credit in [CREDITS.md](../../CREDITS.md)). Each
     proposal carries `meta` (JSON on suggestions and cards): on players and segments the five
     criteria lines, and on two of them the model's pick (with `wrongIf`) and the runner-up
     (CHG-033, read by `modelPick`; kept on the option only, `cardMeta` strips them from the
     card), a segment's two dimensions and segments,
     a pain's stage and letter, a Prioritize row's letter, frequency and severity, or the top
     pain with the letters it covers. The screen draws Segments and target from `gridShape` as a table with labelled axes (CHG-037: rows the primary dimension, columns the secondary). `checkGuideStep` checks each shape (`ecosystemShape`,
     `gridShape`, `openingShape`, `prioritizeShape`): stages and pain letters must be the
     user's own cards. The number guard covers the paragraph and Block A, not Block B
     proposals. A Block B input holds the round's product goal, chosen player and target, then
     this user's Block B cards. Segments and target with no player, Pain points with no stage
     card and Prioritize with no pain card make no provider call ("nothing to build").
   - **Step 12, Opportunities (CHG-007, retired by CHG-029, stored 14):** `guideStep()` with its own prompt and schema. The
     input holds this user's block B cards only, numbered; each statement returns a tag, a
     quote and the positions of its source cards, which code maps to card ids. The quote must
     be an exact substring of a source answer (`checkGuideStep`). With no block B cards, no
     provider is called and the step shows "nothing to build from".
2. **Answer:** ticking builds a shortlist (first ticked = "asking now"); Add answer stores one
   card with what was actually said, in one transaction, as kind `question` or `proposal`. An
   own text overrides the ticked ones (a question if it ends with "?", otherwise a statement).
   Every card needs an answer, and an edit cannot empty it (CHG-032: "Add as my assumption" and
   the card mark are gone). Prompts list each card as "Question: … / Answer: …", never who said
   it or whether it was a proposal.
3. **Move:** Next marks the step done, Skip marks it skipped; unasked ticks are dropped.
   Moving from the last Block A step to the first Block B step returns the block B notice. CHG-026: `nextActiveStep`
   and `previousActiveStep` (`shared/steps.ts`) pass over the retired step 8; old cards of
   steps 7 and 8 are shown read-only and cannot be edited. CHG-028: a `note` step makes no
   suggestions and takes no answers.
4. **Failure:** a provider error is stored on the step and shown with Retry; answering with
   an own question keeps working.
5. **Superseded generations:** a newer request for a step supersedes an older one; superseded
   results are discarded. A reached step's suggestions are fixed. The UI refreshes every 1.5 s
   while spelling, the story line or the summary is being written.
6. **Edit:** changing a card's answer flags every card in later steps and clears later
   suggestions that were not used, so they are generated again from the corrected answers.
   Editing only the question text changes nothing else.
7. **Spelling (CHG-004):** a new answer, own question or edit is stored as typed and marked
   "pending"; in the background the provider fixes spelling only, and
   `engine/spelling-guard.ts` accepts the result only if it differs by spelling (same words,
   numbers and order). The typed text is kept for Show original and Undo. A late result is
   dropped if the PM changed the card meanwhile. CHG-027: the same call (`checkWriting()`) also
   returns a grammar suggestion per text (CHG-038: and an English translation when the text is
   not in English; `writingSuggestion()` keeps the translation first, through
   `translationSuggestion()`: same digits, no new line break; stored in the same table with
   `kind = 'translation'`, migration 29); `isGrammarOnlyChange()` keeps a grammar fix only if at most three
   function words change (no negation, number or content word). It is stored in
   `grammar_suggestions` for the card's question or answer (only texts the PM typed) or for a
   CHG-022 team text, and shown as "Did you mean…" with Use it (compare-and-set, kept for Undo,
   not an edit) and Keep mine (`/api/grammar`).
8. **Delete:** deleting a session removes its steps, suggestions and cards; deleting a product
   removes all its sessions. It is permanent (no trash) and the UI asks first. Background work
   for a deleted session is discarded.
9. **Story line (CHG-006b):** after every change to a block A card (answer, assumption, edit;
   after its spelling check), the engine calls `tellStory()` in the background with the
   trigger and the block A cards only, and stores one line on the session. A call overtaken by
   a newer change is dropped. While in block A, the tree banner shows it; a failure keeps the
   last line and offers Retry (`POST /api/sessions/:id/story`).
10. **Block A summary (CHG-006b):** leaving the last Block A step (Segments and target, stored 10, since CHG-029; Next or Skip) calls `summarizeBlockA()`, `writeThesis()` (CHG-020)
    once, in the background, when block A has cards and no summary exists. Past block A the
    banner shows it. A later block A change sets `summary_stale`; the PM rewrites it with
    Refresh (`POST /api/sessions/:id/summary`), never automatically. A failure stores nothing
    and the banner offers Write summary with the error. Neither the story nor the summary ever
    reaches a block B prompt.
11. **Close and merge (CHG-008a):** Close session moves a session from `open` to `pending`
    (or straight to `merged` with no cards); a pending one can be reopened, and a closed one
    cannot be edited. The merge review calls the Scribe (`proposeMerge()`) once with this
    product's tree and the session's cards. `scribe.ts` checks every id and kind, and a bad
    item becomes `new`; two failures make every card `new`. The PM's decisions are saved per
    card. Finish applies them in one transaction: same → evidence, new or child → a node,
    and a parent card resolved in a second pass. The tree derives marks and counters (distinct
    user sessions). Deleting a session removes its evidence and flags empty nodes.
12. **Suspected pains, coverage, contradictions (CHG-008b):** a user's opportunity accepted as
    `same` as a `suspected` node turns it into an opportunity (`was_suspected` stays). The tree
    derives each suspected pain's state: heard from N users, not heard yet, or contradicted
    (an open pair whose other side has a user). A `conflict` creates the opposite node next
    to its target plus a `conflicts` row; the PM marks pairs resolved or reopens them.
    Coverage counts Block B sessions per `user_type` node (`sessions.user_type_node_id`).
12b. **Stakeholder's note (CHG-026, CHG-028; retired by CHG-029: notes already kept still show, read-only):** one row per round in `stakeholder_notes` (one
    paragraph, `text`, and the group it was written for). It is written at step 7 of the round's
    own session (`PUT /api/sessions/:id/note` with `{ text }`, on leaving the box and on Next)
    and read by `engine/stakeholder-notes.ts` (`GET /api/products/:id/stakeholder-notes`) for the
    product tree (under the user type node), Prioritization and Ideation. It is not a card, so no
    provider input, merge or tree node is ever built from it. Its text is spelling-checked like
    other team texts (`note.text`).
12c. **Merge review of an interview (CHG-029):** Prioritize cards (step 18) are not merged as
    nodes. Their top pain (`topPainOf`) orders the review: the pain card with the top letter
    first, then the pains it covers, proposed as children of it unless the Scribe placed them on
    an existing node; `MergeReview.topPainCardId` marks it. Ecosystem and Persona cards become
    context, the target segment a user type, a stage a moment and a pain an opportunity.
12d. **Block C (CHG-030):** a bar on the product tree, Prioritization, Ideation, the solution
    page, Assumptions, Map, Tests and Intent links C1 The wall, C2 Target, C3 Options, C4
    Assumptions and experiments (`#/products/:id/c4`, CHG-043) and C5 intent.md (`#/products/:id/mvp`, CHG-046) (`GET /api/products/:id/block-c`, ticks read from stored data). The
    wall (`#/products/:id/wall`, `GET /api/products/:id/wall`, `engine/wall.ts`) groups the tree's
    pains under their stage, a covered pain on its top pain's post-it, each with users heard from,
    top-pain count and the Prioritize ratings of its users (`painFacts`, also in Prioritization's
    Customer hints); "Choose as target" opens `#/products/:id/prioritize/:nodeId` with the row
    selected. `describeSolution` also returns user impact and effort (`solutions.impact`,
    `solutions.effort`, JSON with `suggested`); Ideation shows them in a comparison table. Choosing
    the MVP (`POST /api/products/:id/mvp`) supersedes the current one (`mvps.superseded_at`), builds
    the closing line in code (`closingLine`) and calls `draftMvp` once; its items (`mvp_items`:
    features, exclusions, risks with mitigations) are suggested until edited, and Draft again
    replaces only those. A risk becomes a team assumption (`exercise = premortem`) on the PM's
    click. Assumptions lists the MVP first.
13. **Prioritization (CHG-009):** the page walks the tree one level at a time (moments, then
    their opportunities, then children; unconfirmed suspected pains at the top). Hints are
    built in code from counters, quotes, alternatives and Block A nodes, with no model call. Ratings are stored per criterion with no score.
    Choose needs a user quote and a reason; it supersedes the current target and stores an
    evidence snapshot, which later drives "review the decision?".
14. **Ideation (CHG-010):** the board belongs to the target opportunity. Seeds are copied once
    from `idea` nodes. `exploreSolutions()` gets only the target, its quotes, goals and
    guardrails (goal nodes that read as a limit). `describeSolution()` gets one solution and
    the target, and returns how it solves, four to seven steps, and a guardrail index; code
    builds the warning from that guardrail's words. Drafts stay "suggested" until edited.
15. **Assumptions (CHG-011):** the page lists the chosen solutions. `suggestAssumptions()` gets
    one solution, its story map (numbered), the target and the goals, and returns suggestions
    or a reason for none per step plus two line checks; code checks every step appears once.
    `preMortem()` is called only once a team pre-mortem reason exists and gets the solution,
    its story map and the target's evidence rows; it returns three to six reasons. Both answers
    are kept in memory per solution until the PM adds some. The node of the step 4 "no data"
    card (CHG-031) is offered as one viability strategy assumption linked to it (CHG-032). A merge moves the
    duplicate's links to the kept one and hides it (`merged_into`).
16. **Mapping (CHG-012):** the map shows the assumptions linked to chosen solutions. Selecting
    one without a hint calls `findEvidence()` with its text and the product's evidence rows
    (numbered; the step 4 "no data" card is left out, since it says there is nothing behind a
    belief). The model returns row numbers
    and supports/contradicts; code stores the row ids and computes the suggested side (a user
    row → some evidence, otherwise little). Editing the text clears the hint. Test first is
    allowed only in the important, little-evidence quadrant; moving out unticks it.
17. **The complete OST in the product tree (CHG-013a):** `GET /api/products/:id/ost` calls
    `buildOst()`, which reads the decisions, ideas, solutions, assumptions and positions and
    returns one branch per opportunity that is or was the target (current first, then earlier
    targets, newest first): its ideas with the chosen ones first, and under each chosen one its
    assumptions with category, quadrant, test first, test once and, for a strategy assumption,
    its Block A node's text. Nothing is copied into `tree_nodes` and no model is called, so the
    interview tree and its counters are unchanged. The tree page draws the branches below their
    opportunity (Simple: chosen solutions and test-first assumptions; Full: everything), earlier
    targets greyed and collapsed. Items link to their pages; `#/products/:id/assumptions/:solutionId`
    and `#/products/:id/map/:solutionId` open those pages on that solution.
18. **Assumption testing (CHG-013b):** the testing page (`#/products/:id/tests[/:solutionId]`)
    lists the test-first assumptions of the chosen solutions. A test card holds a type, a plan,
    who takes part and a criterion "at least N of M" (checked in code, 0 < N ≤ M). Start test
    fixes the criterion; Change criterion keeps the original once. `suggestTests()` gets one
    assumption, its solution with "how it solves", its story step and the target; it returns
    one to three ideas (checked; retried once), stored once per assumption in
    `test_suggestions` and cleared when the assumption's text changes. Use copies an idea into a
    Planned card marked suggested until edited. The learning card records N of M and what was
    learned; criterion met (`shared/testing.ts`: at least M people and a share of at least N/M)
    preselects the verdict, which stays the PM's, with its history. Compare counts each
    solution's supported, refuted and open assumptions (a shared one counts for each). Choosing
    which solution goes forward, or none, writes a `decisions` row of kind `solution` on the
    target's node; it supersedes the previous one and warns about refuted or open assumptions
    without blocking. The map shows each assumption's latest verdict, and the product tree shows
    tests under assumptions and marks the solution going forward. Deleting an assumption with
    tests needs `?confirm=1` (409 otherwise, naming how many); a merge moves its tests.
19. **Intent document (CHG-014):** Ready to build (`#/products/:id/intent`, offered once a
    solution goes forward) makes one document per solution decision. `gather()` collects numbered
    facts per section from stored data (the target and its user quotes, user types and moment,
    Block A strategy, the solution, its story map, its tests, Supported criteria, guardrails,
    assumptions not Supported, and the decisions). `draftIntent()` gets only those facts and
    returns nine sections with the fact numbers they use; code checks sections, numbers,
    quotes and unsaid numbers (retried once; else Retry or Start from the facts). Each section
    stores copies of the facts it cites; an edited section is never overwritten. GET compares
    today's facts with the stored snapshot and lists the changes; Draft again regathers and
    redrafts only suggested sections. A document of a superseded decision is read-only.
    Export: `GET /api/intent/:id/markdown` (title, "what and why" line, sections, Sources).
20. **Closing the loop (CHG-015a):** a learning card needs a decision: continue, adjust or drop
    (preselected from the verdict in `shared/testing.ts`; cards saved earlier show "no decision
    yet"). Drop sets `solutions.dropped_at` on every chosen solution the assumption belongs to;
    Compare greys them, `choose()` refuses them, and Restore clears it. When every chosen
    solution is dropped, the page links back to ideation (nothing is decided). Move to Some
    evidence places a Supported, continued assumption on the map only on the PM's click; the
    testing page keeps listing tested assumptions after they leave the test-first quadrant. A
    learning card can question the opportunity, with a reason: the testing page links to
    prioritization and the CHG-009 "review the decision?" notice names it; the target never
    changes by itself. No model call.
21. **Pains from tests into the tree (CHG-015b):** on a learned card, "Add what people said to
    the tree" takes one person and their statements (exact words plus the opportunity). The
    engine creates a Block B session with `source = 'test'` and `test_id`, one step 12 proposal
    card per statement (the words as its answer), and closes it (pending). It goes through the
    normal merge review, so the Scribe sees it like an interview. The tree read marks its
    evidence `fromTest` and leaves test sessions out of the user counters, "heard from N users"
    and coverage.
22. **Rounds (CHG-025; CHG-029: the target segment of step 10 is the round's user type, a new
    round opens at step 10 with steps 0 to 5 and 9 copied and the same grid, and cells other
    rounds chose are locked as explored; the text below describes the step 6 rounds from before):** step 6 offers four or five groups and the question last
    (`userTypesShape`); once one group has a card, or the PM wrote their own, the others are
    locked ("later round"). Past step 12, the session shows What next: "Another user of this
    type" (`POST /api/sessions/:id/next-interview`) creates a Block B session linked to the same
    round; "Another user type" (`POST /api/sessions/:id/new-round`) creates a session that opens at
    step 6 with the round's step 0–5 cards copied (`copied_from`, read-only, never merged again)
    and links it to itself. When step 6 is generated in a session with a round, the groups other
    rounds offered and nobody chose are appended (`earlier`). Coverage counts a session with no
    user type set for its round's group: the node its step 6 card became, or the group's text
    until it is merged. The merge review stays the PM's button.

## Data and invariants

SQLite file `discovery.db` in `%APPDATA%\discovery-companion` (or `DC_DATA_DIR`). Tables:
products, sessions, step states (with `reached`), suggestions (with `kind`: question or
hypothesis; `why` for a block A proposal; `tag`, `quote`, `source_card_ids` for step 10 and
step 12), step states also hold `say` (the block A
paragraph), cards (with `kind`: question or proposal, `edited_at`, `flagged`, `spelling`,
`original_asked`, `original_answer`, and, from CHG-007, `tag`, `quote`, `source_card_ids`),
settings; sessions also hold `story`, `summary` and
`summary_stale` (CHG-006b); schema version in `PRAGMA user_version` (currently 25; migration 4
renumbered steps for CHG-005, migration 5 added the CHG-006a columns and cleared block A steps
not yet reached, migration 6 added the CHG-006b columns, migration 7 added step 12 and the CHG-007 columns and
moved finished sessions from 12 to 13, migration 8 added the product tree: `tree_nodes`,
`evidence`, `merge_items`, and `sessions.closed_at`/`merge_state`; migration 9 added
`conflicts`, `tree_nodes.was_suspected`, `sessions.user_type_node_id`, and rebuilt
`merge_items` so proposals accept `conflict`; migration 10 added `ratings` and `decisions`; migration 11 added `ideas`, `solutions` and
`story_steps`; migration 12 added `assumptions` and `assumption_solutions`; migration 13 added
`assumption_positions`; migration 14 added `tests`, `test_suggestions` and
`decisions.solution_id`; migration 15 added `intent_documents` and `intent_sections`; migration 16 added `tests.decision`, `tests.questions_opportunity`, `tests.questions_reason` and `solutions.dropped_at`; migration 17 added `sessions.source` and `sessions.test_id`; migration 18 added `cards.question` and fills it for existing fallback cards in code, through the migration's optional `run(db)` step; migration 19 added `cards.suggestion_idx`, the option a card came from, for Change my pick; migration 20 added `suggestions.part`, `suggestions.stale` and `cards.part` for the Rationale parts and thesis; migration 21 added `spelling_fixes`, the originals of CHG-022 spelling fixes to team-written texts); migration 22 added `sessions.round_session_id`, `cards.copied_from` and `suggestions.earlier` (CHG-025); migration 23 added `stakeholder_notes` and moved sessions standing on step 7 or 8 to step 9 (CHG-026); migration 24 added `grammar_suggestions` (CHG-027); migration 25 made the stakeholder's note one paragraph (`stakeholder_notes.text`, from the old pains and solution) (CHG-028); migration 27 added `solutions.impact`, `solutions.effort`, `mvps` and `mvp_items` (CHG-030); migration 26 added `suggestions.meta` and `cards.meta`, moved the old Block B steps 9 to 12 to 11 to 14, added the new steps' rows, and moved sessions standing on User types or the note to Ecosystem and those in the old Block B to Persona (a finished session is 19) (CHG-029); migration 28 added `sessions.user_person`, who the PM talks to in Block B of a session that started in Block A; Block B cards are merged with that person, and no card is added there until it is written (CHG-034). Invariants: a card exists only for an added answer
or, in block A, a proposal the PM added as their assumption; only a proposal card may have an
empty answer; a step's suggestions are written once; sessions never read other sessions.

## Security and privacy

- Server binds to `127.0.0.1` only; no accounts.
- The API key is write-only through the API, returned only masked, excluded from provider
  input and logs, and stored unencrypted in the local database (see limitations).
- The Claude Code child process gets an environment without `ANTHROPIC_*` and inherited
  Claude Code session variables, so it uses the PM's login and never a key.
- With Claude Code, the current session's trigger and answers go to Anthropic; with
  Simulated, nothing leaves the machine.

## Quality and testing strategy

Vitest covers storage, engine, providers, the HTTP API and the UI (UI tests run the real
server in memory). `npm run eval:guide` checks Claude Code output against a scenario set: words
that were not said, option counts and questions-only steps in block A, and required patterns;
it prints every paragraph, option and reason for the owner to read (manual run, needs a
logged-in CLI; on Windows `findClaude` locates `claude.exe` (PATH, behind the npm shim, or the
native installer's folder), since Node does not start `.cmd` shims; `DC_CLAUDE_BIN` overrides it). Commands are in the
[README](../../README.md#commands). CI runs typecheck, tests and build on every pull request.

## Observability and operations

The server logs one line per provider call with provider, model, step, purpose (current,
prepare, spelling, story or summary), duration and outcome (ok, discarded, or an error code), without session content or
keys.

## Deployment and recovery

Not deployed: run locally with `npm start` in `app/`. Recovery: stop the app; the data
folder can be backed up by copying `discovery.db` while the app is stopped.

## Relevant decisions

[ADR-0001](../adr/0001-local-web-app-stack.md): accepted and implemented by CHG-002.

## Systemic limitations and debt

| Known limitation | Impact | Mitigation / owner | Tracking reference |
| --- | --- | --- | --- |
| API key stored unencrypted in the local database | Anyone with access to the PM's user folder can read it | Move to the OS keychain before an API-key provider ships; idaik-stuff | ADR-0001 consequences |
| Claude Code calls include CLI start-up (several seconds) | Slower suggestions than an API call | API-key provider later; latency threshold open in the PRD | CHG-002 AC-18 |
