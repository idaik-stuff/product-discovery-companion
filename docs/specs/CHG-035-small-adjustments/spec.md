# Spec: CHG-035 | Small adjustments: card icons, "Agreed" without a spelling check, no pick box

Status: `implemented` | Owner OK: `given 2026-11-13`.

Source: the owner's test of CHG-031 to CHG-034, 2026-11-12. Mockup:
[mockups/adjustments.html](mockups/adjustments.html).

## Problem and goal

Three small things get in the way during a live session:

- **Removing a card.** "Change" (CHG-019) removes the card of an answered option, but only on the
  option itself and only for steps where one option is picked. A card the PM wrote ("Or write your
  own…") cannot be removed, and the words "Edit" and "Remove" take room on every card.
- **"Agreed" is sent for a spelling check.** The PM uses the Agreed chip a lot; each one is a call
  to the model for nothing.
- **The model's pick box** under the options of steps 6 and 7 repeats what the "Why?" of each
  option already says.

Goal: every card of the current step can be removed with one icon, "Agreed" costs no call, and
steps 6 and 7 show the pick only on the options.

## Scope

Includes:

1. **Icons on the cards** of the session tree: a pencil (✎, edit, as today) and a bin (🗑, remove),
   each with a tooltip and an accessible name ("Edit card", "Remove card"). The words go.
2. **Remove a card of the current step.** The bin shows only on the cards of the step the session
   is on, never on earlier steps (those keep the pencil only), on copied cards (CHG-025) or on cards
   of retired steps.
   - A card made from an option: same as Change (CHG-019): the card goes, the option is unticked
     and the options it covered unlock.
   - A card the PM wrote: the card goes.
   - Refused, as today, when another card was built from it.
   - Afterwards, as after Change: later cards are flagged, later unused suggestions are redone, the
     story line follows.
3. **"Agreed" without a spelling check.** An answer that is exactly "Agreed" (the chip's text, any
   case, trimmed) is not sent for the spelling and grammar check. An answer with more text
   ("Agreed, but weekends matter") is checked as today. The question side of a card the PM typed is
   still checked.
4. **No pick box in steps 6 and 7.** The box under the options goes. The "Model's pick" and
   "Runner-up" chips and each option's "Why?" stay. "Could be wrong if" moves into the pick's
   "Why?", under its five criteria lines.
5. **Docs:** PRD (CAP-02, CAP-03) and architecture overview.

Does not include:

- Removing cards of earlier steps (they are edited, as today).
- Any change to what the model receives.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A card of the current step | It is shown | It has a pencil and a bin icon, each with a tooltip; no "Edit" or "Remove" words |
| AC-02 | A card made from an option of the current step | The PM clicks the bin | The card goes, the option is unticked, and the options it covered can be ticked again |
| AC-03 | A card the PM wrote in the current step | The PM clicks the bin | The card goes |
| AC-04 | A card of an earlier step, a copied card or a card of a retired step | It is shown | It has no bin |
| AC-05 | A card another card was built from (failure case) | The PM clicks the bin | It is refused with the reason; nothing changes |
| AC-06 | The PM adds a card answered "Agreed" | It is saved | No spelling or grammar call is made for the answer |
| AC-07 | The PM adds a card answered "Agreed, but weekends matter" | It is saved | The answer is checked as today |
| AC-08 | Step 6 or 7 | It is shown | There is no box under the options; the chips and "Why?" are there, and the pick's "Why?" shows "Could be wrong if" |

## Notes

- **Engine:** a new `removeCard(sessionId, cardId)` for the current step: an option's card goes
  through the same path as `unpick`; an own card is deleted, then the same follow-up (flags, later
  suggestions, story). `unpick` stays for the option's "Change" link.
- **Spelling:** the "Agreed" check sits where `addAnswer` and `editCard` decide `checkSpelling`.
- **OST check:** unchanged. Removing a card keeps the rule that only what the PM adds reaches the
  tree.
- **Order:** first of the specs from the owner's 2026-11-12 review; it depends on none of them.
- **Open for the owner:** none known.
