# Spec: CHG-009 | Opportunity prioritization

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 8 (Phase 4), with the renumbering of section 16 and CHG-008b: this change takes
**migration 10**. It builds on [CHG-008a](../CHG-008a-close-and-merge/spec.md) and
[CHG-008b](../CHG-008b-suspected-coverage-conflicts/spec.md).

## Problem and goal

The product tree now holds counted opportunities, but nothing helps the trio choose one. A
choice made outside the tool also loses its reason, and nobody notices when later
interviews change the picture.

Goal: the trio compares sibling opportunities one level at a time. Each one is rated on four
criteria, with evidence hints taken from the tree. They choose one **target opportunity**
with a one-sentence reason. The choice goes into a decision log together with a snapshot of
its evidence. When later merges change that evidence, the tool asks whether to review the
decision, and never changes it on its own.

## Scope

Includes:

1. **Prioritization page** (`#/products/:id/prioritize`, linked from the product tree).
   - **The path, one level at a time.** The page starts with the product goal (`outcome`
     nodes) as context, then lists the moments. Choosing a moment shows its child
     opportunities. Choosing an opportunity that has children drills into them.
   - A breadcrumb shows the path, and "Opportunities with no moment" groups root
     opportunities.
   - **Only siblings of one level are compared at a time.**
2. **The matrix.**
   - Rows are the sibling opportunities. Each row shows its tag, its counter ("3 of 5 users"),
     and, for a suspected pain, its state.
   - The four criteria are the columns:

     | Criterion | Question | Hint, built in code from the tree |
     | --- | --- | --- |
     | Size | How many people does it affect, and how often? | The counter, and the number of user sessions behind it |
     | Market | Is it expected by everyone, or a way to stand out? | The `alternative` nodes with evidence from the same user sessions, then the product's `rationale` nodes |
     | Company | Does it fit the mission, the goal and the thesis? | The product's `mission`, `goal` and `rationale` nodes. Each one is labelled "answered", or "my assumption" when all its evidence is the PM's assumption |
     | Customer | How important is it, and how unhappy are they today? | Up to two user quotes on the row, plus that user's answer to "Which of these matters most to you?" (step 12) from the same sessions |

   - Each cell shows its hint, or **"?"** when the tree has nothing for it. A hint is never
     made up.
   - The trio marks each cell **High**, **Medium** or **Low**. The tool never computes a
     score or a ranking.
3. **Choose.**
   - Each row has **Choose**. It asks for a one-sentence reason, and an empty reason is refused.
   - The choice becomes the product's **target opportunity**. It is saved in the decision log
     with a snapshot of its evidence: the counter, the user sessions behind it, and its open
     contradictions.
   - A new choice anywhere in the product **supersedes** the previous one. The old decision
     stays in the log, marked superseded.
   - **A target needs at least one user quote.** A row with no user evidence (including a
     suspected pain that is "not heard yet") shows Choose disabled, with the reason.
4. **Thin evidence.**
   - A row with fewer than two user sessions shows "thin evidence".
   - The page lists **who to interview next**: user types that coverage marks "not interviewed
     yet", and the moments whose opportunities all have fewer than two user sessions.
5. **Review the decision?**
   - When the current target's counter differs from its snapshot, or it has an open
     contradiction it did not have, the prioritization page and the product tree show "The
     evidence changed since this decision. Review it?".
   - The notice links to the matrix where the target sits. The tool never changes a decision
     itself.
6. **Decision log** on the prioritization page. Each entry shows its date, the opportunity, the
   reason, and the snapshot; superseded entries show what replaced them.
7. **Storage: migration 10**, one transaction, rolled back whole on failure:

   | Table | Columns |
   | --- | --- |
   | `ratings` | `node_id`, `criterion` (`size`, `market`, `company`, `customer`), `value` (`high`, `medium`, `low`), `updated_at`; one row per node and criterion |
   | `decisions` | `id`, `product_id`, `kind` (`target_opportunity`; later `solution`, `test_result`), `node_id`, `reason`, `evidence_snapshot` (JSON), `created_at`, `superseded_by` |

8. **Code:** a new `prioritization-engine.ts` (guide 13.3); SQL in `storage/`; page
   `Prioritize.tsx`.
