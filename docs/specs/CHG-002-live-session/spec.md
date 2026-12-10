# Spec: CHG-002-live-session | Live session: guided questions and session tree

Status: `implemented` | Level: `L3` | Level rationale: `L3: architectural boundary (first product code: stack, local backend, model layer) and a privacy boundary (interview notes and the API key leave or stay on the PM's machine)`.
Owner: `idaik-stuff` | Scope accepted by / date: `idaik-stuff`, 2026-11-09.
Related changes: none. Product sources: [brief](../../product/brief.md), [MVP](../../product/mvp.md), and the owner's design document (sections "Session flow", "Question engine", "Session tree", "AI agents").

## Problem and goal

During a live 1:1 interview, the PM needs a good next question that builds on what was
just said, and a faithful record of the answers in an OST structure, without leaving the
conversation. Goal: the PM can run one real interview end to end (blocks A and B) with
AI-suggested questions, and keep the session tree on their machine.

This is the first of two changes for the MVP. The second (CHG-003, not yet specified)
adds card editing with review flags and recalculation, and the "Coming up" preview.

## Context and current behavior

- No product code exists; `docs/architecture/overview.md` states that no system exists.
- The MVP scope was accepted by the owner on 2026-11-09.
- The design document fixes the step order (0–8), the question engine interaction
  (approved mockup v9) and the question quality rules. It leaves open: the latency
  threshold, the stack, and default models.
- Not observed yet: model latency, and whether suggestions follow the quality rules in
  practice.

## Scope and non-goals

Includes:

- Products: create, list and open a product; each product starts empty and is independent.
- Sessions in a product: start a session with a name for the person, the trigger prompt
  (for example "Design a parking solution") and the entry block (A or B); list and reopen
  sessions.
- Step flow: steps 0–5 (block A) and 6–8 (block B) in the fixed order; a badge shows the
  current block; a notice appears when moving from A to B; Next step, Previous step and
  Skip this step.
- Question engine: three AI-suggested questions per step from the Guide; tickable as a
  shortlist; "You'll ask" shows the question being asked; "Or write your own question"
  overrides the ticked ones; one always-visible "Their answer" box with Add answer;
  answers are added one by one.
- Session tree: one card per answer, under its step, showing "Asked: …" (the question
  actually used) and the verbatim answer; colored by step type.
- Provider layer: a provider-agnostic interface for the Guide, with two working
  providers and no API key needed: **Simulated** (local, no network, for automated
  tests) and **Claude Code** (real Claude suggestions through the owner's Claude Code
  login, for development).
- Model settings: the PM chooses provider, model and API key. In this change, Simulated
  and Claude Code can be selected; the API key field is stored and handled (R7) but no
  API-key provider is called yet.
- Local persistence of products, sessions, cards and settings.

Does not include (CHG-003 or later): editing cards, review flags and recalculation;
"Coming up" preview; clarification and mirroring follow-ups; pain, need and desire
tagged suggestions; placing cards by journey moment or opportunity (Scribe fit check);
using earlier sessions to sharpen questions; API-key providers (Anthropic API or
others; a later change adds them); closing and merging sessions; everything
after sessions; Spanish; transcription; accounts.

## Expected behavior

Required rules:

- R1. Only answered things go in the tree: a card exists only after Add answer. Suggested
  questions never appear in the tree.
- R2. The three suggestions of a step are generated once when the step opens and stay
  fixed while the PM is on that step; they never refresh by themselves.
- R3. Suggestions follow the design document's question quality rules: build on previous
  answers in this session; never name users, actors or facts that were not said; reuse the
  interviewee's words; ask about the past, not hypotheticals. In block B, hypotheses are
  never voiced.
- R4. The session context sent to the model contains only this session's trigger, steps
  and answers. Nothing from other sessions or other products is sent.
- R5. Ticking several suggestions makes a shortlist; the first ticked is "asking now",
  others "next"; after an answer, the question is marked "answered" and the next ticked
  one moves to "You'll ask". Unasked ticked questions are dropped on Next step.
- R6. A session reopened later shows the same step, cards and suggestions as when it was
  left.
- R7. The API key is stored only on the PM's machine and is never shown in full in the
  UI, written to logs, or sent anywhere except the chosen provider.
- R8. When the model call fails or times out, the PM can still type their own question
  and add answers; the failure is shown, with a retry for suggestions.
- R9. The Simulated provider implements the same interface a real provider will use. It
  returns three questions per step, built from the step and the answers it receives,
  with no network access. It can be set to fail or time out, to exercise R8. Adding a
  real provider later needs only its adapter and a settings choice: no change to the
  session flow, the tree or storage.
- R10. The Claude Code provider implements the same interface. It runs the locally
  installed `claude` command in non-interactive mode with the model chosen in settings
  (for example Haiku, Sonnet or Opus), using the owner's existing Claude Code login and
  no API key. If `claude` is missing or not logged in, the failure follows R8 with a
  message saying what is missing.

Simulated suggestions are not expected to match a real model's quality; R3 is checked
with the Claude Code provider (AC-15). Calls through Claude Code include process
start-up, so their timing is recorded but is not representative of an API call.

