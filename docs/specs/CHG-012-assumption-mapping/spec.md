# Spec: CHG-012 | Assumption mapping

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 10.2 (Phase 6, second half) and its acceptance criteria AC-05 to AC-07. It builds on
[CHG-011](../CHG-011-assumption-ideation/spec.md): it maps the assumptions listed there. This
change takes **migration 13**.

## Problem and goal

CHG-011 leaves each chosen solution with a list of assumptions, often a long one. Not all of
them can be tested, and testing the wrong ones wastes the team's time: an assumption that
matters little, or that the tree already backs, is not worth a test. The trio needs to see which
assumptions are both **important** and **unproven**, and agree on the few to test first.

Goal: a two-by-two map per product, with importance up and evidence to the right. The PM places
each assumption; for the one selected, the Guide shows the evidence found in the product tree
and suggests which side of the evidence axis it belongs on. The PM accepts or moves it. The
top-left quadrant (important, little evidence) holds the candidates, and the PM marks two or
three per solution as **test first**, which CHG-013 will carry into testing.

## Scope

Includes:

1. **Map page** (`#/products/:id/map`, linked from the assumptions page).
   - **Solution pills,** as on the assumptions page, plus **All**. A pill shows only that
     solution's assumptions; a shared assumption shows under each of its solutions, marked
     **test once**.
   - **Unplaced list:** the assumptions not on the map yet, with their category and origin.
   - **The map:** four quadrants. Importance: **Important** (top) / **Less important** (bottom).
     Evidence: **Little evidence** (left) / **Some evidence** (right). The top-left quadrant is
     labelled **Test first candidates**.
   - **Placing:** the PM selects an assumption and places it with the quadrant buttons (keyboard
     and screen-reader friendly; no drag-and-drop needed). It can be moved at any time, or taken
     back to the unplaced list.
2. **Evidence hint** (guide: "the Guide shows the evidence found in the product tree").
   - On selecting an assumption, the hint panel shows the evidence rows from **this product's
     tree** that bear on it: each with its exact quote, who said it (user or stakeholder), the
     node it sits on, and whether it **supports** or **contradicts** the assumption.
   - **Suggested side, in code:** no row found → "No evidence found" and the suggestion
     **Little evidence**; at least one row from a user → **Some evidence**. Rows only from
     stakeholders still suggest **Little evidence** ("only stakeholders said it"). An assumption
     from Block A ("Strategy") gets its own node's rows as well, and is never treated as evidence
     for itself.
   - The suggestion is shown as a dashed marker on that side; the PM **Accepts** it or places the
     assumption elsewhere. Importance is never suggested: it is the trio's call.
   - The hint is generated **once** per assumption and stored. Editing the assumption's text in
     CHG-011's page clears it, so the next selection builds a new one.
3. **Shared assumptions** (guide AC-05): a position belongs to the assumption, not to a
   solution, so a shared assumption is placed once and counts for every solution it is linked
   to.
4. **Test first.**
   - Only an assumption in the top-left quadrant can be ticked **Test first**; moving it out of
     that quadrant unticks it.
   - **Done mapping** at the bottom checks each chosen solution. If one has **fewer than two**
     test-first assumptions (or more than three), a warning names it; the PM can still continue
     (guide AC-07). The test-first list per solution is shown as the page's output.
