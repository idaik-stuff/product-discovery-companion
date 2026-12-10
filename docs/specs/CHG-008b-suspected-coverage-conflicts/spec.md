# Spec: CHG-008b | Suspected pains meet users, coverage, and contradictions

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's implementation guide ("Discovery Companion — Implementation Guide"),
sections 7.2 (the `conflict` proposal) and 7.3. This is the second half of CHG-008, split by
the owner on 2026-11-10. It builds on [CHG-008a](../CHG-008a-close-and-merge/spec.md) and takes
migration 9, so later changes move up by one (CHG-009 takes 10).

## Problem and goal

CHG-008a gathers sessions into one product tree, but three things the guide asks for are
still missing:

- **Suspected pains never meet the users.** A stakeholder's suspected pain stays a separate
  node, even when users describe exactly that friction.
- **Coverage is unknown.** Nothing shows which user types have been interviewed, and which
  have not been heard at all.
- **Contradictions are hidden.** When two people disagree ("revenue first" against "visitors
  first"), the merge can only call the second view "new", so the disagreement gets lost.

Goal: each suspected pain shows whether users confirmed it, with links to their words.
Coverage shows how many sessions were held with each user type. A contradiction is kept as
two nodes, shown side by side, until the PM marks it resolved.

## Scope

Includes:

1. **Suspected pains meet user evidence** (guide 7.3).
   - The Scribe may propose a user's opportunity card as `same` as a `suspected` node. This
     is the one exception to "`same` keeps the card's kind".
   - When the PM accepts it, the node gains the user's evidence and its kind becomes
     `opportunity`. It keeps a mark that it started as the stakeholder's suspicion
     (`was_suspected`), along with the stakeholder's evidence.
   - Every node that is or was a suspected pain shows one of three states. Code computes them
     from its evidence:

     | State | When |
     | --- | --- |
     | heard from N users | At least one user session's evidence, and no open contradiction from a user. N counts distinct user sessions |
     | not heard yet | No user evidence |
     | contradicted | An open contradiction whose other side has user evidence |

   - "heard from N users" links to those users' quotes (the Full view, or a tooltip list in
     the Simple view).
   - The Simple view lists suspected pains in their own group, "What stakeholders suspected",
     each with its state. A suspected pain that became an opportunity also shows its usual
     counter.
2. **Coverage by user type** (guide 7.3).
   - The new-session form gains an optional **User type** field. It is a list of this
     product's `user_type` nodes, plus "not set". In the product page's session list, the PM
     can also set it or change it on any session.
   - The product tree page gains a **Coverage** section. Each user type in the tree shows how
     many Block B sessions were held with it, whatever their merge state. A type with none
     reads "not interviewed yet".
   - Sessions with no user type are counted on a separate line, "no type set".
3. **Contradictions** (guide 7.2).
   - The Scribe gains a fourth proposal, `conflict`, with `targetNodeId`: the card says the
     opposite of an existing node of the same kind.
   - When the PM accepts a conflict, the card becomes a new node next to the target, and
     a `conflicts` row links the two.
   - In the review, Move also offers "Contradicts …" for any node of the product.
   - The tree marks both nodes "in conflict". A **Contradictions** section shows each open
     pair side by side, with each side's evidence (who said it, stakeholder or user).
   - **Mark resolved** closes a pair: both nodes stay, and the mark goes. The PM can reopen it.
   - Rules in code:
     - a conflict target must be in this product and of the card's own kind (a mismatch is
       offered as `new`);
     - a node is never in conflict with itself;
     - conflicts are never resolved automatically.
4. **Scribe** (`proposeMerge`): the proposal enum gains `conflict`. The prompt adds:
   - a user's opportunity that describes a stakeholder's suspected pain is `same` as that
     `suspected` node;
   - a card that says the opposite of a node is `conflict`, not `new`;
   - prefer `new` when unsure.

   The simulated provider proposes `conflict` when a card's text starts with "Not " followed
   by an existing node's text. This exists only for tests.
5. **Storage: migration 9**, one transaction, rolled back whole on failure:

   | Table | Change |
   | --- | --- |
   | `tree_nodes` | New column `was_suspected INTEGER NOT NULL DEFAULT 0`; existing `suspected` nodes get 1 |
   | `conflicts` | New table: `id`, `product_id`, `node_id`, `other_node_id`, `resolved` (0 or 1), `created_at` |
   | `sessions` | New column `user_type_node_id` (nullable) |
   | `merge_items` | Rebuilt so `proposal` and `moved_proposal` also accept `conflict` (SQLite cannot alter a CHECK); rows are copied as they are |

6. **Deleting.**
   - Deleting a session that created a conflict side leaves the pair open. The empty side is
     flagged "no evidence left", as in CHG-008a.
   - Deleting a product deletes its conflicts.
   - Deleting a user-type node is not possible today, since nodes are never deleted.
