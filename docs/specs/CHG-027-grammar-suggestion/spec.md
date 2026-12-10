# Spec: CHG-027 | Grammar suggestion for everything the PM writes

Status: `approved` | Owner OK: `given 2026-11-11`.

Source: MVP test with the owner (2026-11-11). The PM typed "there are any evidence?" as an own
question; the spelling check left it as it was, because every word is spelled right and the
mistake is grammar ("Is there any evidence?"). The owner asked for grammar suggestions on
everything they write, answers included: they type the answer themselves, and they will not
apply a suggestion that changes the meaning.

## Problem and goal

The spelling check (CHG-004, CHG-022) fixes spelling only, on purpose: the prompt keeps every word
and the word order, and a code check (`engine/spelling-guard.ts`) rejects any fix that adds,
removes or reorders words. That keeps texts faithful, but it also leaves grammar mistakes in
what the PM types in a hurry, often in a second language.

Goal: after the PM saves any text they typed, the tool **suggests** a grammar fix, and the PM
decides: **Use it** or **Keep mine**. Nothing changes without the PM's click.

## Scope

Includes:

1. **What is checked: every text the PM types.**
   - In a live session: an own question or statement, **the answer** ("Their answer"), and both
     when the PM edits a card.
   - Outside sessions, every team text CHG-022 already spelling-checks: the session trigger, ideas,
     a solution's "how it solves", story map steps, assumptions, decision reasons, test plans,
     criteria, learnings and reasons, intent document sections, and the stakeholder's note
     (CHG-026).

   Never a text the PM did not type: a Guide option they ticked, a Guide draft they have not
   edited, or a step 12 quote (CHG-007).
2. **When.** In the background after the text is saved, in the same call as the spelling check,
   so nothing waits for it and no call is made while typing. A text with no grammar mistake gets
   no suggestion.
3. **How it shows.** Next to the text (on the card in a session; beside the text elsewhere, where
   the "spelling fixed" tag shows today): "Did you mean: *Is there any evidence?*" with
   **Use it** and **Keep mine**.
   - **Use it** replaces the text and keeps what was typed for **Undo**.
   - Like a spelling fix, Use it is **not an edit** (owner decision): on a question or an answer
     it flags no later card, prepares no suggestion again, and the card is not marked "edited".
   - **Keep mine** dismisses the suggestion. It does not come back unless the PM changes the text.
   - A suggestion still open when the PM edits the text is dropped; the new text is checked.
4. **Small changes only (checked in code).** A suggestion is kept only if, compared with what was
   typed: numbers are the same; at most three words are added, removed, changed or moved; and
   every word added, removed or changed is a short function word (articles, auxiliaries, pronouns,
   prepositions, question words, "there", "any"…), apart from spelling-level changes the CHG-004
   check allows. Anything else is dropped. The PM still reads each suggestion and skips any that
   changes the meaning.
5. **Languages.** English and Spanish, each kept in its own language.

Does not include:

- Applying any grammar fix automatically.
- Checking while typing.
- Rewriting style or tone: only grammar.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | The PM adds an own question "there are any evidence?" with an answer | The background check runs | The card shows "Did you mean: Is there any evidence?" with Use it and Keep mine; the text is unchanged until the PM clicks |
| AC-02 | The PM types an answer with a grammar mistake | The check runs | The card shows a suggestion for the answer, apart from any for the question |
| AC-03 | A suggestion on a question | The PM clicks Use it | The text becomes the suggestion; Undo puts back what was typed; no card is flagged |
| AC-04 | A suggestion on an answer | The PM clicks Use it | The answer becomes the suggestion; no card is flagged, nothing is prepared again, and the card is not marked "edited"; Undo puts it back |
| AC-05 | A suggestion | The PM clicks Keep mine | It goes and does not come back for that text |
| AC-06 | A team text outside a session (an idea, an assumption, a decision reason…) with a grammar mistake | It is saved | The suggestion shows beside it with Use it and Keep mine |
| AC-07 | A card made from a ticked Guide option, or a step 12 quote | The check runs | No suggestion is made for the Guide's text or the quote |
| AC-08 | The model suggests a change that adds a content word, changes a number or rewrites the text (failure case) | The code check runs | The suggestion is dropped; nothing shows |
| AC-09 | A text with correct grammar | The check runs | No suggestion |
| AC-10 | A suggestion is open | The PM edits the text | The old suggestion is dropped and the new text is checked |
| AC-11 | The provider fails or times out | The check runs | Nothing is shown and nothing changes |
| AC-12 | A Spanish text with a grammar mistake | The check runs | The suggestion is in Spanish |

