# Repository instructions

Discovery Companion: a local web app that guides a PM through continuous product discovery
(Opportunity Solution Tree). Code lives in `app/`. The owner is `idaik-stuff`.

## Sources of truth

- Product behavior: the owner's design document, then [brief](docs/product/brief.md),
  [MVP](docs/product/mvp.md) and [PRD](docs/product/prd.md).
- Existing system: [architecture](docs/architecture/overview.md) and [ADRs](docs/adr/).
- Agreed changes: `docs/specs/<id>/spec.md`.

## How we work (lightweight)

- One branch per change (for example `chg-003-card-editing`), integrated through a pull
  request. Never commit to `main`; the owner merges.
- New feature or user-visible flow: write a short spec from
  [the template](docs/templates/spec.md) (problem, scope, acceptance criteria, notes) and get
  the owner's OK before coding. Technical decisions go in its Notes; write an ADR only for a
  big, lasting decision such as a stack change.
- Small fix or adjustment: no spec; describe it and how it was checked in the PR.
- Implement only after the owner says so. Do not expand scope silently.
- Before opening a PR, in `app/`: `npm run typecheck`, `npm test`, `npm run build`. Add or
  update tests with the behavior. CI runs the same checks.
- When changing the Guide prompt or a provider, also run `npm run eval:guide` (needs a
  logged-in `claude` CLI) and show the owner the questions.
- Keep the architecture overview and PRD capabilities current when what exists changes.
- Write all repository artifacts (docs, code, comments, commits) in English.

## Product rules that must not break

- Teresa Torres' Opportunity Solution Tree is the foundation. The tool adapts its form, never
  its principles: a desired outcome at the root; opportunities are customer needs, pains and
  desires found in story-based interviews about past behavior (not solutions in disguise);
  one target opportunity at a time; several solutions compared for it; their assumptions
  identified and tested with small, fast tests; a continuous, weekly cadence for the product
  trio. Check every idea and spec against these, and state any departure and its reason.
- A guide, never automation: AI output is always a suggestion the PM can change or ignore.
  Nothing reaches a tree unless the PM ticks it and adds it.
