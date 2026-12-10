# Spec: CHG-005 | Guide: full strategy spine and confirmable hypotheses

Status: `implemented` | Owner OK: `given 2026-11-09`.

## Problem and goal

Block A goes from mission straight to the business goal. It never asks why the request matters
now, what exists today or why it hasn't been solved. It also captures neither the pains the
stakeholder suspects nor the solution they already picture. The Guide never voices an
informed guess, so the PM can't quickly check the obvious and move on.

Goal: a session follows a complete strategy line, in this order: clarify → mission → business
goal → rationale → evidence → product goal → user types → suspected pains → solution in mind.
Block B then checks it against users' real stories. In every step, the Guide offers three open
questions plus, when it has a grounded guess, one separate hypothesis that the person only
confirms or corrects. Nothing unconfirmed reaches the tree.

Source of the ideas: the owner liked the answer structure in
[deanpeters/Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills).
The key skills are `product-sense-interview-answer` (especially its rationale part),
`problem-framing-canvas`, `problem-statement`, `jobs-to-be-done` and
`discovery-interview-prep`. That repo is CC BY-NC-SA 4.0, so we reuse ideas only. All
wording here and in the prompt is our own.

## Scope

Includes:

1. **New step order** (block A: 0–8, block B: 9–11):

   | # | Step | Purpose (what the Guide aims for) | Card |
   | --- | --- | --- | --- |
   | 0 | Clarify the request | Only the ambiguities that would change the direction most: what kind or surface, who it is for, which place, time horizon, business model or constraints | frame |
   | 1 | Mission and vision | Unchanged (company → product family → product mission) | frame |
   | 2 | Business goal | As today (money stance, timing, measurable success), plus **guardrails**: anything this must never do or put at risk (legal, money, brand, other teams). It comes right after mission, so the strategy cascade (mission → goals) stays unbroken | frame |
   | 3 | **Rationale** (new) | Why this request serves that goal: why it matters to people, why now (what changed), what exists today and what it misses, why it hasn't been solved yet, what this company is uniquely placed to do; closes with a one-line thesis to confirm | frame |
   | 4 | Evidence today | Unchanged. It follows the rationale, so opinions are checked against the data that exists | evidence |
   | 5 | Product goal | The behavior that shows progress, voiced as "help [who] [do what], so that [impact]", and how they would notice it's working. A goal that names a feature is turned back into what it would let people do. A goal that is a business result ("more sales") is turned into behavior: what people would do differently that leads to it | outcome |
   | 6 | User types | The players around the product, then what makes their needs differ (goal, what's at stake, expertise, how often), not demographics; which matters most to this stakeholder and why | userTypes |
   | 7 | **Suspected pains** (new) | Where the stakeholder believes people struggle, how often and how badly; kept as hypotheses to confirm with users | hypothesis (new) |
   | 8 | **Solution in mind** (new) | The solution the stakeholder already pictures, what problem it would solve and for whom, why that one, and what would make it fail. Kept as a 💡 idea linked to that problem, not a decision | idea (new) |
   | 9 | Context and habits | Unchanged | context |
   | 10 | Journey moments | Adds frequency through the story ("when was the time before that?"), never "how often" or "usually"; what it cost that time (time, money, feelings); and who else was involved | opportunity |
   | 11 | Current alternatives | Unchanged | alternatives |

2. **Three questions + one hypothesis, in both blocks.** Every step shows the three fixed
   open questions, unchanged, and below them one separate suggestion labelled **"Hypothesis
   to confirm"**. The PM can tick it like any other suggestion. It is generated once with the
   other three and never refreshed. The hypothesis:
   - is framed as a guess the person can easily correct ("I'm assuming…, is that right?",
     "Correct me if I'm wrong: …"), never as fact;
   - contains no number that is missing from the trigger or the answers;
   - is left out when the Guide has no grounded guess. A weak guess is worse than none.

   The card records the answer, so a corrected hypothesis keeps the person's version.

3. **What a hypothesis may draw on, per block.**
   - Block A (stakeholder): the trigger, the answers and general knowledge (for example, a
     well-known company's public mission, or the obvious players around a car park).
   - Block B (user): only what this person said in this interview. It plays back the story so
     far, or a guess about what came next, so they can correct it ("So you drove around until
     a spot opened up. Is that what happened?"). It never offers a feeling, pain or wish they
     haven't mentioned ("that must have been frustrating"). The Guide also never names a pain
     the stakeholder suspected in block A: users must reach it on their own.

4. **New Guide quality rules** (in our own words):
   - Ask only what would change the direction. Skip clarifiers that change nothing.
   - A goal, pain or need that names a feature or product is a solution. Suggest asking what
     it would let people do, or what it would help them avoid.
   - A product goal that is a business result is not yet a product outcome. Suggest asking
     what people would do differently that leads to it.
   - Whether the team can directly move an outcome is never asked in a session. The PM and
     their team decide that later, when they prioritize opportunities.
   - In block B, frequency comes from stories ("when was the time before that?"), never from
     generalizing questions ("how often…", "do you usually…"). Real sizing comes from counting
     across interviews.
   - Split people by what changes their needs, not by age or similar demographics.
   - Never suggest numbers or sizes. Ask for them, or for the last concrete case.
   - Suspected pains and the solution in mind stay hypotheses until users tell stories that
     confirm them.

5. **Migration** of existing sessions to the new step numbers. Old 0–2 keep their numbers,
   old 3–5 become 4–6, and old 6–8 become 9–11. This covers sessions, cards, suggestions, step states and the eval
   scenarios. Existing data keeps its content.

6. New card types `hypothesis` and `idea` with their own look in the tree. The architecture
   overview and PRD (CAP-02) are updated.

Does not include:

- Solution comparison, MVP choice or prioritization inside a session. These stay in Solution
  Ideation and Opportunity Prioritization.
- Merging stakeholder hypotheses with user evidence. That belongs to the merge into the
  product tree, a later phase.
- The "own question" bias check and the Wrap-up step (separate ideas, not in this change).

## Sample questions (car park at a shopping mall)

Trigger: "We want a car park app for the mall." Examples only: three questions · and the
**hypothesis**.

- **0 Clarify:** "Is this about the physical car park, a digital service, or both?" · "Who
  asked for this?" · "For when?" · **H:** "I'm assuming this is for visitors' cars at one
  mall. Is that right?"
- **2 Business goal:** "What does the mall want to get out of this?" · "By when would it
  need to pay off?" · "Is there anything this must never do or put at risk?" · **H:** (if
  they mentioned the mall's revenue) "I'm assuming success means more spending in the shops,
  not income from the car park itself. Is that right?"
- **3 Rationale:** "Why is this coming up now? What changed?" · "What do people use today,
  and what does it miss?" · "Why hasn't anyone solved it yet?" · **H:** "My guess is that the
  mall wants visitors to stay longer. Is that the bet?"
- **5 Product goal:** (if they said "more sales") "What would people do differently that
  leads to more sales?" · (if they said "an app that shows free spots") "What would that let
  visitors do?" · "How would you notice it's working?" · **H:** "So the goal would be to help visitors park quickly, so
  that they spend more time in the shops. Is that it?"
- **6 User types:** "Who would be affected by this?" · "What makes their needs different?" ·
  "Which of them matters most to you right now, and why?" · **H:** "I see visitors, staff and
  store owners around this. Who's missing?"
- **7 Suspected pains:** "Where do you think people struggle most today?" · "How often do you
  think that happens?" · "What makes you think so? Have you seen it happen?" · **H:** none
  unless something was said that it can build on
- **8 Solution in mind:** "Do you already have a solution in mind?" · "What problem would it
  solve, and for whom?" · "What would make it fail?" · **H:** (if an app was mentioned) "It sounds like you picture an app
  that shows free spots. Is that right?"
- **10 Journey moments (user):** "When was the time before that?" · "What did it cost you
  that day?" · "Who else was with you?" · **H:** "So you drove around until a spot opened up.
  Is that what happened?"

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A new session starting at block A | The PM goes through it | Steps 0–11 appear in the order above, and block B starts at step 9 |
| AC-02 | A session that starts at block B | It opens | It starts at Context and habits (step 9) |
| AC-03 | Any step | Suggestions are generated | Three open questions appear. Below them, at most one hypothesis appears, labelled "Hypothesis to confirm" and tickable. It is framed as a guess to confirm, never as fact, and contains no number missing from the trigger or answers |
| AC-04 | Steps 9–11 (block B) | A hypothesis is shown | It only plays back or extends what this user said. It names no feeling, pain or wish they didn't mention, and nothing from block A answers |
| AC-04b | The Guide has no grounded guess (for example, the first block B step with no answers yet) | Suggestions are generated | No hypothesis is shown. The three questions still are |
| AC-05 | An answer to a goal or desire that names a feature | The next suggestions come | At least one asks what it would let people do or help them avoid |
| AC-05b | A product goal answered as a business result ("more sales") | The next suggestions come | At least one asks what people would do differently that leads to it. None asks whether the team can move it |
| AC-05c | Steps 9–11 | Suggestions are generated | None asks "how often" or "usually". Frequency is asked through a specific earlier occurrence |
| AC-06 | Step 7 or 8 answered | Cards are shown | They use the `hypothesis` / `idea` look and are marked as stakeholder hypotheses |
| AC-07 | A hypothesis the person corrected | The card is saved | The card holds the person's answer, not the Guide's guess |
| AC-08 | Data from before this change (sessions at any old step, with cards and suggestions) | The app starts | Everything moves to the new numbers with nothing lost. A session on old step 7 opens on Journey moments (10) |
| AC-09 | Migration fails partway (failure case) | The app starts | The migration rolls back and the old data stays untouched |
| AC-10 | Scenarios updated and new ones added for steps 0, 3, 5, 6, 7, 8 and 10 | `npm run eval:guide` | No forbidden words. The owner reviews the printed questions before merge |

## Notes

- Step ids are stored as integers. Renumber in a single transaction migration, highest ids
  first, to avoid collisions.
- The provider schema becomes `{ questions: [3], hypothesis: string | null }`. A hypothesis
  is stored as a fourth suggestion of kind `hypothesis`, so "generated once per step" and
  "Coming up" still apply.
- Items 2–3 replace the current rules "only voice a hypothesis if it was said" (block A) and
  "never voice hypotheses" (block B). The well-known-company mission rule becomes one case
  of the block A hypothesis.
- Why a separate hypothesis instead of one of the three: the PM always keeps three open
  questions, and a guess is clearly marked as a guess. In block B this matters most, since an
  open question avoids polite yeses.
- Checked against Torres (*Continuous Discovery Habits*) and Cagan (*Inspired*, *Empowered*).
  Rationale matches Cagan's opportunity assessment. Guardrails cover his business-viability
  risk. Turning a business result into behavior follows Torres' split between business and
  product outcomes. Linking the solution in mind to a problem follows her rule that solutions
  hang from opportunities. Asking about frequency through stories follows her story-based
  interviewing.
- Block A grows from 6 to 9 steps. The PM can already skip steps, so a short stakeholder
  meeting can jump to what matters.
- Verified 2026-11-09: `npm run typecheck`, `npm test` (118 tests: migration renumbering and
  rollback, hypothesis storage and ticking, provider parsing, steps, screen) and `npm run build`
  pass. `npm run eval:guide` (Claude Code, haiku): 15 of 15 scenarios pass, median 8.0 s. Two
  earlier runs failed until the mission link (Business goal) and the "what problem, for whom"
  question (Solution in mind) were made explicit in their steps. For the owner's hand review:
  a few questions still offer example answers ("getting in, finding a space, or leaving?";
  "a car park, parking on the street, or something else?").
