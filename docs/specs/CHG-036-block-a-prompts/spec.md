# Spec: CHG-036 | Better Block A prompts: step 0 axes, a concrete "why us", a short thesis

Status: `implemented` | Owner OK: `given 2026-11-12`.

Source: the owner's test of CHG-031 to CHG-034, 2026-11-12. No new screen: it changes what the
model writes. Before/after examples below.

## Problem and goal

- **Step 0 (Clarify): the two questions overlap.** Fridge example: "The appliance itself, a smart
  layer on top of any fridge, or both?" and "Google making the fridge, or supplying the software
  inside a partner's fridge?" ask almost the same thing. The prompt says "two ambiguities never sit
  on the same axis", and it is not enough: the readings of one question come back in the other.
  Also, a question may ask what a later step covers (who it is for is segmentation, steps 6–7).
- **Step 3 (Rationale): "why us" is generic for a well-known company.** For Google it said
  "software, search and AI", which could be Amazon or Apple. Well-known competitors are not named.
- **The thesis is too long.** It repeats every confirmed part of the Rationale (48 words in the
  fridge eval); a thesis should be said in one breath.

Goal: step 0 brings out the two ambiguities that most change the answer, on axes no later step
asks; "why us" names the company's concrete public assets, and "what exists today" names
well-known competitors when there are any; the thesis is about 25 words.

## Scope

Includes:

1. **Step 0 prompt** (`GUIDE_STEP_SYSTEM_PROMPT`, "Clarifying the request"):
   - "Bring out the two ambiguities that most change the answer" (owner's wording).
   - Allowed axes (what the request literally means): what it is or its surface (an appliance, a
     layer, an app…); new, or part of something that exists (a new product, or a feature of
     something people already have); the company's own role (it makes it, partners, or offers a
     platform); other constraints that change what gets built.
   - Forbidden axes, because a later step asks them: who it is for (segmentation, steps 6–7); the
     mission, goal, money or timing (steps 1–2); why us (step 3); data or evidence (step 4).
   - No reading of one question may repeat or imply a reading of the other. When the two
     ambiguities collapse into one, ask only one question (and its fallback).
2. **Step 0 check in code** (`checkGuideStep`): when the two questions share too much (word overlap
   of their content words above a threshold, set while building, e.g. half), the draft is invalid
   and retried once, then Retry (unchanged).
3. **Step 3 prompt, "why us":** for a well-known company, name concrete public assets (products,
   platforms, services) that competitors do not share, e.g. "Gemini and Lens can already recognise
   food in a photo, and Google Home and Nest are the hub already in many homes". For an unknown
   company nothing changes (a question with its fallback).
4. **Step 3 prompt, competitors:** name well-known competitors, by public company or product name,
   when there are any (e.g. Samsung Family Hub for a smart fridge), mainly in "what exists today
   and its gap" and as the contrast for "why us". If there are no well-known competitors, name none:
   never guess. The "nothing invented" rules get an explicit allowance for public company and
   product names only (still no numbers, quotes, dates, places or internal facts).
5. **Thesis prompt** (`THESIS_SYSTEM_PROMPT`): about 25 words, said in one breath, the one or two
   confirmed reasons that carry the argument, not a list of every part. A rejected part stays out
   (unchanged). **Check in code:** more than 30 words is invalid and retried once.
6. **Simulated provider:** unchanged shapes; the thesis stays under 30 words.
7. **Eval:** step 0 scenarios check that no question asks who it is for (forbidden words such as
   "who is it for", "families", "offices" as readings) and print both questions; step 3 fridge
   scenario requires a named public product and a competitor; step 3 mall scenario (unknown
   company) requires none; thesis scenarios check the word count.
8. **Docs:** PRD (CAP-02) and the architecture overview, where they describe these prompts.

Does not include:

- Any screen change.
- Steps 1, 2, 4, 5.

## Before and after (fridge, illustrative; the real ones come from the eval in the PR)

| | Before | After |
| --- | --- | --- |
| Step 0 | 1. The appliance itself, a smart layer on top of any fridge, or both? 2. Google making the fridge, or supplying the software inside a partner's fridge? (almost the same question) | 1. Do you mean the appliance itself, a smart layer on top of any fridge, or both? (what it is) 2. Is this a new product Google sells, or something added to Google Home people already have? (new, or part of something that exists) |
| Why us | Google has software, search and AI. | Gemini and Lens can already recognise food in a photo, and Google Home and Nest are the hub already in many homes. |
| What exists | Smart fridges exist but are expensive. | Samsung Family Hub shows what's inside, but it lives in one expensive appliance and doesn't help decide dinner. |
| Thesis | 48 words, every part listed | "We believe a Google fridge will bring Google into daily home life, because food gets wasted and Google's AI can already see and suggest." (24 words) |

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A step 0 draft with two questions sharing most of their words (failure case) | It is checked | It is retried once, then Retry |
| AC-02 | The step 0 eval scenarios | `npm run eval:guide` | Both questions are on different axes and none asks who it is for |
| AC-03 | The step 3 fridge scenario (well-known company) | `npm run eval:guide` | "Why us" names at least one concrete public product; "what exists" names a well-known competitor |
| AC-04 | The step 3 mall scenario (unknown company) | `npm run eval:guide` | No competitor is named; "why us" is a question with its fallback |
| AC-05 | A thesis draft of 31 words or more (failure case) | It is checked | It is retried once |
| AC-06 | The thesis scenarios | `npm run eval:guide` | About 25 words; a rejected part stays out |
| AC-07 | A step 3 draft naming a number, date or internal fact not said (failure case) | It is checked | The number guard still rejects it (public names are allowed, numbers are not) |

## Notes

- **OST check:** unchanged. Step 0 stays about meaning; who the product is for is left to
  segmentation, where the stakeholder chooses it.
- **Order:** after CHG-035; independent of it.
- **Open for the owner:** none known.
