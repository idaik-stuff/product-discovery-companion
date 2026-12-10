# Spec: CHG-014 | Intent document

Status: `implemented` | Owner OK: `given 2026-11-10`.

Source: the owner's design document ("Discovery Companion — Design Document"), sections "The
intent document", "Assumption testing" (closing the loop: "A solution survives its leap-of-faith
tests → Ready to build → intent document"), "AI agents" (the Guide produces the intent
document) and "Architecture" (a stronger model for it). It builds on
[CHG-013b](../CHG-013b-assumption-testing/spec.md): it starts from the solution chosen to go
forward. This change takes **migration 15**.

## Problem and goal

At the end of discovery the trio knows which solution goes forward and why, but the reasons are
spread over the tree, the decision log, the assumption map and the test cards. A developer, or an
SDD spec, needs them in one short document that says **what and why, not how**, with every
claim traceable to evidence.

Goal: **Ready to build** turns the solution going forward into an intent document. Code gathers
the facts. The Guide writes the prose from those facts only, citing them. The PM edits every
section before exporting it as Markdown, the input for an SDD spec.

## Scope

Includes:

1. **Entry.** On the testing page, once a solution goes forward (not "None of them"),
   **Ready to build →** opens `#/products/:id/intent`. The product tree's "Going forward" tag links
   there too. With no solution going forward, the page says so and links to the testing page.
2. **Facts, gathered in code.** One numbered list per document, built from stored data only:

   | Section (design doc) | Facts gathered from |
   | --- | --- |
   | Problem | The target opportunity, its user quotes (exact, with who said them), how many user sessions back it |
   | For whom | The user types and the journey moment above the target |
   | Why it matters | Block A: mission, business goal, rationale, product outcome (marked "my assumption" when not confirmed by people) |
   | Validated direction | The solution going forward, its "how it solves" and its story map |
   | Evidence | Its test-first assumptions' tests: criterion, result N of M, criterion met, verdict, what was learned; and the interview quotes above |
   | Success metrics | The product outcome, and the criteria of its Supported tests |
   | Guardrails and constraints | The guardrails from ideation (goal nodes that read as a limit) |
   | Open risks | Its assumptions not Supported: refuted, inconclusive, untested, or not test first; each with its quadrant |
   | Decision trail | The target decision and the solution decision with their reasons and dates; the other chosen solutions with their Compare line |

3. **The draft** (the Guide; `draftIntent`, generated once per document).
   - For each of the nine sections, one short paragraph or list, with the numbers of the facts it
     uses. The Guide adds nothing that is not in the facts.
   - **Checks in code:** every section appears once and is not empty; every cited fact number
     exists; every quoted phrase is an exact quote from the facts; no number that is not in the
     facts (the existing number guard). An invalid output is retried once; then the page offers
     Retry and **Start from the facts**, which fills each section with its facts as a plain list.
   - The document opens with a title (the solution) and one line: "What and why, not how".
4. **Editing.** Every section is editable text. A section the PM has not edited is marked
   "suggested". Under each section, **Facts used** lists the cited facts as stored (quotes never
   come from the model), so the PM can check them.
5. **When the evidence changes.** A snapshot of the facts is stored with the draft. When the facts
   change later (a new verdict, a new test, an edited assumption, a new decision), the page shows
   "The evidence changed since this draft" with what changed, and **Draft again** for the
   sections the PM has not edited. Edited sections are never overwritten.
6. **A new decision, a new document.** A document belongs to one solution decision. Choosing again
   on the testing page starts a new document; earlier ones stay, read-only, under **Earlier
   documents**.
7. **Export.** **Copy as Markdown** and **Download .md**: the title, the "what and why" line, the
   nine sections as the PM left them, and a Sources list (the facts cited, with quotes). Nothing is
   sent anywhere.
8. **AI contract and isolation, in code:**

   | Method | Receives | Returns | Never receives |
   | --- | --- | --- | --- |
   | `draftIntent` | The numbered facts of this document only | Nine sections, each with text and the fact numbers it uses | Other products, sessions' full cards, other solutions' tests or assumptions, the PM's edits, Explorer or Devil's Advocate output |

   The method has its prompt, a simulated version, and a test that inspects its input.
9. **Storage: migration 15**, one transaction:

   | Table | Columns |
   | --- | --- |
   | `intent_documents` | `id`, `product_id`, `decision_id` (the solution decision), `facts` (JSON snapshot), `created_at`, `updated_at` |
   | `intent_sections` | `document_id`, `key`, `position`, `text`, `facts` (JSON list of numbers), `suggested` (0/1), `edited_at` |

   Deleting the product deletes its documents.
10. **Code:** `intent-engine.ts` (facts, draft, edits, staleness, export), `intent-store.ts`,
    `draftIntent` in a new `providers/intent.ts` with its check, page `Intent.tsx`.
11. **Eval:** for the car park case (live map going forward, one Supported test, one refuted
    assumption), the draft passes the code checks, names the refuted assumption under Open risks,
    and says nothing about how to build it (no technology, screens or architecture). Run on
    sonnet; the owner reads the printed draft.