Assumption: the Guide is the only agent in this change; the Scribe is not needed while
cards are placed under their step.

## Acceptance criteria

| ID | Scenario / precondition | Action | Observable outcome |
| --- | --- | --- | --- |
| AC-01 | No products | Create product "Mall parking", then a second product | Both listed; each opens empty; sessions of one never appear in the other |
| AC-02 | A product exists | Start a session with entry block A and trigger "Design a parking solution" | Step 0 opens with the block A badge and three suggested questions |
| AC-03 | A product exists | Start a session with entry block B | Step 6 opens with the block B badge; steps 0–5 are skipped and shown as such |
| AC-04 | Step with suggestions | Tick two suggestions, add an answer, then add a second answer | First answer is a card under the step with "Asked:" = the first ticked question; the second ticked moves to "You'll ask"; after the second answer both are "answered" and there are two cards |
| AC-05 | Step with ticked suggestions | Type an own question and add an answer | The card's "Asked:" is the typed question; ticked suggestions are deselected |
| AC-06 | Step with suggestions shown | Wait, go to Previous step and back | The same three suggestions are shown (R2) |
| AC-07 | Any step | Press Next step without answering, and Skip this step | The flow moves to the next step in order; no card is created (R1) |
| AC-08 | Session at step 5 | Press Next step | The A→B notice appears and the badge changes to block B |
| AC-09 | Settings with provider Simulated and no API key, network disabled | Run a full session from step 0 to step 8 | Every step shows three suggestions; no network request is made (R9) |
| AC-10 | Session with cards | Close the app fully and reopen the session | Same step, cards, ticks and suggestions (R6) |
| AC-11 | Settings saved with a test API key | Inspect the UI, the app logs and the stored data outside the key store | The key is shown masked; it is absent from logs and from every request (R7) |
| AC-12 | Failure: Simulated provider set to fail, then to time out | Open a step | An error is shown; own-question and Add answer still work; Retry generates suggestions once the problem is fixed (R8) |
| AC-13 | Two products, one session each | Inspect the input the provider interface receives for a step | It holds only the current session's trigger and answers (R4) |
| AC-14 | A second provider implementation (a test double) registered | Select it in settings and open a step | Its suggestions are shown with no change to session, tree or storage code (R9) |
| AC-15 | Provider Claude Code; scripted scenario set (defined in the plan) with known answers | Generate suggestions for each scenario | No suggestion names an actor or fact absent from the trigger and answers, or presupposes something not said (R3); checked by the procedure in the plan |
| AC-16 | Provider Claude Code, model chosen in settings | Open a step, then change the model and open the next step | Both steps show three suggestions; each call used the model selected at that moment; no API key is read or sent (R10) |
| AC-17 | Failure: `claude` not installed or not logged in | Select Claude Code and open a step | An error names the missing piece; own-question and Add answer still work (R8, R10) |
| AC-18 | Provider Claude Code, AC-15 scenarios | Measure time from opening a step to its suggestions shown | Times recorded in the plan's evidence, labeled as including CLI start-up; no pass/fail threshold in this change |

## Constraints and compatibility

- Privacy: with Simulated, nothing leaves the machine. With Claude Code, the current
  session's trigger and answers are sent to Anthropic through the owner's Claude Code
  account, which the owner accepted (design document: notes may be sent to the configured
  model). In every case a provider receives only the current session (R4), and the key
  only goes to its own provider (R7).
- Usage: Claude Code calls count against the owner's Claude plan limits.
- Data: products, sessions and cards are the PM's research records; a crash or restart
  must not lose an added answer (AC-10).
- Provider-agnostic: provider and model are settings, not code changes (brief).
- Single local user: no accounts or logins; the app is reachable only from the PM's
  machine.
- The latency threshold belongs in the PRD; this spec does not invent it.

## Uncertainties

| Question / assumption | Owner | Blocks | Resolution or evidence |
| --- | --- | --- | --- |
| Latency threshold for live suggestions | idaik-stuff | None in this change (AC-18 only records times) | Owner decision in the PRD before the API-key provider change |
| Which provider(s) must work in this change | idaik-stuff | Resolved | Owner, 2026-11-09: no API in development; Simulated plus a Claude Code provider using the owner's login; switch to an API key later with no other change (R9, R10) |
| Step 7 journey moments: one flat list of cards under step 7 is enough for now | idaik-stuff | Tree layout | Assumption; moments as nodes come with the Scribe in a later change |
| Default suggestions language: English only | idaik-stuff | None | Brief: English first |

## Acceptance and next steps

Scope acceptance: accepted by the owner on 2026-11-09, including the split with CHG-003.
Same day, the owner asked for no API use in development: a Simulated provider (R9) and
a Claude Code provider with a selectable model (R10), so an API key can be added later
seamlessly. AC-09, AC-14 to AC-18 cover them; the latency threshold stays open.

Related plan: pending (`/sdd-plan` after acceptance; it proposes the stack and an ADR).
States and completion rules: `docs/specs/README.md`.
