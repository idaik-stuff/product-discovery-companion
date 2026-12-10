# Spec: CHG-052 | C3 Solutions: plain names, less text

Status: `implemented` | Owner OK: `2026-11-17`.

## Problem and goal

Testing (2026-11-17): on C3 the owner did not know what "options" were, nor what "Information" on
each card meant, and found too much text on the page. C3 is where the trio comes up with solutions
for the target and chooses three different ones to compare (Torres: several solutions for one
opportunity).

Outcome: the step is called **C3 Solutions**, its columns have plain names, and the page shows the
target, the wall and the three chosen solutions with much less text. Nothing in how C3 works changes.

## Scope

Includes:

1. **Name.** "C3 Options" becomes "C3 Solutions" in the product bar, the page title and every place
   the app names C3's chosen ideas: "The three options" → "The three solutions", the table's
   "Option" column → "Solution", "N of 3 options" → "N of 3 solutions", "No options yet: tick them
   in C3 first" → "No solutions yet: …", and C4's texts and legend ("for that option" → "for that
   solution", "Go to C3 Options" → "Go to C3 Solutions").
2. **Columns with plain names.** The wall's columns and each card's dropdown read **Knowing what
   they have** (was Information), **In the moment** (was Decision) and **Before it happens** (was
   Before). The dropdown stays on every card, as on the other boards (owner, 2026-11-17).
3. **Less text on the page:**
   - Removed: the 💡 tip, the line under "The lever wall" (the title becomes "Ideas"), the
     "· what every option must move" note, and "Guardrails: none found among the goals" when there
     are none.
   - The target box keeps the target, its counter and its quotes.
   - Each card keeps: its checkbox and text, the dropdown, "Model's pick" with "Why?", critic
     warnings, and Delete. "Explorer" under the text goes (the card's colour already says who wrote
     it, as the legend explains); "Answers: …" folds behind a small "quote" link.
   - The model's pick moves up, above the wall, as one line: "Chosen: N of 3 · the model's pick
     comes ticked · Why?", with the reason and "Could be wrong if" on request (as step 10).
4. Unchanged: the How-might-we line, Ask the Explorer and Pick again, adding ideas, at most three
   chosen, the solutions table with how it solves, differs and story map, the independence line,
   Next: Assumptions, and the legend (its texts follow the new names).

Does not include:

- Any change to what the models receive or do (no prompt change), or to stored data.
- Internal names in the code and API (`options`, `lever`, `ideation`) stay as they are.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Any product screen | — | The product bar says "C3 Solutions"; C3's title is "C3 Solutions" |
| AC-02 | The wall | — | Its columns are "Knowing what they have", "In the moment", "Before it happens"; each card's dropdown offers the same three |
| AC-03 | A card | The PM changes its dropdown | The idea moves to that column (as today) |
| AC-04 | A model idea that answers a quote | — | The card shows no "Explorer" label; "quote" shows the quote on click |
| AC-05 | The model has picked | — | Above the wall: "Chosen: N of 3", the pick ticked, and "Why?" opening its reason |
| AC-06 | No guardrails (failure case: empty data) | — | No "Guardrails: none found" line |
| AC-07 | C4 with no ticked solutions | — | It says "Tick the solutions in C3 first" and links to "C3 Solutions" |

## Notes

- Web only: `Ideate.tsx`, `block-c.tsx` (product bar and comparison texts), `C4.tsx` texts, styles;
  the UI tests follow the new names. No `eval:guide` (no prompt change).
- Mockup: [mockups/c3-solutions.html](mockups/c3-solutions.html).
- Owner, 2026-11-17 (after the first build): the three chosen solutions are only a short list on
  C3, each a link to its own page ("Open →"), with its guardrail warning and a "drafting…" note;
  how it solves, how it differs and the story map are on the solution page, which gains a
  "How it differs" line (the critic's, else the Explorer's) and a "← C3 Solutions" link.
- As built (2026-11-17): the wall's accessible name is "Ideas" too. A card keeps its author for the
  trio's ideas and "Said in an interview" for the interviews' ones; only the model's "Explorer"
  label goes. Checked: typecheck, `npm test`, build; `tests/web/ideate-ui.test.tsx` (title, no tip,
  plain columns, no "Explorer", "quote", the pick line with "Why?"), the product bar and merge
  confirm tests; in the app (simulated provider), C3 shows the new names, the pick line and its
  reason, and a card's quote.