5. **AI contract and isolation, in code:**

   | Method | Receives | Returns | Never receives |
   | --- | --- | --- | --- |
   | `findEvidence` (the guide's `summarizeEvidence`, mapping hint) | One assumption's text and category, and this product's evidence rows, numbered (quote, user or stakeholder, node text) | The numbers of the rows that bear on it, each with `supports` or `contradicts`; possibly none | Other assumptions, any solution or story map, Guide or Devil's Advocate output, other products |

   - **Checks in code:** every number exists and appears once; the relation is valid. Quotes are
     never taken from the model: the hint shows the stored row by its number. An invalid output
     is retried once, then the panel shows Retry and the assumption can still be placed by hand.
   - The method has its prompt, a simulated version, and a test that inspects its input.
6. **Storage: migration 13**, one transaction:

   | Table | Columns |
   | --- | --- |
   | `assumption_positions` | `assumption_id` (primary key), `importance` (`high`, `low`) nullable, `evidence` (`little`, `some`) nullable, `suggested` (`little`, `some`) nullable, `hint` (JSON: row ids and relations) nullable, `test_first` (0/1), `updated_at` |

   A row with both axes null is an unplaced assumption that already has a hint. Deleting or
   merging an assumption removes its position (the kept one keeps its own).
7. **Code:** `mapping-engine.ts` (or an extension of `assumptions-engine.ts`, decided at
   implementation), `assumption-positions` in `assumptions-store.ts`, page `Map.tsx`.
8. **Eval:** with the car park tree's evidence rows:
   - "Drivers want to know about free spaces before they go in" finds the matching user quotes as
     supporting;
   - "Drivers will pay for a reserved space" finds none.

   Run on sonnet.
9. **Docs:** architecture overview, PRD (a new capability, CAP-11), `AGENTS.md` (the mapping
   hint's isolation; importance is never suggested).

Does not include:

- test cards, learning cards and choosing which solution survives (CHG-013);
- ordering assumptions inside a quadrant, or a score of any kind.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Assumptions listed for a chosen solution | The map opens | They are in the unplaced list, and the four quadrants are shown with the top-left marked as test-first candidates |
| AC-02 | An assumption on the map | The PM places it in a quadrant, then moves it | Its position is stored and shown in the new quadrant |
| AC-03 | An assumption that user quotes in the tree back | It is selected | The hint shows those quotes, who said them, and supports or contradicts; it suggests Some evidence |
| AC-04 | `findEvidence` is called | Its input is built | It holds this assumption and this product's evidence rows only: no other assumption, solution or product |
| AC-05 | An assumption shared by two solutions | It is placed on the map | It appears once on the map and counts for both solutions |
| AC-06 | An assumption with no evidence in the tree | It is selected | The hint says "No evidence found" and suggests Little evidence |
| AC-07 | A solution with fewer than two test-first assumptions | The PM clicks Done mapping | A warning names the solution; the PM can continue |
| AC-08 | An assumption outside the top-left quadrant | The PM looks for Test first | It cannot be ticked; moving a ticked one out unticks it |
| AC-09 | A hint already built for an assumption | It is selected again | No new model call is made; after its text is edited, the next selection makes one |
| AC-10 | An output that names a row that does not exist, twice (failure case) | It is checked | It is retried once, then the panel shows Retry; the assumption can still be placed by hand |
| AC-11 | Migration 13 fails partway (failure case) | The app starts | The database is unchanged |
| AC-12 | The mapping scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the printed rows |

## Notes

- **Why a model call at all.** Guide 10.2 says the hint is "assembled in code from evidence
  rows". Which rows bear on an assumption is a matter of meaning, so the model only picks row
  numbers and a relation; everything shown (quotes, who, node) comes from stored rows, and the
  suggested side is computed in code from what was picked. If the owner prefers no model call,
  the alternative is to show the target opportunity's rows (and a Strategy assumption's own
  node) for every assumption; it is simpler but shows the same rows for all.
- **Importance is not suggested.** The guide speaks of "a suggested quadrant"; this spec
  suggests only the evidence side, because how much an assumption matters to the solution is
  the trio's judgment, not something the tree records. The PM places it on the importance axis.
- **Two levels per axis.** The map is a true two-by-two with four positions, not a free canvas:
  it is what the output (test-first per solution) needs, and it stays accessible without drag.
- **Contradicting rows count as evidence.** A contradiction is something learned; the hint
  shows it in its own colour so the trio sees the assumption is at risk.
- **Owner's check after merge (guide section 14):** map the assumptions of one solution and
  agree the test-first list.
- **Tests:**
  - Unit: the `findEvidence` check (unknown or repeated numbers, bad relation).
  - Engine: placing and moving, the suggested side from rows (none, users, stakeholders only),
    shared assumptions counted for both solutions, the test-first rule and warning, the hint
    generated once and cleared on edit, isolation, failures.
  - Storage: migration 13 and rollback; delete and merge remove positions.
  - UI: pills, unplaced list, quadrant buttons, the hint panel with Accept, Test first, Done
    mapping with the warning.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- **Engine:** a separate `mapping-engine.ts`; positions live in `assumptions-store.ts`.
- **Evidence rows** are every active node's evidence except cards still marked "my assumption"
  (the PM's own guesses). A Strategy assumption's node therefore adds rows only when people
  said something there.
- **The suggested side is recomputed** from the rows still in the tree each time the map is
  shown, so a row lost when a session is deleted no longer counts.
- **Placing:** four buttons, one per quadrant, with the two on the suggested side marked
  "(suggested side)"; "Take off the map" returns it to the unplaced list.
- **Done mapping** lists the test-first assumptions per solution and warns (without blocking)
  below two or above three.
- **Eval (sonnet):** both scenarios pass; the backed assumption picked the two user quotes as
  supporting, and the reserved-space one picked none.
