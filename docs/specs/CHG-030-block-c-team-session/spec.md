# Spec: CHG-030 | Block C: the trio's solutions on the tree

Status: `approved` | Owner OK: `given 2026-11-11`.

Source: the owner, 2026-11-11, after [CHG-029](../CHG-029-product-sense-structure/spec.md).
Solutions are the product trio's work, not the user's or the stakeholder's. The team works
remotely and brainstorms on the same tree. In a room, the tree would be on the wall, painted down
to the pain points, and the trio would start from there. The owner is the only user of the tool:
they share their screen and move the post-its.

The solution part copies Step 6 of deanpeters/Product-Manager-Skills,
`product-sense-interview-answer` ("Generate options, choose an MVP, and close"), and its
`template.md`. The text adapted from it keeps its license, CC BY-NC-SA 4.0: see
[CREDITS.md](../../../CREDITS.md).

## Problem and goal

After Block B, the pieces for the trio's work exist, but as separate pages reached from the
product tree: Prioritization, Ideation, Assumptions, Map, Tests and Intent. Nothing shows the
trio one wall to start from. Ideation does not follow the skill: there is no impact and effort
per option, no MVP with core features and v1 exclusions, no risks with mitigations and no
closing line.

Goal: **Block C**, a team session in the tool, run by the PM on a screen share:

| Step | What the trio sees and does | Built on |
| --- | --- | --- |
| C1 · The wall | The product tree down to the pain points, laid out like post-its | Product tree (CHG-008a, CHG-013a) |
| C2 · Target | One pain chosen as the target opportunity, with a reason | Prioritization (CHG-009) |
| C3 · Options | Three solutions that solve the target through different mechanisms, each rated on user impact and effort | Ideation (CHG-010) |
| C4 · MVP | One first bet: core features, one or two v1 exclusions, top risks with mitigations, and the closing line | New |
| C5 · Assumptions and tests | As today | CHG-011 to CHG-015 |

## Scope

Includes:

1. **Block C bar.** The product tree, Prioritization, Ideation, the solution page,
   Assumptions, Map, Tests and Intent show one bar at the top: C1 The wall · C2 Target ·
   C3 Options · C4 MVP · C5 Assumptions and tests. Each item links to its page and shows done
   when its data exists (a target chosen, three options compared, an MVP chosen). No new data.
2. **C1 · The wall** (`#/products/:id/wall`). A read-only board in columns, built from the tree
   and the sessions behind it:
   - **Desired outcome:** the product goal (`outcome` nodes).
   - **Segments:** the `user_type` nodes, each with how many users were interviewed.
   - **Journey stages:** the `moment` nodes.
   - **Pain points:** the `opportunity` nodes as post-its under their stage. Each shows how many
     users it was heard from, how many chose it as their top pain, and the frequency and severity
     those users gave (from their Prioritize cards), with their quotes on hover.
   - Pains whose top-pain reason named them (CHG-029) sit under that pain, as in the tree.
   - From a post-it: "Choose as target" opens C2 with it selected. Nothing is chosen on the wall.
   - Suspected pains and contradictions (CHG-008b) show as today; the stakeholder's note
     (retired) shows only where one was kept.
3. **C2 · Target.** Prioritization as today, plus the wall's numbers (top pain for N users,
   frequency, severity) as hints in the Customer column. A target still needs a user quote and
   a reason (CHG-009).
4. **C3 · Options** (Ideation, reshaped by the skill):
   - **List three distinct solutions.** They solve the same pain in different ways, not three
     feature line-items inside one idea. The idea board, the seeds, the prompts and the Solution
     Explorer stay as they are (CHG-010). The trio still chooses up to three ideas, and the
     heading says "Choose three that solve it in different ways".
   - **Compare them on user impact and effort.** Each chosen option gets **User impact** and
     **Effort**, each High, Medium or Low with a why, shown side by side in a comparison table.
     The Guide proposes them in the solution's draft (`describeSolution`); they stay "suggested"
     until the PM edits them.
