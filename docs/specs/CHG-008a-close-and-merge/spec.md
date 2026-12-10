# Spec: CHG-008a | Close a session and merge it into the product tree

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
section 7 (Phase 3). **Owner decisions, 2026-11-10:**

- The rule change of guide section 7.5 is approved: during a merge, the Scribe also
  receives this product's tree.
- CHG-008 is split in two. This change, CHG-008a, covers closing a session, the merge review,
  the product tree with its two views, and opportunity counters. **CHG-008b** covers
  suspected-pain states, coverage by user type, and contradictions.

Builds on [CHG-007](../CHG-007-block-b-opportunities/spec.md), which must be merged first.
This change takes migration 8, so later changes move up by one (CHG-008b takes 9).

## Problem and goal

Each session ends as its own tree. Nothing gathers what several stakeholders and users said
about the same product, so a single story is never counted and an opportunity heard five
times looks the same as one heard once.

Goal: every product has one living tree. After each session, the PM closes it and runs a
merge review. For each card, the Scribe proposes where it goes, and the PM accepts, moves
or rejects it. Nothing reaches the product tree without the PM's decision. Each
opportunity shows how many distinct users backed it, for example "3 of 5 users".

## Scope

Includes:

1. **Rule change (approved 2026-11-10).** In `AGENTS.md`, "A provider receives only the
   current session; products and sessions never mix" becomes "A provider receives only the
   current session, plus its own product's tree during a merge. Products never mix."
2. **Close a session.** The session screen gets **Close session**, available at any step. It
   asks **Merge now** or **Later**.
   - Later marks the session "pending merge".
   - The product page shows how many sessions are pending, with a **Merge** link on each.
   - A closed session can be reopened. That is allowed only while it is pending, and the
     cards can no longer be edited once it is merged.
   - A session with no cards closes straight to merged, with nothing to review.
3. **Merge review** (a new page). The session's cards are shown one by one, in step order,
   each with the Scribe's proposal and its one-line reason:

   | Proposal | Meaning | If accepted |
   | --- | --- | --- |
   | `same` | The card says what an existing node says | The node gains one evidence row |
   | `new` | Nothing like it yet | A new node, at the top of its kind or under a parent |
   | `child` | A more specific case of an existing node | A new node under that node |

   For each card the PM chooses:
   - **Accept** the proposal.
   - **Move** it: pick another node to be the same as, another parent, or "new at the top".
   - **Reject** it: the card stays in its session and does not enter the product tree.

   Rules for the review:
   - Decisions are saved as they are made. A review stopped halfway resumes where it stopped.
   - **Finish merge** applies every decision in one transaction, and the session becomes
     "merged". Until then, the product tree does not change.
   - A card can name, as its parent, another card of the same session that becomes a new
     node, for example an opportunity under a new journey moment.
4. **What a card becomes.** The node kind comes from the card's step, in code:

   | Steps | Node kind |
   | --- | --- |
   | 0 Clarify, 9 Context and habits | `context` |
   | 1 Mission and vision | `mission` |
   | 2 Business goal | `goal` |
   | 3 Rationale, 4 Evidence today | `rationale` |
   | 5 Product goal | `outcome` |
   | 6 User types | `user_type` |
   | 7 Suspected pains | `suspected` |
   | 8 Solution in mind, and any card tagged `idea` | `idea` |
   | 10 Journey moments | `moment` |
   | 11 Current alternatives | `alternative` |
   | 12 Opportunities | `opportunity` |

   - A new node's text is the card's own words: the statement for a proposal card, the
     answer for a question card. The model's text never replaces a node's text or a quote.
   - Each merged card adds one **evidence** row with:
     - the card's quote, or its answer when it has no quote;
     - the person, the session, and the card;
     - the role: `stakeholder` for a Block A card, `user` for a Block B card.
   - A Block A assumption card keeps its mark: its node or evidence shows "my assumption",
     dashed, until a stakeholder answers it in a later session.
   - A step 10 or 12 node keeps the card's tag (pain, need, desire).
