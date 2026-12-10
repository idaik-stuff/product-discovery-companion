# Spec: CHG-011 | Assumption ideation

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 10.1 (Phase 6, first half). The guide builds CHG-011 and CHG-012 (the map) as two
separate pull requests. This change takes **migration 12**, and CHG-012 will take 13. It builds
on [CHG-010](../CHG-010-solution-ideation/spec.md): assumptions are listed for the solutions
chosen there.

## Problem and goal

A chosen solution rests on things that must be true for it to work: that people want it, can
use it, that the team can build it, that it pays, and that it causes no harm. Nothing yet makes
the trio name those assumptions. Without them there is nothing to test, and the riskiest belief
goes unchecked. The strategy itself may also still rest on the PM's own Block A assumptions.

Goal: an assumptions page for the chosen solutions with two exercises:

- a **story map walk**, naming assumptions step by step;
- a **pre-mortem**, imagining the solution failed.

The team writes first. A Guide panel and an independent Devil's Advocate can add more, both
hidden by default. Then a **converge** view shows where each item came from, merges
duplicates, marks assumptions shared by several solutions, and flags categories nobody
covered.

## Scope

Includes:

1. **Assumptions page** (`#/products/:id/assumptions`, linked from ideation once a solution is
   chosen).
   - **Solution pills:** one per chosen solution of the current target.
   - **Pinned card:** the solution and its "how it solves".
   - **No chosen solution:** the page links back to ideation.
2. **Five categories,** one per assumption:

   | Category | Question |
   | --- | --- |
   | Desirability | Do they want it? |
   | Usability | Can they use it? |
   | Feasibility | Can we build or run it? |
   | Viability | Is it good for the business? |
   | Ethics | Could it cause harm? |

3. **Exercise 1, story map walk.**
   - Under each step of the solution's story map, the PM types the team's assumptions, each with
     a category.
   - **Thinking prompts** (hidden by default): one question per category, filled with the
     solution's text, in code.
   - **Guide suggestions** (hidden by default; `suggestAssumptions`), shown in the panel:
     - for every story map step, at least one suggestion, or one line saying why it sees none
       there;
     - two **line checks**: does the solution really solve the opportunity, and does solving it
       move the product goal.
   - A suggestion is added only when the PM clicks **Add**. It then lands under its step,
     highlighted "just added", with origin Guide.
4. **Exercise 2, pre-mortem,** below a divider.
   - "It is six months later and this solution failed. Why?"
   - The PM types the team's reasons first, each with a category.
   - The **Devil's Advocate** panel (`preMortem`, an independent agent, hidden by default) can be
     opened only **after the team has written at least one reason**. It adds three to six
     reasons of its own, each with a category, and the PM adds the ones that hold.
5. **Unconfirmed strategy** (guide addition).
   - Every Block A node still marked "my assumption" (mission, goal, rationale, product goal,
     user type, suspected pain) is offered at the top of the page as a possible assumption,
     with its origin shown.
   - **Add** turns it into an assumption with origin Strategy and a link to the node.
   - Which of them the solution depends on is the PM's call, so they are offered, never added
     automatically.
6. **Converge** (a view at the bottom of the page).
   - Every assumption shows its **origin**: Team, Guide, Devil's Advocate or Strategy.
   - **Merge duplicates:** the PM picks one assumption to merge into another. The merged one is
     hidden, and its solutions move to the kept one.
   - **Shared:** an assumption can be linked to other chosen solutions ("Also for…"). One linked
     to two or more solutions is marked **test once**.
   - **Coverage check:** for each solution, the categories with no assumption are listed
     (AC-03).
7. **AI contracts and isolation, in code** (guide 10.1):

   | Method | Receives | Returns | Never receives |
   | --- | --- | --- | --- |
   | `suggestAssumptions` | The solution, its "how it solves", its story map (numbered steps), the target opportunity, the product goals | Per step: suggestions `{ text, category }` or a `none` reason; plus the two line checks | Any assumption already written, any other solution |
   | `preMortem` | The solution, its story map, and the target opportunity's evidence rows (quotes and who said them) | Three to six reasons `{ text, category }` | The team's assumptions or reasons, the Guide's suggestions, other solutions |

   - **Checks in code:**
     - every step position appears once, with suggestions or a reason;
     - categories are valid and texts are not empty;
     - the number guard runs against the input.

     An invalid output is retried once, then shown with Retry.
   - Each method has its prompt, a simulated version, and a test that inspects its input.