5. **C4 · MVP** (a section of Ideation, under the comparison):
   - **Choose one MVP** (the "winner", the first bet) among the compared options, with one
     sentence on why.
   - On choosing, one Guide call (`draftMvp`) drafts, for that solution only:

     | Field | Content |
     | --- | --- |
     | Core features | Up to three, from its story map |
     | v1 exclusions | One or two things v1 explicitly leaves out |
     | Risks and mitigations | Two or three risks, each with a specific action |

     Every item stays "suggested" until edited; the PM can add, edit and delete items.
   - **The closing line**, built in code (no model) from the template: "To summarize: I'd focus
     on [target segment], specifically around the pain of [top pain point], and build [MVP] as
     the first bet." The segment is the user type of the users behind the target (the PM picks
     one when there are several), the pain is the target's text, and the MVP is the solution's
     text. The PM can edit the line.
   - **Change the MVP:** another option can become the MVP. The earlier choice stays in the
     decision log as superseded, like targets (CHG-009).
   - The other options are kept, not dropped.
6. **C5 · Assumptions and tests** as today. The MVP is listed first. A risk can be added as an
   assumption of its solution with one click. It is then a normal assumption, placed on the map
   by the PM.
7. **AI contracts and isolation, in code:**

   | Method | Receives | Returns | Never receives |
   | --- | --- | --- | --- |
   | `describeSolution` (extended) | As today: one solution, the target and its quotes, guardrails | As today, plus `impact` and `effort` (`{ level, why }`) | Other ideas or solutions |
   | `draftMvp` (new) | The MVP solution, its story map, the target and its quotes, the product goal, guardrails | `coreFeatures` (1–3), `exclusions` (1–2), `risks` (2–3, each `{ risk, mitigation }`) | Other options, assumptions, test results, the stakeholder's note |

   - **Checks:** counts, non-empty texts, levels, and the number guard against the input.
   - An invalid output is retried once; a second failure shows Retry, and the PM can fill the
     fields by hand.
8. **Storage:** a migration adds:
   - `solutions.impact` and `solutions.effort` (JSON with level, why and suggested);
   - an `mvps` table (product, opportunity, solution, reason, closing line, superseded at);
   - `mvp_items` (kind `feature`, `exclusion` or `risk`, text, mitigation, position, suggested).
9. **Eval:** scenarios for the fridge's top pain ("Food goes bad because nobody can see what's
   in the fridge") and the mall's ("I drive round and round looking for a free space"):
   impact and effort per option, and the MVP draft. The eval prints them for the owner.
10. **Docs:** architecture overview, PRD (CAP-09 and a Block C capability) and `AGENTS.md` (the
    Block C rules below).

Does not include:

- **Live collaboration.** The trio sees the PM's shared screen; there are no logins and the
  server stays on `127.0.0.1`.
- **Dragging post-its on the wall.** The wall is a read-only view; placement still happens in
  the merge review. A movable board is the deferred tree redesign.
- **Changes to the Explorer's isolation, Assumptions, Map, Tests or Intent** beyond the links and
  the MVP-first order.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A product with merged interviews from CHG-029 | The PM opens the wall | Columns show the outcome, the segments, the stages and the pains under their stage; each pain shows users heard from, top-pain count, frequency and severity, and quotes on hover |
