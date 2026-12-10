# Product Brief

Status: `draft` | Owner: `idaik-stuff` (PM) | Validated by / date: `TBD`.

Product name: **Discovery Companion** (working name). Source: the owner's design document
[Discovery Companion — Design Document](https://claude.ai/artifact/FFVBhQUsye9UxBKSB12e7r),
revision of 2026-11-09. Where this brief and that document disagree, the design document
wins until this brief is validated.

## Vision

Discovery Companion helps a product manager run continuous product discovery faster
and better, from the first stakeholder or user interview to a validated intent document
that can feed an SDD spec. It follows Teresa Torres' Opportunity Solution Tree (OST).

It is a guide, never automation: it suggests questions, structures what was heard into a
tree, and prepares evidence for decisions. The PM leads every conversation and makes
every choice; nothing is said or decided automatically.

## Problem and evidence

**Facts:**

- The owner is a PM who runs 1:1 discovery interviews remotely, over video calls, and
  wants a live, structured guide for doing them (owner, 2026-11-09).
- An earlier attempt with static templates and skills in this repository did not meet
  that need and was removed at the owner's request (owner, 2026-11-09).

**Problem as the owner states it:** during a live interview it is hard to choose a good
next question that builds on what was just said without presupposing anything, and to
keep the answers in an OST structure while listening. After interviews, merging what
was heard, prioritizing opportunities, generating different solutions and testing
assumptions takes discipline that is easy to skip.

**Missing evidence:**

- Whether PMs other than the owner have this problem and would use such a tool: not
  observed.
- Whether live AI suggestions help or distract during a real interview: not tested.
- Whether suggestions can appear fast enough (a few seconds) to be usable live: not
  measured.

## Users and context

| User / actor | Primary need | Context and current alternative |
| --- | --- | --- |
| Product manager (the owner) — confirmed | Ask better questions live and turn interviews into an OST and a validated direction | Remote 1:1 video interviews; types notes; today works without a dedicated tool |
| Product trio (PM, designer, developer) — confirmed as viewers, not users | Prioritize opportunities, ideate solutions and assumptions together | Sees the PM's screen on a shared call; has no account in the tool |
| Other PMs — hypothesis | Same as the owner | Not observed |

Interviewees (stakeholders and end users) never see or use the tool.

## Value proposition

**Expected benefits (not demonstrated):**

- Better questions during live interviews: built on previous answers, no hypotheticals
  or presuppositions (The Mom Test rules).
- A faithful, structured record of each interview as an OST snapshot, without a separate
  synthesis step.
- One living product tree per outcome, with evidence counts per opportunity, updated
  after every session.
- Decisions (target opportunity, solutions, tests) that are traceable to evidence through
  a decision log, ending in an intent document ready for an SDD spec.
- Independent AI agents (Solution Explorer, Devil's Advocate) that challenge the team
  without being anchored by its reasoning.

**Demonstrated benefits:** none yet.

## Goals and success

| Goal | Observable indicator | Known baseline | Proposed success criterion |
| --- | --- | --- | --- |
| The PM uses the guide during real interviews | Sessions run with the tool | None | TBD by the owner |
| Suggestions are usable live | Time from added answer to new suggestions | Not measured | "Within a few seconds" (design doc); exact threshold TBD |
| Suggestions are worth using | Share of asked questions that came from suggestions vs own questions | Not measured | TBD by the owner |
| Explorer agent proves its value (experiment) | How often its questions are used; new branches they open | Not measured | TBD by the owner |

## High-level boundaries

**In scope:** real product discovery for one PM, end to end: 1:1 sessions (stakeholder
block A, user block B), merge into a product tree, opportunity prioritization, solution
ideation, assumption ideation and mapping, assumption testing records, and the intent
document.

**Agreed principles:**

- A guide, never automation: every AI output is a suggestion the PM can accept, edit or
  ignore.
- The session tree holds only what was actually said; every session starts empty;
  products never influence each other.
- Process rules live in code; AI is used only for language work.
- No invented evidence or quotes; hypotheses are labeled as such.
- Provider and model are selectable (provider-agnostic), optionally per agent.
- Data is stored locally; interview notes may be sent to the configured model.
- English first, Spanish next; suggestions follow the interview's language.
- Minimal session UI: the next suggested questions with an answer box, and the tree of
  cards.

**Out of scope for now:** live transcription, team accounts and permissions, logins,
running experiments inside the tool, job-interview use, a consolidated cross-stakeholder
map (phase 2).

The first-release scope is defined in [mvp.md](mvp.md), without duplicating it here.

## Hypotheses and questions

| Hypothesis / question | Evidence needed | Owner | Decision blocked |
| --- | --- | --- | --- |
| Live suggestions help rather than distract the PM | Owner uses it in real interviews and records which suggestions were used | idaik-stuff | Scope beyond the session screen |
| A fast model can return Guide + Scribe output within a few seconds | Latency measured with candidate models | idaik-stuff | Stack and default models |
| Scribe and Guide must be merged into one call for latency | Same latency measurement | idaik-stuff | Agent design |
| How clarification and mirroring suggestions appear after each answer | Mockup review by the owner | idaik-stuff | Session screen detail |
| Where the Explorer agent appears and how its value is measured | Owner decision | idaik-stuff | Explorer in any release |
| Build order: what goes into the first usable version | Decided 2026-11-09: see [mvp.md](mvp.md) | idaik-stuff | None (resolved) |

## Related documents

[MVP](mvp.md): first release. [PRD](prd.md): capabilities, constraints, and cross-cutting requirements. This brief does not prove that any capability is implemented.