8. **Storage: migration 12**, one transaction:

   | Table | Columns |
   | --- | --- |
   | `assumptions` | `id`, `product_id`, `text`, `category` (`desirability`, `usability`, `feasibility`, `viability`, `ethics`), `origin` (`team`, `guide`, `devil`, `strategy`), `exercise` (`walk`, `premortem`, `check`, `strategy`), `story_step_id` nullable, `source_node_id` nullable, `merged_into` nullable, `created_at` |
   | `assumption_solutions` | `assumption_id`, `solution_id` |

   The guide's `assumption_positions` table belongs to CHG-012.
9. **Code:** `assumptions-engine.ts`, `assumptions-store.ts`, page `Assumptions.tsx`.
10. **Eval:** for the solution "Signs to free spaces on each level", with its story map:
    - the Guide covers every step or says why not, and returns both line checks;
    - the Devil's Advocate's reasons span at least three categories.

    Run on sonnet.
11. **Docs:** architecture overview, PRD (a new capability), `AGENTS.md` (isolation of the two
    agents).

Does not include:

- the importance × evidence map and test-first choice (CHG-012);
- tests and learnings (CHG-013).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A solution with a story map | The Guide panel is revealed | Every step has a suggestion or a stated reason for none, plus the two line checks |
| AC-02 | The Devil's Advocate panel is revealed | Its call is built | The input contains no team reason, no team or Guide assumption and no other solution |
| AC-03 | A solution missing a category | Converge is shown | The coverage check names the missing category |
| AC-04 | A Block A node still marked "my assumption" | The page opens | It is offered as an assumption with its origin; adding it links to the node |
| AC-05 | No team pre-mortem reason yet | The PM looks for the Devil's Advocate | It cannot be opened yet, with the reason shown |
| AC-06 | A Guide suggestion the PM adds | It is added | It sits under its step, origin Guide, highlighted "just added" |
| AC-07 | Two duplicate assumptions | The PM merges one into the other | One remains, keeping both solutions' links; the other is hidden |
| AC-08 | An assumption linked to two solutions | Converge is shown | It is marked "test once" and listed under both |
| AC-09 | `suggestAssumptions` is called | Its input is built | It holds this solution and the target only: no written assumption, no other solution |
| AC-10 | A Guide output that skips a step, or an invalid output twice (failure case) | It is checked | It is retried once, then the panel shows Retry; nothing is added by itself |
| AC-11 | Migration 12 fails partway (failure case) | The app starts | The database is unchanged |
| AC-12 | The assumption scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the printed suggestions and reasons |

## Notes

- **Nothing is added by itself.** Guide and Devil's Advocate output stays in its panel until the
  PM clicks Add. The guide's "an added suggestion lands under its step" is read as added by the
  PM.
- **The Devil's Advocate waits for the team** (guide: "adds its own after the team's round").
  The gate is one written team reason. Its input still never contains that reason.
- **Strategy assumptions are offered, not inferred.** Working out which Block A assumptions a
  solution "depends on" would be guesswork. Every one still unconfirmed is listed, and the PM
  adds the relevant ones.
- **The two line checks** are stored as assumptions with exercise `check` and no step, so they
  can be mapped and tested like the rest.
- **Owner's check after merge (guide section 14):** review the assumptions of one solution.
- **Tests:**
  - Unit: both checks, including a skipped step.
  - Engine: adding, merging, sharing, coverage, the strategy offers, the Devil's gate,
    isolation per method, and failures.
  - Storage: migration 12 and rollback.
  - UI: the pills, the walk under each step, the hidden panels, Add with "just added", the
    gate, and converge.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- **Panels live in memory.** Guide suggestions and Devil's Advocate reasons are kept per
  solution in the engine until the app restarts; revealing a panel again shows the same
  answer (generated once), and nothing is stored until the PM adds an item.
- **Strategy categories** come from the node kind: mission, goal, rationale and outcome are
  viability; user type and suspected pain are desirability. The PM can change the category.
- **The page** is `#/products/:id/assumptions`, linked from the ideation page once an idea is
  chosen. Solutions are pills; the converge list shows the assumptions of the current one,
  with "also for…" checkboxes for the other chosen solutions.