7. **API:**
   - `POST /api/products/:id/sessions` accepts an optional `userTypeNodeId`.
   - `PATCH /api/sessions/:id` with `{ userTypeNodeId }` sets or clears it. The node must be a
     `user_type` node of the same product, or the call gets 400.
   - `POST /api/conflicts/:id/resolve` and `/reopen`.
   - `GET /api/products/:id/tree` adds `coverage`, `conflicts`, and each node's
     `suspectedState`.
8. **Eval:** three new merge scenarios, run on sonnet:
   - a user's "I drive round and round looking for a space" against a stakeholder's
     suspected pain "They circle to find a free space" → `same`;
   - "Visitors first, revenue can wait" against an existing goal "Revenue from the car park
     first" → `conflict`;
   - a user's pain that no suspicion covers → `new`.
9. **Docs:** architecture overview, PRD (CAP-07), `AGENTS.md` (the rule exception for
   suspected pains).

Does not include:

- prioritization (CHG-009);
- choosing or merging user types automatically;
- resolving a contradiction by picking a winner (both views stay; the PM decides
  elsewhere).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A suspected pain with matching user evidence | The tree is shown | It reads "heard from 1 user" and links to the quote (guide AC-05) |
| AC-02 | A user opportunity proposed as `same` as a suspected pain | The PM accepts and finishes | The node becomes an opportunity, keeps the stakeholder's evidence, counts the user, and still shows its suspected state |
| AC-03 | A suspected pain no user mentioned | The tree is shown | It reads "not heard yet" |
| AC-04 | A suspected pain with an open contradiction from a user | The tree is shown | It reads "contradicted" |
| AC-05 | Product sessions with user types set | The PM opens the tree | Coverage lists each user type with its session count; a type with none reads "not interviewed yet"; sessions with no type are counted apart |
| AC-06 | A user type set on a session | The PM changes it from the product page | Coverage follows; a node of another product, or not a user type, is refused with 400 |
| AC-07 | A card proposed as `conflict` with an existing node | The PM accepts and finishes | A new node sits next to the target, both are marked "in conflict", and Contradictions shows the pair with each side's evidence |
| AC-08 | An open contradiction | The PM marks it resolved | Both nodes stay, and the mark and the pair leave the Contradictions section; Reopen brings them back |
| AC-09 | A `conflict` pointing at a node of another kind or another product (failure case) | It is validated | The card is offered as `new` |
| AC-10 | A CHG-008a database with merge items and suspected nodes | Migration 9 runs | Merge items are kept; suspected nodes get `was_suspected`; sessions have no user type |
| AC-11 | Migration 9 fails partway (failure case) | The app starts | The database is unchanged |
| AC-12 | The three merge scenarios | `npm run eval:guide` | They pass the code checks; the owner reads the printed proposals |

## Notes

- **Why the suspected pain changes kind.** The guide says a confirmed suspicion "becomes"
  an opportunity. Keeping one node with both kinds of evidence, plus `was_suspected`, lets
  the counter and the state live side by side. Opportunity counters still count only users.
- **"Contradicted" needs a user.** A stakeholder disagreeing with another stakeholder is a
  contradiction, but it is not evidence against a suspected pain. Only a user side makes it
  "contradicted".
- **Coverage counts held sessions, not merged ones.** That is the guide's wording ("how many
  sessions were held"), and it lets the PM see gaps before merging.
- **A user type is chosen from the tree.** That keeps coverage tied to the user types the
  stakeholders named. A product with no user-type node yet shows only "not set".
- **Owner's check after merge:** the guide pairs CHG-008 with "merge at least three sessions
  of one product". With 008b, do it with at least one stakeholder session and two user
  sessions.
- **Tests:**
  - Unit: the Scribe's `conflict` and suspected-pain checks, and the state rules.
  - Merge engine: the kind change, conflicts, resolving, and coverage.
  - Storage: migration 9 with existing merge items, and rollback.
  - UI: the states, coverage, Contradictions with Mark resolved, and the user-type field.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.

### Implementation notes (2026-11-10)

- **Simple view.** Suspected pains, confirmed or not, appear only in "What stakeholders
  suspected". A confirmed one shows there with its state and its opportunity counter, and
  the opportunities group no longer repeats it. The Full view keeps every node in its kind
  group.
- In the Simple view, "heard from N users" carries the users' quotes as a tooltip. The Full view
  lists them with links to the sessions.
- **A conflict node sits next to its target**, under the same parent.
- **Coverage counts a session as a user session** when it started in Block B or has any
  Block B card.
- The session's user type is checked against the product's tree before the session is created.
- Verified: `npm run typecheck`, `npm test` and `npm run build` pass.
- **Eval, 2026-11-10, sonnet** (`npm run eval:guide -- sonnet CHG-008`, two runs): all 7 merge
  scenarios pass both times, so the 4 of CHG-008a still pass as well.
  - "I drive round and round looking for a space" → `same` as the suspected "They circle to
    find a free space".
  - "Visitors first, revenue from parking can wait" → `conflict` with "Revenue from the car
    park first".
  - A steep-ramp pain → `new`.
