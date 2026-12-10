# Plan: CHG-002-live-session | Live session: guided questions and session tree

Status: `in-progress` | Technical owner: `idaik-stuff` | Accepted by / date: `idaik-stuff`, 2026-11-09.
Spec: [spec.md](spec.md) | Verification scope: `broad`.

## System inspection

- No product code exists. `docs/architecture/overview.md` states that no system exists;
  `.sdd/verification.json` has no product checks; there are no ADRs before
  [ADR-0001](../../adr/0001-local-web-app-stack.md), accepted with this plan.
- Spec: approved; scope accepted by the owner on 2026-11-09, including the Simulated and
  Claude Code providers (R9, R10). No blocking questions; the latency threshold is open
  and does not block (AC-18 only records times).
- Environment checked on the owner's machine: Node.js 24.22.1 (`node:sqlite` works),
  npm 11.19.1, Claude Code 2.1.302. `claude --bare` requires an API key, so the adapter
  must not use it.
- Framework rule: registering product checks in `.sdd/verification.json` is its own L3
  change with no product code (`docs/development/automation.md`, "Connecting the
  product"). This change therefore defines the commands; a follow-up change registers them.

## Technical approach

Follow ADR-0001: one TypeScript app in `app/` with a React + Vite UI and a local Fastify
server on `127.0.0.1`, SQLite through `node:sqlite` in the per-user data folder, and an
app-owned `GuideProvider` interface.

Provider interface (the contract behind R4, R9, R10):

- Input: `{ trigger, block, step: { id, name, purpose }, previous: [{ step, asked, answer }], language: "en" }`.
  Built by the engine from the current session only; no product or session IDs, no
  settings, no key.
- Output: exactly three question strings, or a typed error (`unavailable`, `timeout`,
  `invalid-output`, `not-configured`).
- Registry: providers register by id (`simulated`, `claude-code`); settings choose one.
  Session, tree and storage code depend only on the interface.

Simulated provider: per-step question templates filled only with words from the trigger
and the latest answers; no network modules imported. Test switches `fail` and `timeout`
in settings for R8.

Claude Code provider: spawns `claude` with `--print`, `--model <chosen>`,
`--output-format json`, `--json-schema <three questions>`, `--tools ""`,
`--no-session-persistence`, `--strict-mcp-config`, `--disable-slash-commands`, and
`--system-prompt` holding the design document's question quality rules. The prompt goes
through stdin. The working directory is an empty temporary folder, so no project
`CLAUDE.md` is read. The child environment has `ANTHROPIC_API_KEY` removed, so the login
is used and no key is ever passed (R7, R10). Timeout 60 s. Missing executable → error
"Claude Code is not installed"; a not-logged-in exit → "Claude Code is not logged in".

Engine rules (code, not AI): step order 0–8 and blocks; entry at A (step 0) or B (step 6,
steps 0–5 marked skipped); suggestions generated once per step and stored (R2, R6);
shortlist states `ticked → asking now → answered`, with unasked ones dropped on Next step
(R5); cards created only by Add answer (R1).

Rejected: calling an AI SDK now (no API provider in scope); React Flow now (a list fits
the session tree); generating suggestions in the browser (the key and the process engine
must stay server-side).

## Affected components and contracts

| Area / path | Proposed change | Impact / consumer |
| --- | --- | --- |
| `app/package.json`, `app/package-lock.json` | New app with pinned dependencies and scripts `dev`, `build`, `typecheck`, `test`, `eval:guide` | Owner; later product checks |
| `app/src/shared/` | Types: product, session, step, card, provider input and output | UI, server, providers |
| `app/src/server/engine/` | Step flow, shortlist and card rules | API routes |
| `app/src/server/storage/` + `migrations/` | `node:sqlite` store, schema v1 (products, sessions, step state, suggestions, cards, settings) | All server code; owner's data |
| `app/src/server/providers/` | Interface, registry, Simulated, Claude Code | Engine; R4, R9, R10 |
| `app/src/server/secrets/` | API key storage and masking | Settings routes; R7 |
| `app/src/server/routes/` | Local HTTP API for products, sessions, steps, answers, settings | UI |
| `app/src/web/` | Product list, session screen (tree left, question area right), settings | Owner |
| `app/tests/`, `app/tests/scenarios/` | Unit and integration tests; AC-15 scenario set | Verification |
| `.sdd/product-risk-rules.json` | Map real paths (below) | Change-level floors |
| `README.md` (Commands), `docs/architecture/overview.md` | Document commands and the system after implementation | Readers |
| `docs/product/prd.md` | Record capabilities CAP-01..CAP-04 and the open latency NFR | Product docs |

Risk rules mapping (first product code): keep the generic patterns (`**/migrations/**`
already matches `app/src/server/storage/migrations/`) and add:

- `secrets-and-key-handling`, L3: `app/src/server/secrets/**`. Reason: API key storage.
- `model-boundary`, L2: `app/src/server/providers/**`. Reason: decides what session data
  leaves the machine.
- `local-exposure`, L3: `app/src/server/server.ts`. Reason: network binding.

## Risk-proportionate strategy

| Area | Decision, check, or reason it is not affected |
| --- | --- |
| Compatibility and consumers | Greenfield; the only contract is the provider interface, fixed by shared types and tested with a test-double provider (AC-14). |
| Data, integrity, and migration | Schema v1 through a migration runner recording `schema_version`; every Add answer is one transaction, committed before the UI confirms (AC-10). Data lives outside the repo. |
| Permissions, security, and privacy | Server binds to `127.0.0.1` only. API key never returned in full by the API, never logged (logger redaction), never in provider input (AC-11, AC-13). Claude Code child process gets no `ANTHROPIC_API_KEY`. Provider input built from the current session only (AC-13). |
| Failures, load, and availability | Provider errors are typed and shown; own-question and Add answer never depend on the provider (AC-12, AC-17). Single user; no load concerns. |
| Change observability | Local server log with provider id, model, duration and outcome per call, no session content or key; durations feed AC-18. |
| Rollout and feasible recovery | Local app, nothing deployed. Recovery: revert the PR; the data folder can be deleted or kept, since schema v1 is the first version. |

## Implementation steps

1. Scaffold `app/` (Vite + React + TypeScript, Fastify, Vitest); server on `127.0.0.1`;
   `npm run typecheck`, `npm test` and `npm run build` pass on an empty shell.
2. Storage and migrations with `node:sqlite`; tests for schema creation and persistence
   across a reopened database.
3. Engine: step flow, entry block, skip, shortlist and card rules, with unit tests
   (AC-02 to AC-08 at engine level).
4. Provider interface, registry and Simulated provider; settings store with key masking
   and log redaction (AC-09, AC-11 to AC-14).
5. Claude Code adapter with an injectable process runner; tests with a fake runner for
   arguments, model choice, environment and errors (AC-16, AC-17).
6. HTTP routes and the UI (product list, session screen, settings); UI tests for the
   question area and tree (AC-01 to AC-08).
7. AC-15 scenario set and `npm run eval:guide`; risk rules mapping; README Commands,
   architecture overview and PRD updates; full verification and review.

## Verification plan and traceability

All `npm` commands run in `app/`. Product checks are not registered yet, so CI covers only
framework checks on this PR; local runs are the product evidence.

| AC / risk | Test, check, or manual procedure | Command / location / environment | Expected result |
| --- | --- | --- | --- |
| AC-01 | Store and route tests: two products isolated | `npm test`, Windows local | Pass |
| AC-02, AC-03, AC-07, AC-08 | Engine tests for entry, order, skip, A→B notice; UI test for badge and notice | `npm test` | Pass |
| AC-04, AC-05 | Engine shortlist tests; UI test of tick, own question, Add answer | `npm test` | Pass |
| AC-06 | Engine test: suggestions stored once; provider called once per step | `npm test` | Pass |
| AC-09 | Simulated provider run over steps 0–8 with `fetch`, `http` and `https` stubbed to throw | `npm test` | Three suggestions per step; no network call |
| AC-10 | Integration test: write, close and reopen the database; manual: stop the app and reopen the session in the browser | `npm test`; manual, local | Same step, cards, ticks, suggestions |
| AC-11 | Tests: settings API returns a masked key; captured logs and provider inputs do not contain the key | `npm test` | Pass |
| AC-12 | Simulated `fail` and `timeout` modes; UI test of error, own question and Retry | `npm test` | Pass |
| AC-13 | Test: capture provider input with two products and sessions | `npm test` | Only the current session's trigger and answers |
| AC-14 | Test-double provider registered in a test; session flow unchanged | `npm test` | Pass |
| AC-15 | Scenario set in `app/tests/scenarios/` (trigger, answers, forbidden terms); automatic forbidden-term check plus the owner's review of the output | `npm run eval:guide`, local with Claude Code login | No forbidden term; owner confirms no presupposition |
| AC-16 | Fake runner tests (arguments include the chosen `--model`; no `ANTHROPIC_API_KEY` in the child environment); manual model switch | `npm test`; manual with Claude Code | Pass |
| AC-17 | Fake runner returning "not found" and "not logged in"; manual check with `claude` absent from `PATH` | `npm test`; manual | Error names the missing piece; flow continues |
| AC-18 | Durations logged during `npm run eval:guide` | Local with Claude Code | Times recorded below, labeled as including CLI start-up |
| Types and build | Typecheck and production build | `npm run typecheck`, `npm run build` | Pass |
| Framework integrity | Framework checks | `python scripts/verify broad --target framework` | Pass |
| Level floor | Change-level check | `python scripts/check-change-level --base main --level L3 --change CHG-002-live-session` | Pass |

Independent review (L3): a fresh Claude Code session using
`.claude/agents/sdd-independent-review.md` and `.agents/review/independent-review.md`,
given the spec, this plan, ADR-0001 and the full diff, with read-only tools; or the owner.
Findings and their resolution are recorded below.

## Affected documentation

`README.md` Commands, `docs/architecture/overview.md` (after implementation),
`docs/product/prd.md` (capabilities and the open latency NFR), ADR-0001 status, and
`.sdd/product-risk-rules.json`. Registering product checks happens in a follow-up L3 change.

## Deviations and decisions during execution

- **Claude Code environment (minor, same intent):** besides `ANTHROPIC_API_KEY`, the adapter
  removes every `ANTHROPIC_*` and inherited Claude Code session variable from the child
  environment. Observed: when started from a Claude Code session, the inherited
  `CLAUDE_CODE_SIMPLE=1` forces API-key-only authentication.
- **Not-logged-in detection (minor):** a not-logged-in `claude --print` exits with code 0
  and `"is_error": true`, `"result": "Not logged in · Please run /login"`; the adapter
  reads the message, not the exit code.
- **Quick ticks (minor, UI):** checking in the browser showed that a second tick made while
  the first was saving was lost. UI actions now run in click order instead of disabling the
  checkboxes; a regression test covers it.
- **Resolved dependency:** the standalone `claude` CLI was not logged in at first; the owner
  ran `claude auth login` on 2026-11-09 (`authMethod: claude.ai`), which unblocked AC-15,
  AC-16 and AC-18.
- **Product checks:** not registered in `.sdd/verification.json`, as planned; the follow-up
  L3 change registers them. `verify --target product` reports `blocked` (no product checks).

## Completion evidence

Verified version or diff: branch `chg-002-live-session` at commit `33b3183`. Environment:
Windows 11, Node.js 24.22.1, npm 11.19.1, Claude Code 2.1.302 (logged in with claude.ai
for AC-15, AC-16 and AC-18).

| AC / check | Result | Evidence summary / reference |
| --- | --- | --- |
| AC-01 | Passed | `api.test.ts` products isolated; `session-ui.test.tsx` products screen; browser: product created |
| AC-02 | Passed | `engine.test.ts`, `session-ui.test.tsx`; browser: step 0 with block A badge and three suggestions |
| AC-03 | Passed | `engine.test.ts`, `session-ui.test.tsx`: step 6, steps 0–5 skipped |
| AC-04 | Passed | `engine.test.ts`, `session-ui.test.tsx`; browser: tick, "asking now", Add answer → card with "Asked:" |
| AC-05 | Passed | `engine.test.ts`, `session-ui.test.tsx` |
| AC-06 | Passed | `engine.test.ts`: one provider call per step, same texts after Previous/Next and concurrent requests |
| AC-07 | Passed | `engine.test.ts`, `session-ui.test.tsx` |
| AC-08 | Passed | `engine.test.ts`, `session-ui.test.tsx`: notice and block B badge |
| AC-09 | Passed | `providers.test.ts`: steps 0–8 with `fetch`, `http.request`, `https.request` stubbed to throw; none called |
| AC-10 | Passed | `storage.test.ts`, `api.test.ts` (restart with the same file gives an identical view); browser: reload kept card and ticks |
| AC-11 | Passed | `api.test.ts`, `providers.test.ts`: masked key, absent from logs and provider input |
| AC-12 | Passed | `providers.test.ts`, `session-ui.test.tsx`: fail and timeout modes, own question works, Retry recovers |
| AC-13 | Passed | `engine.test.ts`: exact provider input; no other session, product, key or IDs |
| AC-14 | Passed | `engine.test.ts`, `api.test.ts`: test-double provider selected in settings, engine unchanged |
| AC-15 | Automatic part passed; owner review pending | `npm run eval:guide` (haiku): 5 of 5 scenarios, no forbidden word. Possible presuppositions flagged for the owner's review: step 7 "After you had the shoes…" (buying was the goal, not stated as done); step 5 "Besides the people you've described…" (none described yet); step 0 "the last time parking caused a problem" (assumes a problem) |
| AC-16 | Passed | `providers.test.ts` (fake runner); manual through the HTTP API with the real CLI: step 0 with haiku (6491 ms), settings changed to sonnet, step 1 with sonnet (8647 ms); log lines show each model; no API key configured or read |
| AC-17 | Passed | `providers.test.ts`; browser with the real CLI: "Claude Code is not logged in…", own question still available |
| AC-18 | Recorded | haiku over the 5 scenarios: min 7060 ms, median 8463 ms, max 9036 ms, including CLI start-up (a not-logged-in call alone takes 2.1–4.7 s). No threshold in this change (PRD NFR-01 open) |
| Type check | Passed | `npm run typecheck` |
| Tests | Passed | `npm test`: 6 files, 47 tests |
| Build | Passed | `npm run build` |
| Framework integrity | Passed | `python scripts/verify broad --target framework`: docs passed; 248 tests OK, 12 skipped |
| Level floor | Passed | `check-change-level --level L3 --change CHG-002-live-session`: floors L3 (persistent-data, secrets, local-exposure, verification-controls) |
| Product verification | Blocked | `verify standard --target product`: no product checks registered (planned follow-up) |

Independent review: not required. On 2026-11-09 the owner simplified the process (removed
change levels, the CI gate and the independent-review requirement); the owner reviews the PR.

Outstanding items / exceptions: the owner's review of the AC-15 questions (three possible
presuppositions flagged above); product checks now run in the simplified CI (`.github/workflows/app.yml`); latency threshold open (PRD NFR-01).

Delivery: not deployed; local app only.
