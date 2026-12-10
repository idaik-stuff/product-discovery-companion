# Spec: CHG-037 | Step 7 (Segments and target) as a matrix

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
on branch `review-2026-11-12-specs`). Mockup: [mockups/step7-matrix.html](mockups/step7-matrix.html).

## Problem and goal

Step 7 shows the segments as a list with a "Cut by: A × B" line and each segment naming its place
on each dimension (CHG-033). In the owner's test it was hard to read: the two dimensions and how
the segments relate to them only came through by reading every line.

Goal: the PM and the stakeholder see the cut at a glance: one dimension as rows, the other as
columns, both axes labelled, each cell a segment to pick.

## Scope

Includes:

1. **One sentence above the matrix** that explains the cut, built in code from the chosen player
   (the step 6 card) and the two dimension names: "Households, cut by how they decide what to cook
   and who manages the food." It replaces the "Cut by: … × …" line.
2. **The matrix:** the first dimension as rows, the second as columns (as the model returns them
   in `meta.cell`), each axis labelled with its dimension's name and an arrow ("Who manages the
   food →" over the columns, "How they decide what to cook →" along the rows), and each row and
   column header the segment's name on that dimension. At most 2×3 (unchanged): with three
   segments on one dimension there are three rows or three columns.
3. **Each cell is a segment card:** its check, its name (the option's text), its one-line read
   (the option's reason), "Why?" with the five criteria lines (and, on the pick, "Could be wrong
   if", CHG-035), and the "Model's pick" or "Runner-up" chip. No pick box under the matrix
   (CHG-035).
4. **Unchanged rules** (CHG-029, CHG-033): one segment is picked and becomes the round's user
   type; the others show "later round"; segments explored in other rounds show "explored" and
   can't be picked; the PM's own segment (written below) is the pick too; the open question stays
   apart, under the matrix.
5. **The tip** keeps saying "two dimensions" without naming them (unchanged).
6. **Narrow screens:** the matrix keeps its layout and scrolls sideways inside its own box; the
   page itself never scrolls sideways.
7. **Docs:** PRD (CAP-02) and the architecture overview, where they describe step 7.

Does not include:

- Any change to what the model receives or returns (prompt, `meta.cell`, `gridShape`, the checks).
  No eval is needed.
- Step 6 (Ecosystem), which stays a list.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 7 with a 2×2 grid | It is shown | A sentence names the player and both dimensions; the matrix has the two axis labels, two row headers, two column headers and four cells |
| AC-02 | Step 7 with a 2×3 grid | It is shown | Three columns (or three rows) and six cells |
| AC-03 | A cell | It is shown | Its check, name, one-line read and "Why?"; the pick and runner-up have their chips; no box under the matrix |
| AC-04 | The PM picks a cell and adds the answer | The card is added | That cell shows "answered", the other cells "later round", and the card is the round's user type |
| AC-05 | A segment explored in another round (failure case) | The PM tries to tick it | Its check is disabled with "explored"; the server refuses it, as today |
| AC-06 | A phone-width window | Step 7 is shown | The matrix scrolls sideways inside its box; the page does not |
| AC-07 | Stored options that are not a valid grid (failure case) | Step 7 is shown | The options are listed as before (the existing fallback), never a broken matrix |

## Notes

- **Screen only.** `gridShape` already gives the rows (`primary`), the columns (`secondary`) and
  the cells; the matrix renders that as an HTML table (`<th scope="row|col">` headers, described
  by the sentence above it) so a screen reader reads each cell with its row and column. The
  sentence sits outside the table so it never scrolls away with it.
- **Page width (found while building):** the session's two-column grid let one-line texts widen
  the whole page on a narrow window; its columns now never grow past the window (`min-width: 0`),
  so only the matrix scrolls sideways.
- **The player in the sentence:** the step 6 card's option text, or the PM's own text when they
  wrote one (`chosenPlayerCard`). If none is found, the sentence starts "The player, cut by …".
- **OST check:** unchanged; how the target segment is chosen does not change, only how it is
  shown.
- **Order:** first of the specs still to build from the 2026-11-12 review; it depends on none.
- **Open for the owner:** none known.
