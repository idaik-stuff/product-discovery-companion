# ADR-0001: Local web app stack and provider interface

Status: `accepted` | Date: 2026-11-09 | Owner: `idaik-stuff`.
Accepted by / date: `idaik-stuff`, 2026-11-09 | Related change or plan: [CHG-002 plan](../specs/CHG-002-live-session/plan.md).
Supersedes: `N/A` | Superseded by: `N/A`.

## Context and decision drivers

CHG-002 creates the first product code. The [brief](../product/brief.md) and the owner's
design document require: a web UI for one PM on their own machine; data stored locally;
provider and model selectable, with an API key added later without other changes; process
rules in code and AI used only for language. The owner wants no API use during
development: a Simulated provider and a Claude Code provider that runs the local `claude`
CLI with the owner's login.

Facts checked on the owner's machine (2026-11-09): Windows 11, Node.js 24.22.1 with
`node:sqlite` working, npm 11.19.1, Python 3.13, Claude Code 2.1.302 with `--print`,
`--model`, `--output-format json`, `--json-schema`, `--tools ""` and
`--no-session-persistence`. `--bare` requires `ANTHROPIC_API_KEY`, so it cannot be used
with a login.

## Alternatives considered

| Viable alternative | Benefit | Cost / risk | Available evidence |
| --- | --- | --- | --- |
| TypeScript end to end: React + Vite UI, Node + Fastify local server, `node:sqlite` | One language and shared types between UI, server and providers; spawning `claude` is simple from Node; no native build for SQLite | `node:sqlite` is newer than mature drivers; CI runner Node version must support it | Node 24 and `node:sqlite` verified locally |
| React UI + Python (FastAPI) server + SQLite | Python available; LiteLLM covers many providers later | Two languages and duplicated types; two toolchains for checks | Python 3.13 present |
| React UI + Node server + `better-sqlite3` | Mature, fast SQLite driver | Native module: prebuilt binaries or a C++ toolchain on Windows | Not tried |
| JSON files instead of SQLite | No database dependency | Harder to keep consistent on crash (AC-10); ad hoc queries for later merge and counts | None |
| Electron desktop app | Native window, OS keychain access | Heavier build and packaging; not needed for a single local user | None |

## Decision

Use one TypeScript application under `app/`:

- **UI:** React with Vite. The session tree in CHG-002 is a list of cards grouped by step;
  React Flow is deferred until the product tree needs a graph.
- **Local server:** Node.js 24 with Fastify, listening on `127.0.0.1` only. It holds the
  process engine (step order, blocks, shortlist states, "only answered things go in the
  tree") and serves the built UI.
- **Storage:** SQLite through `node:sqlite`, in a per-user data folder outside the
  repository (`%APPDATA%\discovery-companion` on Windows), with numbered schema migrations.
- **Provider interface:** a small `GuideProvider` interface owned by the app (input: the
  current session's trigger, step and answers; output: three questions). Adapters:
  Simulated and Claude Code now; an API-key adapter later. A vendor AI SDK (for example
  Vercel AI SDK) may be used inside that later adapter; it is not chosen now.
- **Tests:** Vitest for server, engine and provider tests, with React Testing Library for
  UI behavior.

Facts: the versions above. Assumption: the CI runner's Node.js supports `node:sqlite`
(checked when product checks are registered). Preference: TypeScript end to end.

## Consequences

- Shared types keep the provider input contract explicit, which R4 and R9 depend on.
- No native build step on Windows.
- `node:sqlite` ties the app to Node.js 22.13 or later.
- The API key is stored in the local database with masking at every boundary; OS keychain
  storage is not used yet. Reversal: replace the settings store module.
- Reversing the server language later would mean rewriting the server and engine, which
  is acceptable while the code base is small.

## Validation and future review

Validate with CHG-002's checks (AC-09 to AC-14, AC-16) and the owner's first real
session. Reconsider storage if `node:sqlite` fails on the CI runner or loses data;
reconsider the key store if the app gains more users or leaves the local machine.