- Everything in a tree is what the person answered (CHG-032: a PM's assumption counts only once
  the stakeholder confirms or changes it; there is no "my assumption" card). The PM is
  responsible for what is written in the tree, even against Torres (owner, 2026-11-13): an
  answer, the user's included, may be the PM's applied English translation (CHG-038); the app
  does not refuse it. Suggestions never
  change on their own while the PM is on a step: a new round is generated only by the PM's action
  (CHG-044: Clarify's second round, after the first answer), and what is already shown stays.
- Neutral input (CHG-032): every card reaches a model as a question and its answer, never saying
  who said it or whether it was a proposal. Only the block line (stakeholder or user) stays, so the
  model words its questions for the person in the room.
- Block A (CHG-006a): each step is a paragraph the PM says plus options. A proposal may name
  users, actors or facts that were not said, with its reason; open questions may not.
- The product-sense structure (CHG-029, copied from deanpeters' `product-sense-interview-answer`,
  CC BY-NC-SA 4.0; keep the credit in [CREDITS.md](CREDITS.md), and never name it on screen). Block A ends with step 6 Ecosystem (players, one chosen, or the PM's own) and step 7
  Segments and target (two independent dimensions that change needs, never demographics, at most
  2×3, as a list that names the dimensions; one segment is the round's user type). CHG-033: no
  ratings; in both steps the model compares every option on five criteria (goal, size, why us,
  problem strength, learn soon), shows its pick, a runner-up and what would make the pick wrong,
  openly, as a suggestion: nothing is pre-ticked, and the pick, the criteria and the runner-up
  never reach a card, the tree or a later prompt. Block B, with a user of that
  segment: step 8 Story (CHG-039: the story interview, opening "Tell me about the last time…", stories as proposals with their four parts checked in code, the model judges the parts told and the PM corrects them). Block B receives only the round's product goal, chosen player and target segment
  from Block A, never an unchosen proposal, the story, the summary or the stakeholder's note.
- The interview board (CHG-040a): right after each interview, steps 9 and 10 belong to the trio,
  not the user (stored 16 and 17; the former step 11 is part of step 10). Step 9: the model
  proposes 4–6 stages with what the user said under each, excerpts checked in code to be the
  user's words (from the step 8 cards only); a fact the trio types that is not in the story is
  kept with a warning. Step 10 Opportunities: the model proposes needs, pains and desires from the story (never solutions), each with its kind and
  on a stage with a frequency and a severity, and advises openly which it would tick and its ★ top
  (the biggest impact on the product goal). CHG-047 (owner's decision, an exception to "nothing
  pre-ticked"): the ones it would tick come ticked and its ★ top comes as the top, once when the
  draft arrives, said openly on the board; one ★ is active, every other ticked card shows a greyed
  ☆ that makes it the top. The advice's reasons never reach a card, the tree or a prompt. Only what
  the trio has ticked when it finishes counts. An opportunity the
  trio adds is classified by the model (need, pain, desire, or solution; the trio may change
  need, pain and desire); a solution cannot be ticked. The ★ top is any ticked need, pain or
  desire. What the model proposed has no mark; what the team wrote or changed shows the person
  icon. Finish turns the board into cards: stages, facts (context), ticked opportunities with their
  kind, and step 11 cards for frequency, severity and the ★ top (never nodes). Sessions with step
  9 to 11 cards from before keep the old steps, read-only.
- Block A proposes no pains and no solutions (CHG-026). User types (stored 6), the
  stakeholder's note (7, CHG-028), Solution in mind (8) and the earlier Block B steps (11 to 14)
  are retired by CHG-029: their cards stay read-only. Notes already kept are never evidence: they
  never reach the tree's nodes, a merge, Block B or any model, and still show as context in the
  product tree, Prioritization and Ideation.
- Block B proposals (CHG-029, owner's decision; since CHG-040a only step 8): the step opens with an
  open question, and the proposed stories sit under it as "If no answer", with a warning that
  saying them leads the user. A proposal the user
  reacted to becomes a card with their reaction as its answer, with no extra mark; confirming it
  is the PM's responsibility. A proposal the user did not react
  to stays out of the tree. Prioritize cards are not merged as nodes: the ★ top comes first in
  the merge review and the opportunities it covers are proposed under it (CHG-040a: a board's
  opportunities and facts are proposed under their stage).
- Departure from OST, stated once (CHG-029, owner's decision; reduced by CHG-040a): Torres and the
  Mom Test take everything from the user's own story; here stories are proposed to the user at
  step 8 when they have none. The open question first, the warning and "only what the user
  reacted to" are the safeguards. Since CHG-040a, stages and pains are proposed to the trio, not
  the user, as Torres' interview snapshot does. The OST shape stays: an outcome at the root, opportunities from users
  under it, one target chosen later in Prioritization, and solutions by the trio.
- Nothing invented: no number, quote, date, named place or internal fact that was not said
  (checked in code by the number guard for block A and every paragraph). Exception (CHG-029):
  Block B proposals may name a person, an age, a family or a routine, as the skill does.
  CHG-040a: the board's facts are the user's words (checked in code).
- A provider receives only the current session, plus its own product's tree during a merge
  (CHG-008a). Products never mix.
- Nothing reaches a product tree without the PM's decision in the merge review. Exception
  (CHG-040b, owner's decision): for a session with an interview board, what goes in is what the
  trio ticked on the board, and the merge applies the Scribe's fits as they are (same, under a
  stage, new, conflict pairs), shown before Finish on the merge board (two tabs: by interview, and
  the merged board with left-out opportunities counted, never as nodes) and listed in "What the
  merge changed"; undoing a fit comes later. CHG-041: the target is chosen on that board in two
  rounds, siblings only. On the Merged board tab one moment (stage) is ticked, from a Moment row
  (opportunities, users with one here, top for, worst severity); on the Target tab, the ticked
  moment's opportunities on Torres' four factors (High/Medium/Low set by the trio, hints built in
  code, "?" when none, no score), and the one ticked is the target. In both rounds the model's
  pick comes ticked (an exception to "nothing pre-ticked", as CHG-047's step 10), said openly with "Why?" and
  "Could be wrong if"; the PM may tick another, and a target the PM ticks needs the PM's why.
  `pickMoment` receives only the moments' summaries and the product goal; `pickOpportunity` only
  the ticked moment's opportunities and the product goal. Each tab has its own fixed legend.
  "Finish merge → find solutions" makes it the product's target (a CHG-009 decision), saves the
  four factors as its ratings, and opens Ideation. A merge
  `same` keeps the node's kind, except a user's opportunity confirming a stakeholder's
  suspected pain (CHG-008b; only nodes from before CHG-026, none are made now). Contradictions are kept as pairs, never resolved automatically.
- Prioritization (CHG-009): no score; hints only from tree data ("?" when none); a target
  opportunity needs a user quote and a reason; decisions are superseded, never changed or
  deleted, and the tool only asks to review them.
- Ideation (CHG-010): seeds from the tree are never pre-selected; at most three ideas are
  chosen; the Solution Explorer never receives the team's, users' or stakeholders' ideas,
  and a solution's draft never receives other ideas or solutions; drafts stay "suggested"
  until the PM edits them. CHG-042a (owner's decisions): C3 shows the product goal and the target
  on top and a "How might we…" line written by the model (`howMightWe`: the target, what its users
  said and the product goal only; marked as the model's until the trio rewrites it). Ideas sit on
  the lever wall (Information, Decision, Before); interview ideas wait in "From the interviews ·
  place them" until the trio places them. The Explorer runs from the start (once per target, again
  only on "Ask the Explorer") and gives each idea its lever, the quote it answers (by number,
  checked in code), its mechanism (no two share lever and mechanism), how it differs and its
  riskiest assumption. The model's pick of three different approaches (`pickIdeas`: the ideas on
  the wall with their levers, the target and the product goal) comes ticked when nothing is
  ticked yet, and again only on "Pick again": an exception to "never pre-selected"; one per column
  is a suggestion, never enforced; ideas said in interviews are never pre-ticked. The three
  options show in a table (how it solves, story map), then "Next: Assumptions →". CHG-042b: a
  critic (`critiqueIdeas`: the target, what its users said and the ideas on the wall; it never
  writes an idea) checks every idea: not the target's moment, doesn't answer the target, a feature
  of another, the same as another (warnings worded in code, never blocking). An Explorer idea it
  flags is drafted again once (one more Explorer call), then not shown. It proposes the lever and
  the quote of an unplaced idea (the trio can change them), gives each option's "Differs", and its
  dependencies give the independence line under the table. It runs again when the wall changes.
  Departure, stated once: the critic is a model call that sees the team's ideas; it only warns.
- Block C (CHG-030): the trio's session on the tree, run by the PM on a screen share (no logins;
  the server stays on `127.0.0.1`). C1 the wall is read-only and built from stored data only (no
  model): pains with users heard from, how many chose them first, and their frequency and
  severity. CHG-043: the order is C1 · C2 · C3 Options · C4 Assumptions and experiments · C5 MVP.
  C4 has three views: the table (five categories × the options, write only, no checks), the
  importance × evidence matrix (the trio places each one; 1 or 2 critical per option, ticked only in
  "test first"; the model's pick, `pickCritical`, receives only the target and each option's
  test-first candidates and comes ticked when an option has none ticked, said openly: an exception
  to "nothing pre-ticked"), and the experiments (one per ticked assumption, from `suggestTests`:
  no code, 48–72 hours, real behaviour, "at least N of M"; "suggested" until edited; what happened
  and Met? are the trio's and never go to a model). Impact and effort (High/Medium/Low with why)
  are compared there per option to break a tie, drafted in `describeSolution` and "suggested"
  until the PM sets them. The solution that goes forward (radio and why) is one decision (CHG-046):
  the MVP and the solution going forward. The MVP is the trio's first bet, never a verdict: the
  other options are kept ("kept, not now") and stay testable. `draftMvp` receives the MVP solution,
  its story map, the target, the goals, the guardrails and (CHG-046) its own experiments only, never
  other options, other assumptions or the stakeholder's note. Another MVP supersedes the earlier
  one, which stays in the log.
- C5 intent.md (CHG-046): the input for building the MVP, one Markdown text per solution decision,
  starting with the owner's header (`id: INTENT-001` numbered per product, `title`, `status: draft`
  until the PM sets approved, `owner` left for the PM), drafted once in code from stored data (Block A's answers, the target and its quotes, the story
  map, the MVP items, the experiments, untested assumptions, guardrails, the decision trail).
  `draftIntentMd` writes only "How we got here" and the main hypothesis; it receives Block A's
  answers, the target and its quotes, the solution, its story map and its own experiments only
  (checked: no unsaid number or quote; it never gives a verdict). Departure, owner's decision
  (2026-11-14): this solution's experiments (assumption, plan, criterion, whether run, What
  happened, Met?) reach `draftMvp` and `draftIntentMd`, an exception to CHG-013b; never the other
  options' experiments, participants, test quotes not in the tree, the history or another
  product's data. The document is clean, on screen and in the file: nothing says who wrote what;
  the PM validates and edits all of it and is responsible for it. The only mark is an on-screen
  ⚠ when experiments are not run or not met (never in the file, never blocking). The PM's text is
  never changed by the app; "Draft again" (confirmed) keeps the earlier text as a version.
- Assumptions (CHG-011): Guide suggestions and Devil's Advocate reasons stay in their panel
  until the PM adds them; the Guide receives only one solution, its story map, the target and
  the goals, never a written assumption or another solution; the Devil's Advocate opens only
  after a team pre-mortem reason and receives the solution, its story map and the target's
  evidence, never the team's or the Guide's assumptions.
- Mapping (CHG-012): the PM places every assumption; the hint suggests only the evidence side
  (never importance), from rows shown as stored (quotes never come from the model);
  `findEvidence` receives one assumption and its own product's evidence rows only; test first
  only in the important, little-evidence quadrant.
- Testing (CHG-013b): the success criterion is set before a test runs and fixed once it starts
  (a change keeps the original, visibly); criterion met is computed in code, but the verdict and
  the solution that goes forward are the PM's (warnings never block); `suggestTests` receives one
  assumption, its solution, its story step and the target only, never results, evidence rows or
  other assumptions; results never go to a model.
- Intent document (CHG-014; since CHG-046 only documents made before, read-only for superseded
  decisions; the current decision's intent is C5): what goes in each section is gathered in code from stored data;
  `draftIntent` receives only that document's numbered facts and may add nothing (sections,
  fact numbers, quotes and numbers are checked in code); a section the PM edited is never
  overwritten; it says what and why, not how.
- Loops (CHG-015a): a learning card needs the team's decision (continue, adjust, drop); the
  tool shows the way back (ideation, prioritization) and moves an assumption on the map only on
  the PM's click; it never changes a target, a chosen idea or the solution going forward by
  itself. A dropped solution can be restored. What people say during a test (CHG-015b) reaches the
  tree only through the merge review, marked "from a test", and never counts as an interview.
- Changing an earlier step (CHG-048): the bin only removes a card, so the step's options can be
  picked again; adding asks nothing. On Next step (or Skip) from a step that changed while later
  steps have answers, a popup asks first: regenerate them (this session's own later cards and suggestions go, the interview board
  is emptied; never copied cards, retired steps' cards, notes or the product tree), keep them
  (flagged for review), or cancel.
- Writing (CHG-004, CHG-022, CHG-027): spelling is fixed in the background only when a code check
  says the words are the same; grammar is only ever a suggestion ("Did you mean…"), on texts the
  PM typed, kept only if a code check says it cannot change the meaning, and applied only on the
  PM's click. Neither counts as an edit.
- The API key is never shown in full, logged, or sent anywhere except its own provider.
- The server listens on `127.0.0.1` only.
