# Spec: CHG-044 | Clarify the request in two rounds

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner, 2026-11-13, after the CHG-036 eval. Mockup:
[mockups/two-rounds.html](mockups/two-rounds.html).

## Problem and goal

Step 0 (Clarify the request) offers its two clarifying questions at once (CHG-016). The model
writes both before anyone has answered, so the second cannot build on the first: either they
overlap (CHG-036 only reduces that with a prompt and a word check), or the second asks something
the first answer already settled or changed. Fridge: "The appliance itself, or a smart layer on
any fridge?" → "The appliance". Only now does "Would Google make it, or a partner?" become the
right next question; before that answer it overlaps the first.

Goal: the PM asks two real clarifying questions in a row, and the second is written knowing the
answer to the first.

## Scope

Includes:

1. **Round 1.** When step 0 opens, the model proposes **two candidate questions** on different
   ambiguities, each followed by its fallback ("I'm assuming…"), as today (CHG-016, CHG-036
   axes). Round 1 offers one candidate only when the request has one real ambiguity. The PM uses
   **one** of them: asks its question, or goes on with its fallback.
2. **Round 2 starts with the PM's first step 0 card.** Once the first card of step 0 is added
   (from either candidate, its fallback, or a question the PM wrote), the other round 1 candidate
   is marked "not used" and the model is called once more, with that card in the session as
   usual. It proposes one or two new candidate questions, each with its fallback, under the
   heading "Round 2: with what they just said". They build on the answer, never ask again what
   it settled, and keep the CHG-036 axes. Round 2 is shown under round 1; round 1 does not
   change.
3. **At most two rounds.** Round 2 is generated once. Its candidates are independent (owner,
   2026-11-13): the PM may use one, both, or none. Using one does not mark the other "not used".
   If the first answer already cleared things up, they go on (the closing question or Next).
4. **The closing question** ("What do you need on the table to call this done…") comes with
   round 1 and stays apart, under "To close", usable at any time. Answering it does not start
   round 2.
5. **Nothing reaches the tree unless the PM adds it** (unchanged). Unused candidates of either
   round never become cards.
6. **Changing round 1.** If the round 1 card is removed or changed (Change, the bin, or an edited
   answer) while round 2 has no card, round 2 is dropped and generated again from the next
   round 1 card. If round 2 already has a card, the round 1 card can still be edited, not removed
   (as with any card another card was built from, CHG-019), and round 2 stays as it is.
7. **Checks in code:** each round's shape (one or two question/fallback pairs; round 1 also has
   the closing question); the CHG-036 overlap check between the candidates of a round, and
   between each round 2 question and the round 1 card's question; the number guard.
8. **The rule "Suggestions are generated once per step"** is reworded to what it protects:
   suggestions never change on their own while the PM is on a step; a new round is generated only
   by the PM's action, and what is already shown stays. AGENTS.md, PRD (CAP-02) and the
   architecture overview are updated.
9. **Simulated provider and eval:** the simulated provider gives a round 2 that differs from
   round 1; a new eval scenario (fridge, round 1 answered "The appliance") checks that round 2
   does not ask again what is it, nor who it is for, and builds on the answer.

Does not include:

- Rounds in any other step.
- A third round, or regenerating a round on request.
- Changing the CHG-036 prompt rules for what a clarifying question may ask.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 0 opens | Suggestions are ready | Round 1 shows one or two candidate questions, each with its fallback, and the closing question apart under "To close" |
| AC-02 | Round 1 is shown | The PM adds a card from one candidate (question, fallback or own question) | The other candidate shows "not used" and round 2 is generated once, with the card in the input |
| AC-03 | Round 2 is ready | It is shown | One or two new candidates, each with its fallback, under round 1, which is unchanged |
| AC-04 | Round 2 has a card from one candidate | The PM adds a card from the other round 2 candidate | It is added; no round 3 is generated |
| AC-05 | The PM answers the closing question first | The card is added | Round 2 is not generated |
| AC-06 | Round 2 has no card | The round 1 card is removed or its answer edited | Round 2 is dropped and generated again from the next round 1 card |
| AC-07 | Round 2 has a card (failure case) | The PM tries to remove the round 1 card | It is refused with the reason; editing it still works |
| AC-08 | A round 2 draft whose question repeats the round 1 question (failure case) | It is checked | It is retried once, then Retry |
| AC-09 | Round 2 generation fails | — | The error shows with Retry; round 1 and its card stay |
| AC-10 | The fridge eval scenario with round 1 answered | `npm run eval:guide` | Round 2 does not ask again what it is, nor who it is for |

## Notes

- **Model input:** round 2 receives the session as usual (CHG-032 neutral input), so it sees the
  round 1 card as a question and its answer. It does not receive the unused candidate. The prompt
  gets a line for round 2: build on the answer, do not ask again what it settled, and the
  allowed axes of CHG-036.
- **Storage (sketch):** round 2 options are appended to the step 0 suggestions with a round
  marker (for example `meta.round: 2`), so indices stay stable and Change/the bin keep working;
  "not used" is the existing "covered" state of a settled group, labelled for step 0.
- **Why the PM's own question also starts round 2:** whatever the stakeholder answered first is
  what the second question should build on.
- **OST check:** unchanged. Step 0 stays about what the request means; the second question is
  still the PM's choice.
- **Order:** after CHG-036 (it builds on its axes and overlap check).
- **Decided with the owner (2026-11-13):** both round 2 candidates can be used; round 1 stays
  one only. The closing question is always available, apart, under "To close".
- **Open for the owner:** none known.
