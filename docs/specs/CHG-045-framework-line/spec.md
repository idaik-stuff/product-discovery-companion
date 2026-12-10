# Spec: CHG-045 | The framework line: what the method recommends, on every step

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner, 2026-11-13, while specifying CHG-038. Mockup:
[mockups/framework-line.html](mockups/framework-line.html).

## Problem and goal

The PM is responsible for what is written in the tree, even when it goes against Torres (owner,
2026-11-13). The app no longer refuses those choices (CHG-038 lets a user's answer be translated),
but the PM should always see what the method recommends at that moment, and where the app goes
further than the method on purpose. Today a step shows only its tip (💡: how to use the app here).

Goal: on every step and Block C screen, under the title, one line with a fixed icon for the
framework and what the framework recommends there, plus, when the app departs from it on purpose,
one sentence that says so.

## Scope

Includes:

1. **A fixed icon for the framework:** a small tree drawn in inline SVG (the Opportunity Solution
   Tree), the same everywhere, in the theme's colours. Not an emoji (it renders differently on
   each system). Its tooltip and accessible name: "What the framework recommends (Teresa Torres,
   Continuous Discovery Habits)".
2. **The framework line:** under the step title, next to the tip line, the icon and one short
   sentence. Two lines, two jobs: 💡 = how to use the app in this step; 🌳 = what the method says.
3. **Departures said openly:** when a step departs from the method on purpose, the line adds one
   sentence starting "This app:" (for example the proposals in Block B, the product-sense
   segmentation, the translation of a user's words).
4. **Where:** session steps 0 to 11 (Block A and Block B as shown today; retired steps get none),
   and the Block C screens: the wall, Prioritize, Solution ideation, Solution, Assumptions,
   Assumption map, Assumption tests, Intent document.
5. **Fixed texts, written by us, in our own words.** No model call and no quotes from the books.
   They live with the step definitions (`STEPS` in `shared/steps.ts`) and, for Block C, in one
   table next to them, so one change edits them everywhere. The owner reviews every text below
   before building.
6. **Docs:** PRD (a new line under the session and Block C capabilities) and the architecture
   overview.

Does not include:

- Any refusal or check in code: the line informs, it never blocks.
- Changing the tips (💡), which stay as they are.

## The texts (to review)

| Where | What the framework recommends | This app (departure) |
| --- | --- | --- |
| 0 · Clarify the request | Start from the outcome they want, not from the solution they asked for. | This app starts from their request and clarifies it first. |
| 1 · Mission and vision | Tie the work to why the company exists, so the outcome serves it (long term: 3+ years). | — |
| 2 · Business goal | One business outcome at a time: a result the business can measure (medium term: 1 year). | — |
| 3 · Rationale | Why it matters, why now and why you are beliefs until tested. | — |
| 4 · Evidence today | Separate what you know from what you believe; beliefs are assumptions to test. | — |
| 5 · Product goal | A product outcome is a change in what people do that the team can influence (short term: 1 quarter). | — |
| 6 · Ecosystem | Know who is involved before choosing whom to serve. | This app adds a market segmentation. |
| 7 · Segments and target | Choose one group to learn from first, and talk to them every week. | This app adds a market segmentation. |
| 8 · Persona | Ask about one specific past story, in the user's own words. | This app proposes stories if they have none; ask openly first. |
| 9 · Journey | Map the moments of their story as they lived them. | This app proposes stages to react to; ask openly first. |
| 10 · Pain points | Opportunities are the needs, pains and desires they told you, never solutions. | This app proposes pains to react to; ask openly first. |
| 11 · Prioritize | Compare opportunities that share a parent; choose, don't score. | — |
| Block B, any answer translated (CHG-038) | Keep the user's own words. | A translation is yours: keep what they meant. (shown on steps 8 to 11) |
| The wall | Synthesize each interview while it is fresh. | — |
| Prioritize opportunities | Pick one target opportunity, comparing siblings only. | — |
| Solution ideation | Generate many ideas for one target, then compare three. | — |
| Solution | Map the story of how the solution works, step by step. | — |
| Assumptions | Every solution rests on assumptions: desirability, usability, feasibility, viability and ethics. | — |
| Assumption map | Test first what matters most and has the least evidence. | — |
| Assumption tests | Small, fast tests; set what success looks like before you run them. | — |
| Intent document | Share what you learned and decided, with the evidence behind it. | — |

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Any session step 0 to 11 | It is shown | Under the title: the tip line and the framework line, with the tree icon and its text from the table |
| AC-02 | A step with a departure (for example step 8) | It is shown | The framework line also says the "This app:" sentence |
| AC-03 | The tree icon | The PM hovers it or a screen reader reads it | "What the framework recommends (Teresa Torres, Continuous Discovery Habits)" |
| AC-04 | Each Block C screen in the list | It is shown | Its framework line under its title |
| AC-05 | A retired step's cards in an old session | They are shown | No framework line (the step is not run any more) |
| AC-06 | A step without a text (failure case: a new step added later with none) | It is shown | No empty line and no icon on its own; a test lists every step and screen that must have one |

## Notes

- **Time horizons (owner, 2026-11-13):** the three goal steps name their horizon in brackets:
  mission long term (3+ years), business goal medium term (1 year), product goal short term
  (1 quarter).
- **Tone:** each sentence is short, plain and in the imperative or a plain statement; no
  "you must". The line informs; the PM decides (owner's principle, 2026-11-13).
- **Copyright:** the texts paraphrase the method's ideas in our own words; no sentence is taken
  from the books.
- **CHG-038's reminder** about the user's own words lives here (the Block B row), not in CHG-038.
- **OST check:** closer to Torres: the method is visible on every step, and every departure is
  named where it happens.
- **Order:** after CHG-038. Before CHG-039 to CHG-043, which will each add or change a text in
  the table.
- **Open for the owner:** the texts in the table; the icon (a tree, proposed).