12. **Docs:** architecture overview, PRD (a new capability, CAP-13), `AGENTS.md` (`draftIntent`
    isolation; facts gathered in code; the PM's edits are never overwritten).

Does not include:

- writing the SDD spec itself, or sending the document anywhere (Markdown export only);
- the loops back ("all fail → ideation", "results question the opportunity → prioritization",
  "tests reveal new pains → the tree"): the testing page already links back to ideation; the rest
  is a later change;
- a separate model choice for the intent document (see Open questions);
- versions of one document beyond "earlier documents" per decision.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A solution going forward | The PM clicks Ready to build | The intent page opens with nine sections drafted, each marked suggested, with its facts used listed below it |
| AC-02 | No solution going forward, or "None of them" (failure case) | The intent page opens | It says a solution must go forward first and links to the testing page; no model call is made |
| AC-03 | `draftIntent` is called | Its input is built | It holds this document's numbered facts only: no other product, no other solution's tests or assumptions, no session cards beyond the facts |
| AC-04 | A refuted assumption of the chosen solution | The facts are gathered | It is listed under Open risks with its verdict; Supported tests' criteria are under Success metrics |
| AC-05 | A draft that quotes words not in the facts, or a number not in the facts, twice (failure case) | It is checked | It is retried once, then the page offers Retry and Start from the facts |
| AC-06 | A draft that cites a fact number that does not exist, or skips a section | It is checked | It is rejected as invalid |
| AC-07 | A suggested section | The PM edits it | It is saved, no longer marked suggested, and its edit date shown |
| AC-08 | A draft already made | The page is opened again | No new model call is made |
| AC-09 | A verdict changes after the draft | The page is opened | "The evidence changed since this draft" names the change; Draft again rewrites only the sections not edited |
| AC-10 | The PM chooses another solution on the testing page | Ready to build is clicked | A new document is made; the earlier one is under Earlier documents, read-only |
| AC-11 | An edited document | The PM clicks Download .md | The file holds the title, the "what and why" line, the nine sections as edited, and Sources with the cited quotes |
| AC-12 | Migration 15 fails partway (failure case) | The app starts | The database is unchanged |
| AC-13 | The intent scenario | `npm run eval:guide` | It passes the code checks; the owner reads the printed draft |

## Notes

- **Why facts first.** "Process rules live in code; AI is used only for language work" and "no
  invented evidence or quotes". Code decides what goes in each section; the Guide only words it.
  Citing fact numbers lets code check the draft and lets the PM check every sentence.
- **Why the PM's edits are never overwritten.** A guide, never automation: once the PM has written
  a section, it is theirs. Draft again only touches suggested sections.
- **Open questions for the owner:**
  1. **Model.** The design doc asks for a stronger model for the intent document. Today one model
     is set for every call. Options: (a) use the model in Settings (simplest, this spec); (b) add an
     "Intent document model" setting, default `opus` for Claude Code. Recommendation: (a) now, (b)
     as a small follow-up if the draft is weak on sonnet.
  2. **Refuted assumptions.** CHG-013b lets a solution with a refuted assumption go forward with a
     warning. This spec carries the refuted assumption into Open risks and lets the document be
     made. Alternative: block Ready to build until nothing is refuted. Recommendation: allow it
     (a guide, never automation), with the risk in the document.
- **Owner's check after merge:** make the intent document for the car park product, edit two
  sections, download it and read it as a developer would.
- **Tests:**
  - Unit: the `draftIntent` check (sections, fact numbers, quotes, numbers); facts per section.
  - Engine: facts from a full product, isolation, draft once, Start from the facts, edits, the
    change notice and Draft again, a new document per decision, export.
  - Storage: migration 15 and rollback; deleting the product.
  - UI: entry and its failure case, sections with Facts used, editing, the change notice, export.

  Each test is named with its AC id.
- **Checks before the PR:** `npm run typecheck`, `npm test`, `npm run build` and
  `npm run eval:guide` (sonnet), tested with `DC_PORT=4318` and a scratch `DC_DATA_DIR`.
- **Licence.** All wording in the prompts, labels and scenarios is our own.

### Implementation notes (2026-11-10)

- **Open questions resolved by the owner's OK (2026-11-10):** the model in Settings is used (no
  separate intent model yet); a solution with a refuted assumption can still get its document,
  with the risk under Open risks.
- **Sections store copies of the facts they cite** (not only their numbers), so an edited section
  keeps its sources after Draft again renumbers the facts.
- **Facts are numbered in section order**, so the list reads like the document. Up to six user
  quotes from the target are included.
- **Ready to build** is a link to the intent page; the page drafts once, on its first opening for
  the current decision. Opening it again makes no model call.
- **"Evidence changed"** compares the facts' wording now with the stored snapshot: "New: …" and
  "No longer true: …".
- **Earlier documents** open at `#/products/:id/intent/:documentId`, read-only.
- **Model timeout** for the draft is 180 s (longer than other Guide calls).
- **Eval (sonnet):** passes. The draft kept to the facts: quotes exact, numbers repeated as given,
  the PM's unconfirmed outcome still marked as an assumption, the refuted night-reading
  assumption under Open risks, and nothing about how to build it.
- **Tests:** `tests/intent.test.ts` (check, facts, engine, export, migration 15) and
  `tests/web/intent-ui.test.tsx`.