| AC-02 | The wall | The PM clicks "Choose as target" on a pain | Prioritization opens with that pain selected; nothing is chosen until the PM gives a reason |
| AC-03 | A product with no merged interview (failure case) | The wall opens | It says there are no pain points yet and links to the sessions |
| AC-04 | Any Block C page | It opens | The Block C bar shows C1 to C5, the current one marked, and done steps ticked |
| AC-05 | Three chosen options | Their solution pages are drafted | Each has User impact and Effort (High, Medium or Low, with why), tagged suggested; the comparison table shows the three side by side |
| AC-06 | The comparison | The PM chooses one as the MVP with a reason | One Guide call drafts core features (1–3), v1 exclusions (1–2) and risks with mitigations (2–3), all suggested; the closing line is built from the segment, the target and the MVP |
| AC-07 | `draftMvp` is called | Its input is built | It holds the MVP solution, its story map, the target, the goal and the guardrails only |
| AC-08 | An MVP | The PM chooses another option | The new one is the MVP; the earlier one stays in the log as superseded; no option is deleted |
| AC-09 | A risk of the MVP | The PM clicks "Add as assumption" | It becomes an assumption of that solution, unplaced on the map |
| AC-10 | An invalid `draftMvp` output twice (failure case) | It is checked | The section shows Retry; the PM can write the items by hand |
| AC-11 | The users behind the target have two user types | The closing line is built | The PM picks which segment it names |
| AC-12 | The Block C scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the printed ratings and MVP drafts |

## Notes

- **OST check.** Torres compares several solutions for one target and tests their assumptions
  before betting. The skill chooses one MVP after comparing them on impact and effort. Here the
  MVP is the trio's **first bet**, not a verdict:
  - the other two options are kept, and their assumptions can still be listed and tested;
  - the solution going forward is still the PM's decision in Tests (CHG-013b).

  So the skill's order is kept and Torres' principle holds: no departure.
- **Risks and assumptions.** The skill's risks overlap with assumptions (CHG-011). They stay
  separate, as the skill has them, and the PM promotes a risk with one click. The Devil's
  Advocate still never receives the team's or the Guide's assumptions; a risk added as an
  assumption is the team's.
- **Wall numbers** come from stored data only: a pain's evidence links to its cards, a card to
  its session's Prioritize cards (letter, frequency, severity, top). Interviews from before
  CHG-029 have none, so those pains show only users heard from.
- **No new model call for the wall or the closing line.** Impact and effort ride on the existing
  `describeSolution` call; `draftMvp` is the only new call.
- **Open for the owner:** none known.

### Implementation notes (2026-11-11)

- **Wall:** `engine/wall.ts` builds it from the tree and the sessions behind each pain (no model,
  no new storage). `painFacts` gives users heard from, the top-pain count (sessions whose
  `topPainOf` is that card) and each user's Prioritize frequency and severity; Prioritization's
  Customer hints show the same. A pain whose parent is another pain is shown on that post-it.
- **Choose as target:** the route `#/products/:id/prioritize/:nodeId` opens the level of that pain
  (its parent) with the row selected and its Choose form open; nothing is chosen until the PM
  gives a reason.
- **Ratings:** `describeSolution` returns `impact` and `effort` (checked: High, Medium or Low
  with a why); they are stored as JSON with `suggested`, replaced by Draft again only while
  suggested, and set by the PM with `PUT /api/solutions/:id/rating/:field`.
- **MVP:** migration 27 adds `mvps` and `mvp_items`. Choosing one supersedes the current MVP of
  the target (kept in the log), builds the closing line and calls `draftMvp` once (retried once
  when invalid). Items keep `suggested` until edited; the PM's own items survive Draft again.
  The closing line follows the chosen segment until the PM edits it; an empty edit restores the
  built line. A risk becomes a team assumption (`exercise = premortem`, category chosen by the PM).
  "v1" is allowed by the number guard (the skill's own word).
- **Bar:** `BlockCBar` on every Block C page; ticks come from `GET /api/products/:id/block-c`
  (pains in the tree, a target, two or more options rated, an MVP).
- **Tests:** `tests/block-c.test.ts` (AC-01 to AC-11, checks, closing line) and
  `tests/web/block-c-ui.test.tsx` (wall, bar, Choose as target, comparison and MVP on screen).
- **Eval (sonnet):** both `draft-mvp` scenarios pass (fridge and mall: three core features from
  the story map, two v1 exclusions, three risks with specific mitigations, one of them about the
  guardrail). The describe scenarios print impact and effort. The CHG-010 scenario "signs to free
  spaces get no guardrail warning" fails often; it fails two times in three on `main` too, so it is
  a known flaky case, not caused by this change.