## Notes

- **Guide, not automation.** The suggestion is only a suggestion; the PM applies it or not. An
  answer is still what the PM recorded the person saying: a suggestion on it is the PM's call,
  and they skip any that would change what the person meant. The step 12 quote check (CHG-007)
  runs when step 12 is built, against the answers as they are then.
- **One call.** The spelling call gains a second field: for each text, a grammar suggestion or
  none. No extra call per text. The spelling fix keeps its own rules and code check; the grammar
  suggestion is checked by a new `isGrammarOnlyChange()` in `engine/spelling-guard.ts`, with a
  fixed list of function words per language.
- **Storage:** one table `grammar_suggestions` (`key`, `id`, `typed`, `suggestion`, `state`:
  open, used, kept), with keys for card questions and answers (`card.asked`, `card.answer`, id =
  card id) and the CHG-022 keys for team texts. Use it writes through the same compare-and-set as
  CHG-022 (only if the text is still what was checked) and keeps `typed` for Undo.
- **Not an edit.** Use it and Undo go through the same path as a CHG-004 spelling fix, not
  through `editCard`, so no CHG-003 review flags are raised.
- Tests: the code check (accepts "there are any evidence?" → "Is there any evidence?", rejects
  added content words, changed numbers, more than three changes), engine (which texts are checked,
  Use it / Keep mine / Undo, Use it on an answer flags nothing and is not an edit, edit drops an open suggestion,
  failure), UI (the line on a card and beside a team text, its buttons).
- Eval: a few spelling-and-grammar scenarios (English and Spanish); show the owner the suggestions.
- Checks: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`.

### Implementation notes (2026-11-11)

- **Provider:** `checkWriting()` (optional) returns, per text, the spelling fix and a grammar
  suggestion or null, in one call (`WRITING_SYSTEM_PROMPT`). A provider with only `fixSpelling()`
  works as before, with no grammar suggestions.
- **Code check:** `isGrammarOnlyChange()` in `engine/spelling-guard.ts`. Words are aligned with
  spelling-level slack for content words only; a word may be added or removed only if it is a
  function word, swapped only within its family (auxiliaries, determiners, prepositions, forms of
  the same pronoun) or for another ending of the same word ("go" / "goes"), and moved freely; at
  most three changes; numbers equal; negations, modals, question words and conjunctions are never
  swapped. Accent-only differences count as the same word.
- **Migration 24:** `grammar_suggestions` (`key`, `id`, `typed`, `suggestion`, `state` open or
  used). Keys: the CHG-022 keys plus `card.asked` and `card.answer`. A suggestion is dropped when
  its text is saved again, when the card's spelling fix is undone, and with its card or session.
- **What is checked on a card:** the fields the PM typed (own question or statement, the answer,
  and what changed in an edit), never a ticked Guide option. A test session's statement and quote
  (CHG-015b) are team texts, so both are checked.
- **API:** `GET /api/grammar`, `POST /api/grammar/use|keep|undo` with `{ key, id }`. A session view
  gives each card its `grammar` (question and answer).
- **Screen:** "Did you mean: …" with Use it / Keep mine under the question or the answer on the
  card, and beside every team text that shows the spelling tag; once used, "grammar fixed" with
  Undo.
- **Tests:** `grammar-guard.test.ts` (the code check), `grammar-suggestion.test.ts` (AC-01 to
  AC-11), `web/grammar-ui.test.tsx` (AC-01 to AC-03, AC-06).
- **Eval:** new kind `writing` with an English and a Spanish scenario; sonnet passed both twice.
  Every mistake got the expected suggestion ("Is there any evidence?", "Where do they park…",
  "She goes…", "los visitantes llegan…"), and correct texts got none.
- **Checked:** typecheck, all tests (578), build; in the app with Claude Code (throwaway data
  folder): an own question "there are any evidence?" and an answer "they goes there every
  saturday by car" each got a suggestion ("Is there any evidence?", "They go there every Saturday
  by car"); Use it changed the question and showed "grammar fixed" with Undo; the answer stayed
  as typed until the PM chose.