5. **The Scribe** (`proposeMerge`, guide 7.5):
   - **Input:** this product's tree (node ids, kinds and texts only) and the closing
     session's cards (position, step, kind, mark, what was said, answer, tag, quote).
   - **Output:** one item per card, with `proposal` (`same`, `new`, `child`), then
     `targetNodeId` for `same`, `parentNodeId` or `parentCard` for `child`, or neither
     for a `new` at the top. Each item also has a one-line `reason`.
   - **Rules in code:**
     - Every node id must belong to this product.
     - A `same` target must have the card's own node kind.
     - A `parentCard` must be another card of this session.
     - An invalid item is not fatal: that card is offered as `new` (AC-07).
     - A wrong number of items is retried once; if it fails again, every card is offered as
       `new` and the review can still go on.
   - Claude Code gets its own prompt and schema; the simulated provider proposes `same` on an
     exact text match and `new` otherwise.
6. **Product tree page**, from the product page, in two views:
   - **Simple:** mission, goals, user types, moments, and opportunities, each opportunity
     with its counter ("3 of 5 users") and tag.
   - **Full:** every node of every kind, with every piece of evidence: quote, person, role
     and a link to the session.
   - **Counter:** the number of distinct user sessions with evidence on the node or its
     children, out of the merged sessions of this product that have at least one Block B
     card. Stakeholder sessions never count.
7. **Deleting a merged session** removes its evidence rows, so counters go down. A node left
   with no evidence is kept and flagged "no evidence left" (AC-08). Deleting a product
   deletes its tree.
8. **Storage: migration 8**, one transaction, rolled back whole on failure:

   | Table | Columns |
   | --- | --- |
   | `tree_nodes` | `id`, `product_id`, `parent_id`, `kind`, `text`, `tag`, `status` (`active`, `assumption`, `orphaned`), `created_at` |
   | `evidence` | `id`, `node_id`, `session_id`, `card_id`, `quote`, `person`, `role`, `mark`, `created_at` |
   | `merge_items` | `session_id`, `card_id`, `position`, `proposal`, `target_node_id`, `parent_node_id`, `parent_card_id`, `reason`, `decision` (`pending`, `accepted`, `moved`, `rejected`), plus the moved-to target |
   | `sessions` | new: `closed_at`, `merge_state` (`open`, `pending`, `merged`); existing sessions are `open` |

9. **Code structure** (guide 13.3): a new `app/src/server/engine/merge-engine.ts`; SQL in
   `storage/`; pages `MergeReview.tsx` and `ProductTree.tsx`.
10. **API:**
    - `POST /api/sessions/:id/close` with `{ mergeNow }`, and `POST /api/sessions/:id/reopen`.
    - `POST /api/sessions/:id/merge` starts the review or resumes it.
    - `PATCH /api/sessions/:id/merge/items/:cardId` saves a decision.
    - `POST /api/sessions/:id/merge/finish` applies the decisions.
    - `GET /api/products/:id/tree` returns the product tree.
11. **Eval:** merge scenarios built from the guide's examples:
    - "Didn't know if there was space" against an existing "Can't tell if there are free
      spots" → `same`.
    - "Queue at the pay machine" under "Paying is slow" → `child`.
    - "Forgot which level I parked on" with no match → `new`.
    - A first session into an empty tree → all `new`, with opportunities placed under their
      moments.

    Each scenario prints every proposal and reason. Run on sonnet.
12. **Docs:** architecture overview, PRD (a new capability for the product tree), `AGENTS.md`.

Does not include (CHG-008b):

- the three suspected-pain states, and a suspected pain becoming an opportunity when users
  confirm it;
