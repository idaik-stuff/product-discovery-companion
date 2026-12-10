# MVP scope

Status: `accepted` | Owner: `idaik-stuff` (PM) | Validated by / date: `idaik-stuff`, 2026-11-09.

The [brief](brief.md) explains the problem. This document defines the first useful release and how we will recognize that it fulfills its purpose.

The owner accepted this scope on 2026-11-09, which closes the design document's open
item on build order for the first release. The latency threshold and the stack remain
open (see Dependencies).

## First-release outcome

The owner (a PM) can run one real 1:1 discovery interview with the live guide,
for one product, and finish with a faithful session tree. What we need to learn is the
riskiest hypothesis in the brief: whether live suggestions help rather than distract, and
whether they arrive fast enough to use during a call.

Rationale: every later phase (merge, prioritization, solutions, assumptions, tests,
intent document) depends on sessions producing good trees. If the live guide does not
work, the rest has nothing to stand on.

## Scope

| Included | Observable outcome for the user | PRD reference, if available |
| --- | --- | --- |
| Products | The PM creates a product; each product starts empty and is independent | TBD |
| Session with blocks A and B | The PM picks the entry point (A or B), follows steps 0–8, can skip steps; a badge shows the block | TBD |
| Question engine | Three fixed suggestions per step, tickable as a shortlist; "You'll ask"; own-question field; one answer box with Add answer; Next / Previous / Skip step (no preview of later steps: CHG-021) | TBD |
| Guide quality rules | Suggestions build on previous answers, never presuppose, reuse the interviewee's words | TBD |
| Session tree | One card per answer under its step, with the question actually asked and the verbatim; colors by type; only answered things appear | TBD |
| Editing and review flags | Pencil on every card; changing an answer flags later cards and recalculates suggestions; nothing is deleted automatically | TBD |
| Model settings | The PM chooses provider, model and API key | TBD |
| Local storage | Products and sessions persist locally between runs | TBD |

| Excluded from this release | Rationale / condition for reconsideration |
| --- | --- |
| Clarification and mirroring follow-up line | Not designed yet (open item); add once its design is agreed |
| Pain / need / desire tagged suggestions in block B | Agreed but not in the mockup; reconsider if Journey moments (step 10 since CHG-005) feels weak without them |
| Using earlier sessions to sharpen questions | Needs merged sessions first |
| Close session, merge review, product tree (simple and full views) | Second release; needed once there are several sessions per product |
| Opportunity Prioritization, Solution Ideation, Assumption Ideation, Mapping and Testing, intent document | Later releases, in the design document's phase order |
| Explorer, Solution Explorer and Devil's Advocate agents | Explorer placement is open; the other two belong to later phases |
| Spanish | English first, per the design document |
| Live transcription, accounts, logins | Out of scope in the brief |

Exclusions are not commitments for a future version or a mandatory backlog.

## Essential journeys

| Journey | Actor and precondition | Main flow | Outcome / relevant failure |
| --- | --- | --- | --- |
| Stakeholder interview | PM; product exists; trigger prompt known (for example "Design a parking solution") | Starts at block A, step 0; ticks suggestions or writes own; adds answers one by one; moves step by step into block B | A session tree from request to user types and journey moments. Failure: suggestions presuppose unsaid facts, or arrive too late to use |
| User interview | PM; product exists | Starts directly at block B (step 9 since CHG-005); asks about the last real occurrence, journey moments and alternatives | A tree of moments and opportunities from what the user said. Failure: suggestions turn hypothetical |
| Correct an earlier answer | PM mid-session | Edits a card with the pencil | Later cards flagged "check: earlier answer changed"; suggestions recalculated; nothing deleted |
| Resume later | PM after closing the app | Opens the product and its session | The session and its tree are as they were left |

## Exit criteria

| Observable condition | How it will be checked | Evidence / status |
| --- | --- | --- |
| The owner has run at least one real interview with the tool | Owner's report and the saved session | Pending |
| No suggestion during that interview named an actor or fact that had not been said | Owner reviews the suggestions shown against the tree | Pending |
| Suggestions were usable live (latency threshold TBD in the PRD) | Measured time from Add answer to new suggestions | Pending |
| A session survives closing and reopening the app | Manual check | Pending |

Reference the applicable quality requirements in the [PRD](prd.md). Do not copy their thresholds here. Distinguish "works for a demonstration" from "ready for its intended use".

## Dependencies and critical assumptions

- **Stack and default models** (idaik-stuff, in the first change's plan and ADR): blocks
  implementation. The design document proposes React with React Flow, a local Node or
  Python backend with SQLite or files, and Vercel AI SDK or LiteLLM; none is decided.
- **Access to at least one model provider with an API key** (idaik-stuff): blocks any
  suggestion.
- **Latency threshold for live suggestions** (idaik-stuff, in the PRD): blocks the
  latency exit criterion.

## MVP completion

Pending. Upon delivery, record the date, evidence for the exit criteria, and accepted limitations. Use `completed` only after validation; do not expand this same MVP indefinitely with new phases.
