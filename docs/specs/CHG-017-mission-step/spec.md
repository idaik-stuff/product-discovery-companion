# Spec: CHG-017 | Mission and vision: one question with its fallbacks, tips, a one-line story

Status: `implemented` | Owner OK: `given 2026-11-10` (in chat: "desarrollemos lo que tenemos pendiente").

Source: the owner's MVP test of step 1 (2026-11-10), findings 4 to 8, following
[CHG-016](../CHG-016-clarify-step/spec.md).

## Problem and goal

Testing step 1 (Mission and vision) showed:

1. It asks two questions, one first and one last, although its purpose says "at most one". The
   closing one ("how does this support the mission?") is the job of step 3, Rationale.
2. The mission readings are really the fallbacks of the opening question ("if they have no
   mission, pick one"), but they are shown as a flat list.
3. Only step 0 has a tip, and the tip has no visual marker.
4. The blue "Story so far" box on every Block A screen grows with every answer until it takes
   a large part of the tree.

Goal: step 1 opens with one question, "What is the mission, in your own words?", with the
mission readings indented under it as its fallbacks. Every Block A step has a one-line tip
with a light bulb. The story banner takes one line; the full text shows on hover.

## Scope

Includes:

1. **Step 1 contract** (`steps.ts`): purpose: one opening question asking for the mission in
   the stakeholder's own words, then two to four missions as its fallbacks (the public mission
   first when there is one), each with its reason. No other question.
2. **Shape check in code** (`checkGuideStep`, step 1): exactly one question, first, then two
   to four proposals. Anything else is rejected as an invalid draft (retry as today).
3. **Prompt** (`GUIDE_STEP_SYSTEM_PROMPT`): a "Mission and vision (step 1)" rule block with the
   same content; how the request supports the mission belongs to Rationale.
4. **Layout**: "a question with one or more fallbacks" is one shared layout. Step 0 keeps its
   pairs with "If no answer:". Step 1 shows the question, then "If they have none, pick one:"
   and the readings indented under it.
5. **Tips** for every Block A step, one line, under the title, with a light bulb before it:

   | Step | Tip |
   | --- | --- |
   | 0 Clarify the request | Ask one or two of these; for the rest, go on with your assumption. |
   | 1 Mission and vision | Ask for their mission first; if they have none, let them pick one. |
   | 2 Business goal | Let them pick the gain that matters most; ask about money and timing. |
   | 3 Rationale | Ask why this, and why now; keep only the reasons they agree with. |
   | 4 Evidence today | For each claim, ask whether it rests on data or on opinion. |
   | 5 Product goal | Agree on something people will do, not a feature or a revenue figure. |
   | 6 User types | Ask who matters most; group people by what they try to do. |
   | 7 Suspected pains | These are guesses to check with users; ask where it hurts most. |
   | 8 Solution in mind | Note the idea they have in mind as one option, not the answer. |

   Block B steps have no tip.
6. **Story banner**: the "Story so far" line is cut to one line with an ellipsis; the full
   line shows on hover (and keyboard focus). The Block A closing summary is unchanged: it is
   meant to be read back in full.
7. Simulated provider, eval scenario for step 1, PRD and architecture docs.

Does not include: changes to other steps' options, the story's content or length, or Block B.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | Step 1 is generated | The draft is checked | It has one question, first, then two to four missions with reasons |
| AC-02 | A step 1 draft with a closing question, two questions, or a single mission | It is checked | It is rejected as invalid, and the PM can retry |
| AC-03 | Step 1 is shown | The PM looks at it | The question is first; "If they have none, pick one:" and the missions are indented under it |
| AC-04 | A step 1 mission is ticked with no answer | The PM clicks "Add as my assumption" | It is added as "my assumption", as today |
| AC-05 | Any Block A step is shown | The PM looks under the title | There is a one-line tip with a light bulb; Block B steps have none |
| AC-06 | The story is longer than the tree is wide | The tree shows it | It takes one line with an ellipsis; the full text is in its tooltip |

## Notes

- `fallbackShape(step, options)` in `steps.ts` reads both steps' layouts (groups of a
  question with its fallbacks, plus an optional closing question); `clarifyShape` and
  `missionShape` are the per-step checks.
- Tests: `mission.test.ts` (AC-01, AC-02), `web/mission-ui.test.tsx` (AC-03 to AC-06).
- Follow-up (owner, 2026-11-10, after merge): the blue box that grew was the paragraph to say
  (`say`), not the story banner. Fixed as a small change: the paragraph takes one line, the full
  text shows on hover, and a click opens and closes it. The one-line story banner stays.
- Verification: `npm run typecheck`, `npm test`, `npm run build`, `npm run eval:guide`.