- coverage by user type and the session's "user type" field;
- `conflict` proposals and contradictions shown side by side;
- prioritization (CHG-009).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A session with cards | The PM closes it and picks Later | It shows as pending merge and the product page counts it |
| AC-02 | A pending session | The PM runs the merge review | Each card has one proposal with its reason, and nothing changes in the product tree until the PM finishes |
| AC-03 | A card accepted as `same` | The PM finishes the merge | The node gains one evidence row; if it is an opportunity, its counter goes up by one user session |
| AC-04 | Two user sessions that mention the same opportunity | Both are merged | The counter reads "2 of 2 users" |
| AC-05 | A card the PM moves or rejects | The PM finishes | A moved card goes where the PM chose; a rejected card adds nothing to the product tree |
| AC-06 | A review stopped halfway | The PM returns | The decisions made so far are kept |
| AC-07 | A proposal pointing to a node of another product, or of the wrong kind (failure case) | It is validated | That item is rejected and the card is offered as `new` |
| AC-08 | A merged session | The PM deletes it | Its evidence rows go, counters go down, and nodes left without evidence are flagged, not deleted |
| AC-09 | The Scribe fails twice or times out (failure case) | The review opens | Every card is offered as `new` with a note, and the PM can still merge |
| AC-10 | A Block A assumption card | It is merged | Its evidence shows "my assumption", dashed |
| AC-11 | Any merge call | Its input is built | It holds this product's tree and this session's cards only, never another product's |
| AC-12 | The product tree page | The PM switches views | Simple shows the main kinds with counters; Full shows every node with its quotes, people and session links |
| AC-13 | A first session merged into an empty tree | The PM accepts everything | Opportunities sit under the moments they came from (via `parentCard`) |
| AC-14 | Migration 8 fails partway (failure case) | The app starts | The database is unchanged |
| AC-15 | The merge scenarios | `npm run eval:guide` | Item counts, id and kind checks pass; the owner reads the printed proposals before merge |

## Notes

- **Two kinds the guide did not name.** Steps 0 and 4 have no kind in guide 7.4. Here they map
  to `context` and `rationale`, so no new kind is needed. Revisit if the owner prefers a
  separate `evidence` kind.
- **Apply on finish, not per card.** Applying all decisions in one transaction keeps "nothing
  changes until the PM decides" simple to check, and makes a half-done review harmless.
- **Counters count sessions, not cards.** Two cards of one user on the same opportunity count
  once.
- **Reopening** is allowed only while pending, so evidence never points at a card that
  changed after it was merged.
- **Owner's check after merge (guide section 14):** merge at least three sessions of one
  product.
- **Tests:**
  - Unit: the Scribe's validation (ids, kinds, `parentCard`) and the step-to-kind map.
  - Merge engine: proposals, decisions, resuming, finish, counters, deletion, and Scribe
    failure.
  - Storage: migration 8 and rollback.
  - UI: close, the review, and both views.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- Built on the CHG-007 branch (PR #15), which was still open; this PR shows its own changes
  once #15 is merged.
- **Node marks are derived.** `tree_nodes.status` stores only `active` or `orphaned`. A node is
  shown as "my assumption" when every piece of its evidence is an assumption, so it turns
  solid by itself once a later stakeholder answer is merged into it.
- **Parent cards.** A `child` can hang from another card of the same session. Finish creates
  the nodes first, then sets those parents. When the Scribe gives an unknown parent node
  together with a valid parent card, the card is used, and the unknown id is never stored.
- **Two cards of one session about the same thing** cannot be `same` (neither is in the tree
  yet). The Scribe prompt says to make the second a `child` of the first. Found in the eval:
  until that rule was added, such a card fell back to `new`.
- A closed session (pending or merged) refuses changes with 409: answers, edits, ticks and
  moving between steps. The screen shows "Session closed" with Merge now and Reopen, or
  "Session merged" with a link to the tree.
- **Eval, 2026-11-10, sonnet** (`npm run eval:guide -- sonnet CHG-008a`, two runs): 4 of 4
  pass both times.
  - "Didn't know if there was space" → `same` as "Can't tell if there are free spots".
  - "Queue at the pay machine" → `child` of "Paying is slow".
  - "Forgot which level I parked on" → `new`.
  - In an empty tree: the moment → `new`; its pain → `child` of the moment card; its need →
    `child` of the pain card, a defensible place, so the scenario only requires `child`.
  - Median 2.9 s. Two prompt fixes came out of the first runs (`new` versus `child` of a card,
    and same-session matches).
- Verified: `npm run typecheck`, `npm test` and `npm run build` pass.
