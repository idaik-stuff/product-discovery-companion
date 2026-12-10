# Spec: CHG-022 | Spelling correction on everything the team writes

Status: `implemented` | Owner OK: `given 2026-11-11`.

Source: the owner's MVP test (2026-11-11): "there is no corrector in the open questions; everything
the team writes must be corrected".

## Problem and goal

[CHG-004](../CHG-004-spelling/spec.md) fixes spelling only on session cards (an answer, an own
question or statement, an edited card), and only after the text is added. Everywhere else the
team types, nothing is corrected:

- While typing, no field marks mistakes, so an own question is read out to the stakeholder with
  its typos ("You'll say" shows it as typed).
- The trigger, and every text written after the session (ideas, how a solution works, story map
  steps, assumptions, pre-mortem reasons, prioritization reasons, test plans, success criteria,
  learnings, test quotes and opportunities, intent document sections) is stored as typed.

Goal: every text the team writes is checked twice: mistakes are underlined while typing, and the
text is corrected when it is saved, with the same rules as CHG-004 (spelling only, the original
kept, undo).

## Scope

Includes:

1. **While typing:** every free-text field turns on the browser's spell check
   (`spellCheck`, with the page language), so mistakes are underlined and the browser offers
   fixes. This includes the own question and the answer box in a live session.
2. **When saved:** the CHG-004 correction (same provider call, same rules: spelling and obvious
   typing mistakes only, English and Spanish, code safety check, stored as typed when the check
   fails or is unavailable, never blocking) runs on these texts:

   | Where | Texts |
   | --- | --- |
   | New session | Trigger |
   | Session (as today) | Answer, own question or statement, edited card |
   | Ideation | Team idea, how it solves, story map steps |
   | Assumptions | Written assumption, pre-mortem reason |
   | Prioritization | Decision reason |
   | Tests | Plan, success criterion, learning, "why it questions the opportunity", decision reason, test quotes and opportunity statements |
   | Intent document | A section the PM edits |

3. **Visible and reversible:** a corrected text shows the "spelling fixed" tag where it is
   shown, with "Show original" and "Undo", as cards do today.
4. **Exact quotes stay exact:** a test quote is corrected like a session answer (spelling only);
   any later check that a quote is part of the person's words compares against the stored,
   corrected text, as for session answers today.

Does not include:

- Names and short labels: product name, the person's name, the idea's author, participants,
  test person ("Driver 3"). They are only underlined while typing, never changed.
- Numbers, dates, and the API key (no spell check at all on the key).
- Text written by the AI (suggestions, drafts, thesis, story, summary): already correct.
- Grammar or style rewriting.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Any free-text field (session, ideation, assumptions, tests, intent, new session) | The PM types "recieve" | The word is underlined by the browser's spell check |
| AC-02 | The API key field, or a name field | It is shown | The key has no spell check; a name is underlined but never changed on save |
| AC-03 | A trigger "Desing a fridge by Gogle" | The session is created | It is stored as "Design a fridge by Google", tagged "spelling fixed", with the original and Undo |
| AC-04 | A team idea, an assumption, a test learning and an intent section, each with a typo | Each is saved | Each is stored corrected, tagged, and can be undone |
| AC-05 | A correction that changes words or meaning | The safety check runs | It is rejected; the text is stored as typed |
| AC-06 | The spelling check is unavailable or slow | Any of these texts is saved | It is stored as typed at once; nothing waits |
| AC-07 | A test quote with a typo | It is saved | It is corrected spelling-only, and later quote checks use the stored text |
| AC-08 | A name field with an unusual spelling ("Ikea's PM", "Driver 3") | It is saved | It is stored exactly as typed |

## Notes

- The correction call already exists (`fixSpelling` on the provider, `spelling-guard.ts`, the
  CHG-004 background flow). This change reuses it through one shared helper for any stored text,
  with the original kept per field.
- Storage: each corrected text needs its original and a "fixed" flag. Proposed: one table
  `spelling_fixes (entity, id, field, original)` instead of new columns on every table; the
  "spelling fixed" tag is shown when a row exists.
- Open question for the owner: Spanish and English are both supported; the browser's underline
  uses the page language (English) unless the field says otherwise.
- As built: the stores tell `SpellingStore.saved()` when the team saves a text (only team-origin
  ideas, assumptions and tests; drafted "how it solves" and story steps are not sent); the
  `SpellingService` checks it in the background and writes the fix only if the text is unchanged.
  Saving the text again drops the earlier fix. Test quotes and statements are cards, so they use
  CHG-004's card fields and tag. The tag shows on the next page load; Undo reloads the page.
  Fix rows of deleted products are left behind (harmless; they are never shown).
- Tests: `spelling-everywhere.test.ts` (AC-03 to AC-08), `web/spelling-everywhere-ui.test.tsx`
  (AC-01 to AC-03).
- Verification: `npm run typecheck`, `npm test`, `npm run build`; no Guide prompt change.
