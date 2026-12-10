# Spec: CHG-038 | Translation in the writing review

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's review of 2026-11-12 ([REVIEW-2026-11-12](../REVIEW-2026-11-12/README.md),
on branch `review-2026-11-12-specs`). Mockup: [mockups/translation.html](mockups/translation.html).

## Problem and goal

The PM often types notes in Spanish during a live session (an answer, their own question, a
note). Everything the app shows and keeps is in English, so a Spanish text stays mixed in with the
rest: in the tree, in what the model receives, and in the product tree after the merge. Today the
writing review only fixes spelling (CHG-004, CHG-022) and suggests grammar (CHG-027), always in
the text's own language.

Goal: when the PM types a text that is not in English, the same review also proposes an English
translation, and the PM applies it with one click or keeps their text.

## Scope

Includes:

1. **When:** at the same moment and in the same model call as the spelling and grammar review of
   a typed text (`checkWriting`), on the same texts the grammar suggestion covers (CHG-027): card
   questions and answers, and the team texts of CHG-022 (trigger, notes, ideas, solutions,
   assumptions, tests, decisions, intent sections). Only when the text is not in English; English
   texts get nothing new.
2. **A suggestion, never automatic.** A translation changes every word, so it is only applied on
   the PM's click: `In English: "a prototype and a business case" · Use it · Keep mine`, in the
   same place as the grammar line. Spelling stays a background fix only when the words stay the
   same (unchanged).
3. **One suggestion per text.** When a translation is proposed, it replaces the grammar suggestion
   for that text (the translation is already correct English).
4. **After "Use it":** the text shows the English version, tagged "translated", with "Show
   original" and "Undo" (back to what was typed). "Keep mine" closes the line and keeps the text.
5. **What the model receives:** the text as it is stored: the original until the PM applies the
   translation, the English text after.
6. **Block B answers too (owner, 2026-11-13).** The user's answers in Block B can be translated
   like any other text: what the PM applies is their responsibility. What the framework recommends
   (keep the user's own words) is shown by the framework line of CHG-045, not here. Step 12 quotes are checked against the answers as stored (unchanged code), so after a
   translation they quote the English text.
7. **Check in code:** a translation is dropped (no line shown) when it is empty, the same as the
   text, has a line break the text did not have, or changes the numbers (the digits must be the
   same, as in the grammar check).
8. **Into English only.** The prompt gains a translation field; the rule "never translate" stays
   for the spelling fix itself.
9. **Eval:** the writing scenarios gain a Spanish text that must get a translation and keep its
   numbers, and an English text that must get none. Run once with the other evals at the end (the
   owner's rule of 2026-11-13), not with this PR.
10. **Product rule and docs:** AGENTS.md's Block B rule no longer requires the user's exact words
    in the tree: an answer may be the PM's applied translation; the framework line (CHG-045)
    says what the method recommends. PRD (the writing review capability, CAP-02) and architecture overview updated.

Does not include:

- Translating into any language other than English, or translating texts the model wrote.
- Translating automatically, in the background, or in bulk.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | The PM adds a card answered "un prototipo y un business case" | The review comes back | The card shows `In English: "a prototype and a business case" · Use it · Keep mine` |
| AC-02 | A translation is shown | The PM clicks "Use it" | The card shows the English text, tagged "translated", with "Show original" and "Undo" |
| AC-03 | A translation was used | The PM clicks "Undo" | The text is back as typed |
| AC-04 | A translation is shown | The PM clicks "Keep mine" | The line goes; the text is unchanged |
| AC-05 | An English text ("Homes, mostly families") | The review comes back | No translation is proposed |
| AC-06 | A translation that changes a number (failure case) | It is checked | It is dropped; no line is shown |
| AC-07 | A Spanish answer not yet translated | The next step's suggestions are generated | The model receives the original; after "Use it", it receives the English text |
| AC-08 | A team text (for example an idea) typed in Spanish | It is saved | The same translation line appears where its grammar line would |
| AC-09 | A Block B answer typed in Spanish | The review comes back | The translation line is shown |

## Notes

- **Reuse:** the grammar suggestion (CHG-027) already has the states, storage and buttons this
  needs (open → used, Use it / Keep mine / Undo). A translation is the same suggestion with a kind
  `translation`; the stored "typed" text is the original, so "Show original" and "Undo" come for
  free. The writing schema gains `translation: string | null` per text.
- **Decided with the owner (2026-11-13): the PM is responsible for what is written in the tree.**
  Whether they translate an answer, use a proposal or anything else, it is their call, even
  against Torres. The earlier rule that Block B keeps the user's exact words is lifted. The
  reminder of what the method recommends is CHG-045's framework line, on every step.
- **OST check:** a departure, stated: Torres keeps the interview snapshot in the customer's words.
  Here the PM may apply an English translation of those words; the meaning is theirs to keep.
- **Order:** after CHG-037; independent of it.
