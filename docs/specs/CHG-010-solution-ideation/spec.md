# Spec: CHG-010 | Solution ideation

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 9 (Phase 5), taking **migration 11** after the renumbering of sections 16 and
CHG-008b. It builds on [CHG-009](../CHG-009-prioritization/spec.md): ideation starts from the
product's target opportunity.

## Problem and goal

Once the trio has chosen a target opportunity, nothing helps them generate and compare ways to
solve it. Several sources of ideas exist but go unused:

- ideas users and stakeholders already gave, which sit in the tree;
- prompts that help the team think wider than the obvious answer.

When the team picks a solution, nothing records how it solves the opportunity, what the
experience would be step by step, or whether it breaks a guardrail.

Goal: an ideation page for the target opportunity. The trio adds ideas next to seeds taken from
the tree, and can reveal thinking prompts and ideas from an independent Solution Explorer. They
choose up to three ideas, preferably of different types. The Guide drafts, for each chosen
solution, how it solves the opportunity, a story map, and a guardrails check. Every draft is
marked "suggested" until the PM edits it.

## Scope

Includes:

1. **Ideation page** (`#/products/:id/ideate`, linked from the product tree and from the
   prioritization page once a target exists).
   - **No target:** the page says so and links to prioritization (AC-06).
   - **Pinned card:** the target opportunity with its counter, its strongest user quotes (up
     to three), the product goals (`outcome` nodes) and the guardrails (item 6).
2. **Idea board.**
   - The PM types ideas in, each with a **type** (digital, physical or process) and an
     optional author.
   - **Seeds** are already on the board, labelled by origin:
     - **User idea:** `idea` nodes with user evidence, from step 12 or a user's step 8.
     - **Stakeholder idea:** `idea` nodes with stakeholder evidence, from step 8 (options and
       first bet).
   - Seeds compete on equal terms and are **never pre-selected**. Their type is unset until the
     PM sets it.
   - Ideas can be edited and deleted. A seed can only be retyped or chosen, not edited.
3. **Thinking prompts** (hidden by default). Built in code, with no model: three "How might we…"
   prompts from the target's text, and the four lenses as questions (another industry, remove
   a constraint, invert the problem, change the business model).
4. **Solution Explorer** (hidden by default).
   - Revealing it calls the Explorer once for this target.
   - It returns three to six ideas, each with a lens and a type, shown with an "Explorer" label.
   - **More ideas** calls it again and adds to the list.
5. **Choose up to three.**
   - The PM marks ideas as chosen; a fourth is refused.
   - When two or more chosen ideas share the same type, a warning says that different
     approaches should be compared. The PM can continue (AC-03).
   - Each chosen idea becomes a **solution**.
6. **Guardrails.** The tree has no separate guardrail kind. In Block A step 2, a guardrail is a
   goal saying what must never happen. So guardrails are the product's `goal` nodes whose text
   reads as a limit, matched in code: "must not", "never", "should not", "can't", "cannot",
   "without harming", or a leading "Guardrail". The pinned card lists them.
7. **Solution page** (one per chosen idea), drafted when it first opens, in **one Guide call**
   (`describeSolution`):

   | Field | Content |
   | --- | --- |
   | How it solves | One paragraph tying the solution to the target opportunity and its quotes; tagged "suggested" until the PM edits it |
   | Story map | Four to seven steps specific to this solution; each step "suggested" until edited. The PM can edit, add, delete and reorder |
   | Guardrails check | A warning naming the guardrail it may break, or nothing |

   **Draft again** replaces only the parts still marked suggested.
8. **AI contracts and isolation, in code** (guide 9.2):

   | Method | Receives | Returns | Never receives |
   | --- | --- | --- | --- |
   | `exploreSolutions` | The target opportunity's text and user quotes, product goals, guardrails | Three to six ideas: text, type, lens | The team's, users' or stakeholders' ideas, and other solutions |
   | `describeSolution` | One solution (text, type), the target opportunity and its quotes, guardrails | `howItSolves`, `steps` (4–7), `guardrail` (`{ index, why }` or null) | Other ideas or solutions |

   - **Checks in code:** counts, types, lenses, non-empty texts, and the number guard against
     the input. A `guardrail.index` must point at a guardrail given. The warning text is built
     in code from that guardrail's own words plus the model's `why`.
   - An invalid output is retried once. A second failure shows Retry on the board or on the
     solution page; the PM can still fill the fields by hand.
   - Each method has a prompt in `prompt.ts`, a simulated version, and a test that inspects the
     input it is given (isolation).
9. **Storage: migration 11**, one transaction:

   | Table | Columns |
   | --- | --- |
   | `ideas` | `id`, `product_id`, `opportunity_id`, `text`, `type` (`digital`, `physical`, `process`, or null), `origin` (`team`, `user`, `stakeholder`, `explorer`), `author`, `lens`, `source_node_id`, `chosen`, `created_at` |
   | `solutions` | `id`, `idea_id`, `how_it_solves`, `how_suggested`, `guardrail_warning`, `status` (`draft`, `ready`), `created_at` |
   | `story_steps` | `id`, `solution_id`, `position`, `text`, `suggested` |

   An idea board belongs to one target opportunity. Choosing a new target opens a new board,
   and the old one is kept.
