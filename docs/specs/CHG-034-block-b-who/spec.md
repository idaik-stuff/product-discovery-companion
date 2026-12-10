# Spec: CHG-034 | Block B: who are you talking to?

Status: `implemented` | Owner OK: `given 2026-11-12`.

Source: the owner, 2026-11-12.

## Problem and goal

A session asks "Who are you talking to?" once, when it starts. A session that starts in Block A
names the stakeholder, then goes on into Block B with a user, and keeps the stakeholder's name: in
the merge, everything the user said is stored with the stakeholder's name
(`merge-engine`, `person: s.person`). Only "Another user of this type" (CHG-025) asks for a new
name, because it opens a new session.

Goal: when a session goes from Block A into Block B, the PM writes who the user is, and Block B's
cards and quotes carry that person.

## Scope

Includes:

1. **The field.** When a session that started in Block A reaches step 8 (Persona), the step shows
   "Who are you talking to?" before the step's options: one free line, a name or a short
   description, whatever the PM wants ("Ana", "Mum of two, works full time").
2. **Required.** Block B cards cannot be added until it is filled. It can be edited later.
   There is no Save button (owner, 2026-11-14): the name is saved when the PM leaves the field,
   or with the answer when the PM clicks "Add answer".
3. **Where it is used.** In the merge, Block B cards and their quotes are stored with this person;
   Block A cards keep the stakeholder. The session list and the session header show both
   ("Head of product → Mum of two, works full time").
4. **Sessions that start in Block B** (the New session form, or "Another user of this type") are
   unchanged: their "Who are you talking to?" is already the user.
5. **Not sent to any model** ([CHG-032](../CHG-032-neutral-model-input/spec.md): cards reach the
   model with no word on who said them).
6. **Docs.** Architecture overview and PRD.

Does not include:

- More fields about the user (age, segment and so on): the persona is step 8's job.
- Old sessions: the product is in development and existing sessions will be deleted.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A session started in Block A | It reaches step 8 | "Who are you talking to?" is shown before the options |
| AC-02 | The field is empty (failure case) | The PM tries to add a Block B card | It cannot be added; the field asks to be filled |
| AC-03 | The PM wrote "Mum of two, works full time" | The session is merged | Block B quotes carry "Mum of two, works full time"; Block A quotes carry the stakeholder |
| AC-04 | A session that started in Block B | It is shown | No extra field; its person is the user |
| AC-05 | A Block B step | Its prompt is built | The user's line is not in it |

## Notes

- **Storage.** A new session column for the Block B person (a migration that adds it, empty by
  default). The merge picks the person by the card's block.
- **OST check.** In line with OST: every quote in the tree is tied to the person who said it, so
  the tree can tell how many users were heard.
- **Open for the owner:** none known.

## How it was checked

- **Tests:** `tests/block-b-who.test.ts` (AC-02: no Block B card until the user is named, it can be
  changed later; AC-03: the merge stores Block B quotes with the user and Block A quotes with the
  stakeholder; AC-04: a session that started in Block B needs nothing; AC-05: the user's line is
  not in the prompt) and `tests/web/block-b-who-ui.test.tsx` (AC-01, AC-02, AC-04 on screen).
  Fixtures that walk a stakeholder session into Block B now name the user. Two Block C
  expectations changed from "Owner" to "Ana": the user's frequency and severity were stored with
  the stakeholder's name before, which is the bug this fixes. 547 tests pass.
- **In the app (simulated):** at Persona the field shows; after saving, the header reads "Head of
  product → Mum of two, works full time".