9. **API:**
   - `GET /api/products/:id/prioritization?parent=<nodeId|none>` returns the level: path,
     rows, hints, ratings, the current target, the review notice and who to interview next.
   - `PUT /api/nodes/:id/ratings/:criterion` with `{ value }` (or null to clear).
   - `POST /api/products/:id/decisions` with `{ nodeId, reason }`.
   - `GET /api/products/:id/decisions` returns the log.
10. **Docs:** architecture overview, PRD (a new capability), `AGENTS.md` (the target rule).

Does not include:

- **Any model call.** The guide allows a model to shorten a hint, as long as it only uses the
  evidence passed to it. Here hints are assembled and shortened in code, so there is no
  model call, no prompt and no eval in this change. See Notes.
- A user-type level in the path (see Notes).
- Solution ideation (CHG-010).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A product tree with sibling opportunities under several moments | The PM opens prioritization and picks a moment | Only that moment's child opportunities are compared |
| AC-02 | A cell with no evidence | The matrix is shown | It shows "?", never a made-up hint |
| AC-03 | The PM presses Choose with no reason | It is submitted | It is refused until a reason is typed |
| AC-04 | A suspected pain, or any opportunity, with no user quote | The matrix is shown | Its Choose is disabled, with the reason shown |
| AC-05 | A chosen opportunity | A later merge changes its counter, or adds a contradiction to it | "Review the decision?" appears; the decision is unchanged |
| AC-06 | A new choice | It is saved | The previous decision stays in the log, marked superseded by the new one |
| AC-07 | Ratings set on a row | The PM leaves and comes back | They are kept; no score or ranking is shown |
| AC-08 | A Company hint built on a node that is only the PM's assumption | The matrix is shown | The hint says "my assumption" |
| AC-09 | Rows with fewer than two user sessions, and a user type not interviewed | The page is shown | Those rows show "thin evidence", and the page lists who to interview next |
| AC-10 | Migration 10 fails partway (failure case) | The app starts | The database is unchanged |
| AC-11 | A rating or a choice on a node of another product, or not an opportunity (failure case) | It is sent | It is refused with 400 |

## Notes

- **No model in this change.** Every hint comes from tree data the code already has: counters,
  quotes, alternatives and Block A nodes. Shortening in code means picking whole quotes and
  node texts and capping how many are shown. That keeps "a hint is never made up" trivially
  true, needs no eval, and costs no plan usage. A model that writes one-line hints can come
  later as its own small change.
- **User-type level (to confirm).** The guide's path goes "user types, then moments, then
  opportunities". Our tree does not link an opportunity to a user type: coverage counts
  sessions per type, but no opportunity hangs from one. So the path starts at the moments.
  Possible later change: filter the matrix by the user type of the sessions behind each row.
- **One target per product.** "A new choice at the same level" (guide AC-06) is read as one
  current target per product, which matches "choose one target opportunity". Any new choice
  supersedes the current one.
- **"Matters most" answers** come from step 12 cards that are questions whose text asks which
  matters most. The code looks for the step 12 card with kind `question` in the same session.
  If there is none, the Customer cell shows only quotes.
- **Owner's check after merge (guide section 14):** choose one target opportunity with the
  trio.
- **Tests:**
  - Unit: hint assembly, including the "?" and "my assumption" cases.
  - Engine: levels, ratings, choosing and superseding, the user-quote rule, the snapshot and
    the review notice, thin evidence, who to interview next, and refusals.
  - Storage: migration 10 and rollback.
  - UI: the path and breadcrumb, the matrix, Choose with a reason, the disabled Choose, the
    log, and the notice.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build`. No eval, since
  no prompt or provider changes. Tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.

### Implementation notes (2026-11-10)

- **Suspected pains in the matrix.** A suspected pain that no user has confirmed is still of
  kind `suspected`. It is shown at the top level with Choose disabled, and it can be rated
  (AC-04).
- **Correction to CHG-008a.** A step 12 card that is a question (the closing "Which of these
  matters most to you?") now merges as `context`, not `opportunity`. Its answer is the user's
  ranking, and it feeds the Customer hint as "Most important to them: …". Found while writing
  the CHG-009 tests: that answer was turning into a fake opportunity.
- `PUT /api/nodes/:id/ratings/:criterion` returns the saved rating (200) rather than 204.
- No eval: no prompt or provider changed. The CHG-008a node-kind correction does not touch the
  Scribe prompt.
