# Spec: CHG-046 | C5 intent.md: the MVP's intent as one Markdown document

Status: `implemented` | Owner OK: `2026-11-14`.

Source: the owner's decisions of 2026-11-13 and 2026-11-14 (after CHG-043). Mockup:
[mockups/c5-intent-md.html](mockups/c5-intent-md.html).

## Problem and goal

Block C ends in an `intent.md`: the input for building the MVP. Today the ending is split in two:

- C5 shows the MVP draft (CHG-030: core features, v1 exclusions, risks, closing line).
- A separate Intent page (CHG-014) holds nine sections and is only reachable after a second
  "solution goes forward" decision on the Tests page. C4's "Go forward → MVP" does not record that
  decision, so the PM is asked to choose twice.

Goal: C5 *is* the `intent.md` draft. It is built from everything gathered so far, opened in a
Markdown editor and downloaded. The PM validates and edits the whole document and is responsible
for it, even when the experiments have not been run yet. The app warns and never blocks.

## Scope

Includes:

- **One decision.** C4's "Go forward with this solution → MVP" is the only decision. It records
  both the MVP (CHG-030) and the solution going forward (CHG-013b), with the same reason.
- **C5 = the intent.md editor** (`#/products/:id/mvp`, title "C5 intent.md"):
  - Opened the first time, the app drafts the whole document in Markdown (sections below).
  - Then the screen is a Markdown editor with two tabs, **Edit** (the `.md` text, saved as the PM
    types) and **Preview** (the rendered document).
  - **Download intent.md** and **Copy**.
  - **Draft again** is the PM's action only. It asks for confirmation because it replaces the
    text; the earlier version is kept in a version list (read-only, can be opened and copied).
    Nothing changes on its own.
- **Clean document (owner, 2026-11-13).** No "suggested", person icon, "not reviewed" or "written
  by the model / the PM" anywhere, on screen or in the file. Only the content.
- **The one on-screen warning** (never in the file, never blocking), above the editor, when the
  solution has experiments not run or not met. For example: "⚠ 2 of 3 experiments not run yet ·
  1 not met. You are responsible for what this document says."
- **The document's sections:**

  | # | Section | What it holds | Where it comes from |
  | --- | --- | --- | --- |
  | 0 | Context | Mission, business goal, product goal (as answered); "How we got here": one paragraph on the initial steps: what the request is, why now and on what evidence (rationale), the ecosystem player chosen and the target segment | Block A's answers in the tree; the paragraph drafted by the model from those facts only |
  | 1 | Value proposition and goal | Problem: the target opportunity and its users' exact words; main hypothesis: the solution's critical assumptions with their state (met, not met, not run); early adopters: the target segment and the users heard from | The tree, C2's target, C4 |
  | 2 | Core features (the "yes") | Only the must-haves: the main flow from the solution's story map, and the MVP's core features | C3's story map; drafted like CHG-030's core features |
  | 3 | Explicit exclusions (the "no") | v1 exclusions; the other two options, "kept, not now" | Drafted like CHG-030's exclusions; C3/C4 options |
  | 4 | Success metrics | Validation criteria: each experiment's "at least N of M" and its result; the product goal's outcome; a decision threshold (pivot / iterate / scale) left for the trio to write | C4; the threshold is blank with a hint |
  | 5 | Risks and assumptions | Assumptions of this solution not tested; risks with mitigations; guardrails | C4's table and map; drafted like CHG-030's risks; Block A's guardrails |
  | 6 | Timebox and resources | Deadline, team, tools, budget | The PM only: blank with a hint (the app does not know them) |
  | — | Decision trail | Why this target, why this solution, the other options compared, with dates | Built in code |

- **C5's Next.** The Block C bar and C4's button lead here. The old Intent page links to C5 for
  current decisions.

Does not include:

- Editing per section, or code checks on what the PM types: the text is the PM's.
- Exporting to other formats (PDF, Docs).
- Changing C1–C4.
- Removing old documents: MVPs and Intent documents made before stay read-only.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A solution went forward in C4 | The PM opens C5 | The intent.md draft is shown in the editor, with sections 0 to 6 and the decision trail, built from stored data |
| AC-02 | The draft | It is shown or downloaded | It contains no mark of who wrote what ("suggested", person icon, "model", "not reviewed") |
| AC-03 | Section 0 | It is drafted | Mission, business goal and product goal are the tree's words; the "How we got here" paragraph states no number, quote or name that is not in Block A's facts (checked in code) |
| AC-04 | Experiments not run or not met | C5 opens | The ⚠ line says how many; the editor and Download work; the file has no ⚠ line |
| AC-05 | The PM edits the text | They leave the page and come back | Their text is there unchanged |
| AC-06 | The PM clicks Draft again | They confirm | A new draft replaces the text; the earlier version is in the version list |
| AC-07 | Draft again | They cancel (failure case) | Nothing changes |
| AC-08 | The PM clicks Download intent.md | — | A file `intent.md` (product name in the file name) with exactly the editor's text |
| AC-09 | No solution has gone forward (failure case) | The PM opens C5 | "Choose the solution that goes forward in C4 first", with a link; no draft |
| AC-10 | C4's Go forward | It is clicked | One decision: the MVP and the solution going forward are both that solution, with the same reason; the Tests page shows it as the current decision |
| AC-11 | The model fails | The first draft is made | The document is still built from the stored facts, without the model's paragraphs, with "Retry" for them; nothing is invented |

## Notes

- **OST check.** The MVP is the trio's first bet, never a verdict (CHG-030): the other options stay
  in the document as "kept, not now" and stay testable. The intent says what and why, not how
  (CHG-014). No departure from Torres.
- **Responsibility (owner, 2026-11-13).** The PM validates and edits the whole document; the app
  warns about untested or unmet experiments and never refuses. The code checks (nothing invented,
  number guard, exact quotes) apply to what the app drafts, not to what the PM writes.
- **Isolation:**
  - The drafting call receives only that document's numbered facts and the MVP items, as
    `draftIntent` does today.
  - **Experiments' results (owner's decision, 2026-11-14; an exception to CHG-013b's "results
    never go to a model").** So the draft reflects what was learned, the drafting call receives,
    for the solution going forward only, each experiment's:
    - assumption, plan and criterion (and the original criterion if it changed);
    - whether it has run;
    - the trio's "What happened" and Met?.
  - **What stays out:** the other options' experiments, the participants field, quotes said
    during a test (CHG-015b; they reach the draft only once merged into the tree, like any tree
    quote), the history (earlier verdicts, dates, learning decisions) and other products' data.
  - The model never states a verdict ("it worked"). Results are used only to shape the features,
    exclusions and risks, under the number guard. Section 4 copies "What happened" in code, word
    for word.
  - Everywhere else (C4, Tests, suggestTests, the Guide), results still never go to a model.
  - It never receives the stakeholder's note, unchosen proposals, or another product's data.
- **Technical approach:**
  - The Markdown is assembled in code from the gathered facts (CHG-014's `gather`, extended with
    Block A's player and segment, C4's experiments and the MVP items).
  - The model writes only the prose paragraphs (section 0's "How we got here", the problem and the
    hypothesis lines), checked as `checkIntent` does: fact numbers, quotes and numbers.
  - The core features, exclusions and risks come from `draftMvp` (CHG-030), unchanged.
  - Storage: the document's text and its versions (a new table keyed by the solution decision).
    CHG-014's sections stay for old documents.
- **Preview.** A small, well-known Markdown renderer (`marked`, an exact pinned version) with raw
  HTML disabled. It is a new dependency, rendered locally; nothing is sent anywhere.
- **AGENTS.md** to update: C5 is the intent.md; one decision in C4; clean document; the ⚠ line; the exception for experiments' results in the intent draft.

## As built

- `IntentMdEngine` (`app/src/server/engine/intent-md.ts`): `gather` collects the facts, `buildIntentMd`
  writes the Markdown, and `draftIntentMd` writes "How we got here" and the main hypothesis. If the
  model fails, those two places show the facts as a list or "_to write_", and the page shows the
  error with Retry.
- The ⚠ line counts the experiments not run, and those run with Met? = No. It also shows when the
  solution has no experiments at all.
- "Draft again" also drafts the MVP items again (CHG-030), so they reflect the latest results.
- Routes: `GET /api/products/:id/intent-md`, `POST …/prepare`, `POST …/draft-again`,
  `PUT …/intent-md/:docId`. Migration 36: `intent_md`.
- The Tests page's "Ready to build →" and the old Intent page lead to C5. Documents made before
  CHG-046 stay as they were.
- Preview: `marked` 14.1.4 (exact), with raw HTML escaped.
- Eval: an "intent-md" scenario in `guide-scenarios.json`, to run with the final batch.
- Header (owner, 2026-11-14, a small adjustment after the merge): the file starts with a YAML front
  matter: `id` (`INTENT-001`, numbered per product in the order the decisions were drafted; Draft
  again keeps it), `title` (the solution), `status: draft # draft | approved` (the PM changes it)
  and `owner: ""` (the app does not know who; the PM writes it). Preview shows it as a small table.