10. **Code:** `ideation-engine.ts`, `ideation-store.ts`, pages `Ideate.tsx` and `Solution.tsx`.
11. **Eval:** scenarios for the mall's target "I can't tell if there are free spots":
    - the Explorer returns distinct lenses and no team idea;
    - "Signs to free spaces on each level" gets a specific story map and no guardrail warning;
    - "Let drivers park on the side streets when it is full" is warned against "It must not
      push traffic onto the neighbors' streets".

    Run on sonnet.
12. **Docs:** architecture overview, PRD (a new capability), `AGENTS.md` (the isolation rule
    for the Explorer).

Does not include:

- assumptions and tests for a solution (CHG-011 to CHG-013);
- comparing mechanisms beyond the type (see Notes);
- merging or ranking ideas automatically.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A target opportunity and idea nodes in the tree | Ideation opens | The pinned card and every seed are shown; no idea is chosen |
| AC-02 | The Explorer panel is revealed | Its call is built | The input holds no team, user or stakeholder idea and no solution |
| AC-03 | Chosen ideas sharing a type | The PM chooses them | A warning appears; the PM can continue; a fourth choice is refused |
| AC-04 | A chosen solution | Its page opens | "How it solves" and the story map are drafted and tagged suggested |
| AC-05 | A solution that conflicts with a guardrail | Its page opens | A warning names that guardrail in its own words |
| AC-06 | No target opportunity (failure case) | The PM opens ideation | The page sends them to prioritization |
| AC-07 | A drafted field the PM edits | It is saved | Its "suggested" tag goes; Draft again leaves it alone |
| AC-08 | The story map | The PM adds, deletes, edits and reorders steps | The order and texts are kept |
| AC-09 | `describeSolution` is called | Its input is built | It holds this solution and the target only, never another idea or solution |
| AC-10 | A guardrail index that does not exist, or an invalid draft twice (failure case) | It is checked | The warning is dropped or the page shows Retry; nothing invented is shown |
| AC-11 | Migration 11 fails partway (failure case) | The app starts | The database is unchanged |
| AC-12 | The ideation scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the printed ideas, drafts and warnings |

## Notes

- **Guardrails without a guardrail kind.** CHG-006a's step 2 offers "one guardrail" as a goal
  proposal, so guardrails live among `goal` nodes. The text match is simple and visible: the
  pinned card shows exactly which goals count as guardrails. If it proves too loose or too
  strict, a later change can let the PM mark a goal as a guardrail.
- **One Guide call per solution.** Guide 9.2 lists three Guide jobs. They share the same
  input, so they run as one `describeSolution` call: one third of the calls and the latency.
  Isolation is unchanged: no other idea or solution is ever passed.
- **Mechanism.** The warning compares types (digital, physical, process), which code can check.
  "Same mechanism" needs judgement, so it is left to the trio. The type warning is the cue.
- **Thinking prompts need no model.** They are fixed patterns filled with the target's text,
  so they cost nothing and can't invent anything.
- **Owner's check after merge (guide section 14):** run one ideation session.
- **Tests:**
  - Unit: guardrail matching, the Explorer and describe checks, and the warning built from the
    guardrail's words.
  - Engine: seeds, the board, choosing (including the limit and the type warning), drafts,
    edits that clear "suggested", Draft again, story map ordering, isolation per method, and
    failures.
  - Storage: migration 11 and rollback.
  - UI: no target, the pinned card, seeds, the hidden panels, choosing, and the solution page.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- **Seeds** are copied from the tree when the board is opened, once per idea node. Later merges
  add new seeds the next time it opens.
- **Unchoosing** an idea keeps its solution, so its drafts and edits come back if it is chosen
  again. Deleting an idea deletes its solution.
- **Explorer ideas** can be retyped, chosen or deleted; their text can't be edited, as with
  seeds.
- Verified: `npm run typecheck`, `npm test` and `npm run build` pass.
- **Eval, 2026-11-10, sonnet** (`npm run eval:guide -- sonnet CHG-010`):

  | Scenario | Result |
  | --- | --- |
  | Explorer | Passed in both runs: six ideas, four lenses, three types each time. One idea avoided the neighbors' streets on its own |
  | Signs to free spaces | Specific story maps every time. But the guardrail check warned in 2 of 4 runs about a remote side effect ("drivers who turn away may use the streets"), including 1 of 2 after a prompt fix |
  | Side-street parking | Warned against "It must not push traffic onto the neighbors' streets" in 4 of 4 runs |

  The prompt was tightened once, to "flag only when the solution itself does what the
  guardrail forbids". It was not tuned further to this example. A cautious warning is
  advisory, and missing a real one would be worse. Owner to judge whether it warns too often
  on real solutions.
