import { storyWords } from "../../shared/board.ts";
import type { DraftIntentMdInput, IntentMdProse } from "../../shared/intent.ts";
import { checkIntentMdProse } from "./intent.ts";
import type { DraftMvpInput, MvpDraft, AssumptionCategory, FindEvidenceInput, FindEvidenceResult, PreMortemInput, SuggestAssumptionsInput, SuggestAssumptionsResult, DescribeInput, ExploreInput, ExplorerIdea, GuideOption, GuideStep, GuideSuggestions, MergeInput, MergeProposalItem, ProviderInput, SolutionDraft, SuggestTestsInput, TestIdea } from "../../shared/types.ts";
import { checkCritique, checkExplorerIdeas, checkHmw, checkIdeasPick, checkMvpDraft, checkSolutionDraft, type Critique, type CritiqueInput, type HmwInput, type IdeasPick, type PickIdeasInput } from "./ideation.ts";
import { checkFindEvidence, checkPreMortem, checkSuggestTests, checkSuggestions as checkAssumptionSuggestions } from "./assumptions.ts";
import { checkMergeProposals } from "./scribe.ts";
import { type CriticalPick, type CriticalPickInput, checkCriticalPick } from "./c4.ts";
import { checkDraftIntent, factsAsSections } from "./intent.ts";
import type { DraftIntentInput, DraftIntentResult } from "../../shared/intent.ts";
import { BUSINESS_GOAL_STEP, CLARIFY_STEP, ECOSYSTEM_STEP, JOURNEY_STEP, MISSION_STEP, OPPORTUNITIES_STEP, PAINS_STEP, PERSONA_STEP, PRIORITIZE_STEP, RATIONALE_STEP, TARGET_STEP, USER_TYPES_STEP, stepDef } from "../../shared/steps.ts";
import { type GuideProvider, type ProviderCallOptions, ProviderError, QUESTIONS_ONLY_STEP, checkGuideStep, checkStory, checkSuggestions, checkSummary, checkThesis, MAX_THESIS_WORDS, wordCount, checkStoryJudgment, type StoryJudgment, type BoardOppsInput, type Classification, type ClassifyInput, type JourneyDraft, type OppsDraft, type OpportunityPick, type PickInput, checkPick, type MomentPick, type MomentPickInput, checkMomentPick, SOLUTION_WORDS, checkClassification, checkJourneyDraft, checkOppsDraft } from "./types.ts";

/**
 * Local provider for development and tests (R9): no network, no key.
 * Questions come from fixed templates per step, filled only with the trigger and
 * the interviewee's own words, so they never introduce actors or facts.
 */
export class SimulatedProvider implements GuideProvider {
  readonly id = "simulated";
  readonly label = "Simulated (local, no AI)";
  readonly models = ["default"];
  readonly usesApiKey = false;

  async suggest(input: ProviderInput, options: ProviderCallOptions): Promise<GuideSuggestions> {
    failIfAsked(options);
    return checkSuggestions({ questions: simulatedQuestions(input), hypothesis: simulatedHypothesis(input) });
  }

  /** CHG-006a: a template paragraph and options for a Block A step, built from the step's own questions. */
  async guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep> {
    failIfAsked(options);
    return checkGuideStep(input.step.id === OPPORTUNITIES_STEP ? simulatedOpportunities(input) : simulatedGuideStep(input), input);
  }

  /**
   * CHG-008a: "same" on an exact text match with a node of the same kind; an opportunity or idea
   * goes under the latest journey moment card of the session; everything else is new.
   */
  async proposeMerge(input: MergeInput, options: ProviderCallOptions): Promise<MergeProposalItem[]> {
    failIfAsked(options);
    const textOf = (c: MergeInput["cards"][number]) => (c.kind === "proposal" ? c.asked : c.answer).trim().toLowerCase();
    const items = input.cards.map((c) => {
      // CHG-008b, tests only: "Not <node text>" contradicts that node.
      const opposite = input.tree.find((n) => n.kind === c.nodeKind && textOf(c) === `not ${n.text.trim().toLowerCase()}`);
      if (opposite) return { position: c.position, proposal: "conflict", targetNodeId: opposite.id, parentNodeId: null, parentCard: null, reason: "It says the opposite." };
      const match = input.tree.find((n) => (n.kind === c.nodeKind || (n.kind === "suspected" && c.nodeKind === "opportunity")) && n.text.trim().toLowerCase() === textOf(c));
      if (match) return { position: c.position, proposal: "same", targetNodeId: match.id, parentNodeId: null, parentCard: null, reason: "Same words as an existing node." };
      const moment = (c.nodeKind === "opportunity" || c.nodeKind === "idea") && input.cards.filter((m) => m.nodeKind === "moment").at(-1);
      if (moment) return { position: c.position, proposal: "child", targetNodeId: null, parentNodeId: null, parentCard: moment.position, reason: "It came from that journey moment." };
      return { position: c.position, proposal: "new", targetNodeId: null, parentNodeId: null, parentCard: null, reason: "Nothing like it in the tree yet." };
    });
    return checkMergeProposals(items, input);
  }

  /** CHG-010, tests only: three fixed ideas, one per lens and type, about the opportunity. */
  async exploreSolutions(input: ExploreInput, options: ProviderCallOptions): Promise<ExplorerIdea[]> {
    failIfAsked(options);
    return checkExplorerIdeas(
      [
        { text: "Borrow how another industry shows what is available before people arrive.", type: "digital", lens: "another-industry", lever: "information", answers: input.quotes.length ? 1 : null, mechanism: "show what is there", differs: "It acts before they look, not when they decide.", riskiest: "Will they look at it before they decide?" },
        { text: "Make the problem impossible by guiding people physically on the spot.", type: "physical", lens: "invert-the-problem", lever: "decision", answers: input.quotes.length ? 1 : null, mechanism: "guide on the spot", differs: "It helps in the moment, without a screen.", riskiest: "Will they follow a guide when they are in a hurry?" },
        { text: "Remove the need to search by reserving a place in advance.", type: "process", lens: "remove-a-constraint", lever: "before", answers: input.quotes.length ? 1 : null, mechanism: "decide in advance", differs: "It prevents the problem instead of solving it later.", riskiest: "Will they plan ahead at all?" },
      ],
      input,
    );
  }

  /**
   * CHG-010, tests only: a template paragraph and story map; a guardrail warning when the
   * solution's text shares a word of four letters or more with a guardrail.
   */
  async describeSolution(input: DescribeInput, options: ProviderCallOptions): Promise<SolutionDraft> {
    failIfAsked(options);
    const words = (t: string) => new Set((t.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !["there", "their", "would", "about", "which"].includes(w)));
    const solution = words(input.solution.text);
    const index = input.guardrails.findIndex((g) => [...words(g)].some((w) => solution.has(w)));
    return checkSolutionDraft(
      {
        howItSolves: `It answers "${input.opportunity}" directly: ${input.solution.text}`,
        steps: ["They notice the need.", "They meet the solution.", "They use it once.", "They get the result they came for."],
        guardrail: index >= 0 ? { index, why: "It touches what the guardrail protects." } : null,
        impact: { level: "High", why: "It meets the pain where users feel it." },
        effort: { level: input.solution.type === "digital" ? "Medium" : "High", why: "It needs building and testing before anyone can use it." },
      },
      input,
    );
  }

  /** CHG-030: core features from the story map, one exclusion, two risks with mitigations. */
  async draftMvp(input: DraftMvpInput, options: ProviderCallOptions): Promise<MvpDraft> {
    failIfAsked(options);
    const features = input.steps.slice(0, 3);
    return checkMvpDraft(
      {
        coreFeatures: features.length > 0 ? features : [input.solution.text],
        exclusions: ["Anything beyond the first use case."],
        risks: [
          { risk: "People do not notice it when they need it.", mitigation: "Watch five people try it before building more." },
          { risk: "It is harder to build than it looks.", mitigation: "Build the riskiest part first as a quick spike." },
        ],
      },
      input,
    );
  }

  /** CHG-011, tests only: one assumption per step, cycling the categories, and the two line checks. */
  async suggestAssumptions(input: SuggestAssumptionsInput, options: ProviderCallOptions): Promise<SuggestAssumptionsResult> {
    failIfAsked(options);
    const cats = ["desirability", "usability", "feasibility", "viability", "ethics"] as const;
    return checkAssumptionSuggestions(
      {
        steps: input.steps.map((s, i) => ({ position: i + 1, suggestions: [{ text: `People will do this step: ${s}`, category: cats[i % cats.length] }], none: null })),
        checks: [
          { text: "This solution solves the opportunity itself, not a nearby problem.", category: "desirability" },
          { text: "Solving the opportunity moves the product goal.", category: "viability" },
        ],
      },
      input,
    );
  }

  /** CHG-011, tests only: three fixed failure reasons in three categories. */
  async preMortem(input: PreMortemInput, options: ProviderCallOptions): Promise<{ text: string; category: AssumptionCategory }[]> {
    failIfAsked(options);
    return checkPreMortem(
      [
        { text: "People never noticed the solution.", category: "usability" },
        { text: "It cost more to run than it brought in.", category: "viability" },
        { text: "People did not care enough to change their habit.", category: "desirability" },
      ],
      input,
    );
  }

  /** CHG-012, tests only: rows sharing a word of five or more letters with the assumption support it. */
  async findEvidence(input: FindEvidenceInput, options: ProviderCallOptions): Promise<FindEvidenceResult> {
    failIfAsked(options);
    const words = new Set(input.assumption.text.toLowerCase().match(/[a-z]{5,}/g) ?? []);
    const picked = input.rows.flatMap((r, i) => ((r.quote.toLowerCase().match(/[a-z]{5,}/g) ?? []).some((w) => words.has(w)) ? [{ position: i + 1, relation: "supports" as const }] : []));
    return checkFindEvidence(picked, input);
  }

  /** CHG-014: each section is its own facts as a list (the same as Start from the facts). */
  async draftIntent(input: DraftIntentInput, options: ProviderCallOptions): Promise<DraftIntentResult> {
    failIfAsked(options);
    return checkDraftIntent(factsAsSections(input), input);
  }

  /** CHG-013b: two fixed ideas worded from the assumption: watch people try, then look at data. */
  async suggestTests(input: SuggestTestsInput, options: ProviderCallOptions): Promise<TestIdea[]> {
    failIfAsked(options);
    const what = input.assumption.text.replace(/\.$/, "");
    return checkSuggestTests([
      {
        type: "prototype",
        plan: `Show a rough version of "${input.solution.text}" and watch whether this holds: ${what}.`,
        participants: "8 people who had this problem in the last month",
        criterion: "At least 5 of 8 act as the assumption expects",
        n: 5,
        m: 8,
      },
      {
        type: "data",
        plan: `Look at the last month of existing data for signs that ${what.charAt(0).toLowerCase()}${what.slice(1)}.`,
        participants: "The last 100 relevant visits",
        criterion: "At least 30 of 100 visits show it",
        n: 30,
        m: 100,
      },
    ]);
  }

  /** CHG-006b: the latest card, played back; an assumption is worded as one. */
  async tellStory(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    failIfAsked(options);
    const last = input.previous.at(-1);
    if (!last) throw new ProviderError("invalid-output", "No cards to tell a story from.");
    return checkStory(`So far: ${playback(last)}.`, input);
  }

  /** CHG-006b: the last three cards, played back in order. */
  /** CHG-020: a template thesis from the confirmed step 3 cards (rejected ones left out). */
  async writeThesis(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    failIfAsked(options);
    const parts = input.previous.filter((p) => p.step === RATIONALE_STEP && !/^\s*no\b/i.test(p.answer));
    if (parts.length === 0) throw new ProviderError("invalid-output", "No confirmed reasons to build a thesis from.");
    // CHG-036: about 25 words: the first confirmed reasons that fit, never every part.
    const lead = "We believe this request will serve the business goal, because";
    let reasons = lowerFirst(parts[0]!.asked).replace(/[.]$/, "");
    for (const p of parts.slice(1, 2)) {
      const next = `${reasons} and ${lowerFirst(p.asked).replace(/[.]$/, "")}`;
      if (wordCount(`${lead} ${next}.`) <= MAX_THESIS_WORDS) reasons = next;
    }
    const words = reasons.split(/\s+/);
    const room = MAX_THESIS_WORDS - wordCount(lead);
    return checkThesis(`${lead} ${words.slice(0, room).join(" ")}.`, input);
  }

  /** CHG-039: judges the story by plain word cues; a follow-up for each part it misses. */
  async judgeStory(input: ProviderInput, options: ProviderCallOptions): Promise<StoryJudgment> {
    failIfAsked(options);
    const told = input.previous.map((p) => p.answer).join(" ").toLowerCase();
    const has = (re: RegExp) => re.test(told);
    const parts = {
      happened: has(/\b(last|yesterday|on (monday|tuesday|wednesday|thursday|friday|saturday|sunday)|this week|the other day)\b/),
      steps: has(/\b(first|then|after that|next)\b/),
      frictions: has(/\b(but|lost|wasted|couldn't|could not|threw|gave up|had to|annoying|hard)\b/),
      alternatives: has(/\b(tried|used to|before|instead)\b/),
    };
    const ask: Record<keyof typeof parts, string> = {
      happened: "When was the last time, and what happened then?",
      steps: "What did you do first? And after that?",
      frictions: "What was the hardest part of that?",
      alternatives: "Had you tried another way before?",
    };
    const followUps = Object.fromEntries(Object.entries(parts).filter(([, covered]) => !covered).map(([part]) => [part, ask[part as keyof typeof parts]]));
    return checkStoryJudgment({ parts, followUps }, input);
  }

  /** CHG-040a: four generic stages, each with excerpts of the user's answers, in the order told. */
  async draftJourney(input: ProviderInput, options: ProviderCallOptions): Promise<JourneyDraft> {
    failIfAsked(options);
    const pieces = storyPieces(storyWords(input.previous)); // a story the user agreed to counts
    if (pieces.length < SIM_STAGES.length) throw new ProviderError("invalid-output", "The story is too short to map.");
    // The pieces spread evenly over the stages, so none is left empty (9 pieces gave 3 stages before).
    const n = SIM_STAGES.length;
    const stages = SIM_STAGES.map((name, i) => ({ name, why: `What happened while ${name.toLowerCase()}.`, facts: pieces.slice(Math.floor((i * pieces.length) / n), Math.floor(((i + 1) * pieces.length) / n)).slice(0, 2) })).filter((st) => st.facts.length > 0);
    return checkJourneyDraft({ stages }, input);
  }

  /** CHG-040a: one opportunity per stage (a pain, a need, a desire, in turn); ticks all but the last, ★ on the second. */
  async draftOpportunities(input: BoardOppsInput, options: ProviderCallOptions): Promise<OppsDraft> {
    failIfAsked(options);
    const stages = input.stages.slice(0, 4);
    const kinds = ["pain", "need", "desire"] as const;
    const wording = { pain: (s: string) => `Things go wrong while ${s}`, need: (s: string) => `Needs to get through ${s} without trouble`, desire: (s: string) => `Would like ${s} to feel easier` };
    const opps = stages.map((st, i) => {
      const kind = kinds[i % kinds.length]!;
      return {
        stage: i + 1,
        kind,
        text: wording[kind](lowerFirst(st.name)),
        why: st.facts[0] ? `They said "${st.facts[0]}".` : "From the story.",
        frequency: i % 2 === 0 ? "Weekly" : "Most days",
        frequencyWhy: "It came up in the story they told.",
        severity: i === 1 ? "High" : "Medium",
        severityWhy: "It got in the way of what they were doing.",
        tick: i < stages.length - 1,
      };
    });
    const top = { opp: Math.min(2, opps.length - 1), covers: [1], why: "Solving it would move the product goal most.", wrongIf: "Other users meet it rarely." };
    return checkOppsDraft({ opps, top: top.opp === 1 ? { ...top, covers: [] } : top }, input);
  }

  /** CHG-042a: a fixed line from the target's words. */
  async howMightWe(input: HmwInput, options: ProviderCallOptions): Promise<string> {
    failIfAsked(options);
    return checkHmw(`How might we help them when ${lowerFirst(input.opportunity).replace(/[.?!]+$/, "")}?`, input);
  }

  /** CHG-046: the paragraphs from the input's own words. */
  async draftIntentMd(input: DraftIntentMdInput, options: ProviderCallOptions): Promise<IntentMdProse> {
    failIfAsked(options);
    const ctx = input.context.map((c) => `${c.label}: ${c.text}`).join(". ");
    return checkIntentMdProse({ howWeGotHere: ctx ? `We started from the request and its context. ${ctx}.` : "We started from the request.", hypothesis: `If people can use ${input.solution}, they will act on ${input.opportunity}.` }, input);
  }

  /** CHG-043: the first candidate of each option. */
  async pickCritical(input: CriticalPickInput, options: ProviderCallOptions): Promise<CriticalPick> {
    failIfAsked(options);
    return checkCriticalPick({ solutions: input.solutions.map((s) => (s.assumptions.length ? { assumptions: [1], why: "It would sink the option if it were wrong." } : { assumptions: [], why: "" })) }, input);
  }

  /**
   * CHG-042b: flags only plain repeats: an idea whose words hold another idea's words is a feature
   * of it; the same words are the same approach. An unplaced idea goes to Decision, answering quote 1.
   */
  async critiqueIdeas(input: CritiqueInput, options: ProviderCallOptions): Promise<Critique> {
    failIfAsked(options);
    const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    const texts = input.ideas.map((i) => norm(i.text));
    const ideas = input.ideas.map((idea, n) => {
      const flags: { kind: "feature-of" | "same-as"; of: number }[] = [];
      texts.forEach((t, m) => {
        if (m === n) return;
        if (t === texts[n]) flags.push({ kind: "same-as", of: m + 1 });
        else if (t.length > 0 && texts[n]!.includes(t)) flags.push({ kind: "feature-of", of: m + 1 });
      });
      return { flags, differs: `It acts ${idea.lever === "before" ? "before the problem" : idea.lever === "information" ? "on what they know" : "in the moment"}.`, dependsOn: [], lever: idea.lever ? null : "decision", answers: idea.lever || input.quotes.length === 0 ? null : 1 };
    });
    return checkCritique({ ideas }, input);
  }

  /** CHG-042a: one per lever when it can, in wall order; then the first ones left. */
  async pickIdeas(input: PickIdeasInput, options: ProviderCallOptions): Promise<IdeasPick> {
    failIfAsked(options);
    const picked: number[] = [];
    for (const lever of ["information", "decision", "before"]) {
      const at = input.ideas.findIndex((i, n) => i.lever === lever && !picked.includes(n + 1));
      if (at >= 0 && picked.length < 3) picked.push(at + 1);
    }
    input.ideas.forEach((_, n) => {
      if (picked.length < Math.min(3, input.ideas.length) && !picked.includes(n + 1)) picked.push(n + 1);
    });
    return checkIdeasPick({ ideas: picked, why: "They act on the problem in different places.", wrongIf: "One of them does not answer the target's moment." }, input);
  }

  /** CHG-041: the moment chosen first by most users, then with most users, then the first. */
  async pickMoment(input: MomentPickInput, options: ProviderCallOptions): Promise<MomentPick> {
    failIfAsked(options);
    let best = 0;
    input.moments.forEach((m, i) => {
      const b = input.moments[best]!;
      if (m.topFor > b.topFor || (m.topFor === b.topFor && m.users > b.users)) best = i;
    });
    return checkMomentPick({ moment: best + 1, why: "Most users chose one of its opportunities first.", wrongIf: "The next interviews put another moment first." }, input);
  }

  /** CHG-040b: the one chosen first by most users, then told by most, then the first. */
  async pickOpportunity(input: PickInput, options: ProviderCallOptions): Promise<OpportunityPick> {
    failIfAsked(options);
    let best = 0;
    input.opps.forEach((o, i) => {
      const b = input.opps[best]!;
      if (o.topFor > b.topFor || (o.topFor === b.topFor && o.users > b.users)) best = i;
    });
    // CHG-051: levels by fixed rules from the data shown; "none" where a column has no data.
    const cell = (level: string, why: string) => ({ level, why });
    const levels = input.opps.map((o, i) => ({
      opp: i + 1,
      size: o.users * 2 > o.of || o.topFor > 0 ? cell("High", "Most of the users heard told it.") : cell("Low", "Few of the users heard told it."),
      customer: o.factors?.customer.length ? cell(/High/.test(o.factors.customer.join(" ")) ? "High" : "Medium", "From the severity the users gave.") : cell("none", ""),
      market: o.factors?.market.length ? cell("Medium", "They have a workaround today.") : cell("none", ""),
      company: input.company?.length ? cell("Medium", "It serves the product goal.") : cell("none", ""),
    }));
    return checkPick({ opp: best + 1, why: "Most users chose it first and told it.", wrongIf: "The next interviews tell another one more often.", ...(input.opps.some((o) => o.factors) ? { levels } : {}) }, input);
  }

  /** CHG-040a: product words make a solution; want or wish a desire; need a need; anything else a pain. */
  async classifyOpportunity(input: ClassifyInput, options: ProviderCallOptions): Promise<Classification> {
    failIfAsked(options);
    const t = input.text.toLowerCase();
    if (SOLUTION_WORDS.test(t)) return checkClassification({ kind: "solution", why: "It names a product or a feature, not what the user needs." });
    if (/\b(want|wants|wish|wishes|would like|love to)\b/.test(t)) return checkClassification({ kind: "desire", why: "Something they would like." });
    if (/\b(need|needs|has to|have to|must)\b/.test(t)) return checkClassification({ kind: "need", why: "Something they need to get done." });
    return checkClassification({ kind: "pain", why: "A friction they lived." });
  }

  async summarizeBlockA(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    failIfAsked(options);
    if (input.previous.length === 0) throw new ProviderError("invalid-output", "No cards to sum up.");
    const lines = input.previous.slice(-3).map((p) => `${playback(p)}.`);
    return checkSummary(`In short: ${lines.join(" ")} What is still open will come from the users.`, input);
  }
}

/** CHG-040a: the simulated journey's stages. */
const SIM_STAGES = ["Getting started", "Doing it", "Running into trouble", "Afterwards"];

/** CHG-040a: the user's answers cut into short pieces (clauses, at most ten words), in order. */
function storyPieces(answers: readonly string[]): string[] {
  const pieces: string[] = [];
  for (const a of answers) {
    for (const clause of a.split(/[.!?;,:]+|\s(?:and then|then|and|but)\s/i)) {
      const words = clause.trim().split(/\s+/).filter((w) => w);
      if (words.length >= 2) pieces.push(words.slice(0, 10).join(" "));
    }
  }
  return pieces;
}

function playback(card: ProviderInput["previous"][number]): string {
  return `"${excerpt(card.answer)}"`;
}

function failIfAsked(options: ProviderCallOptions): void {
  if (options.simulatedMode === "fail") throw new ProviderError("unavailable", "Simulated provider failure (Settings → simulated mode).");
  if (options.simulatedMode === "timeout") throw new ProviderError("timeout", "Simulated provider timeout (Settings → simulated mode).");
}

/**
 * CHG-006a: one template proposal per Block A step (none in Evidence today), then the
 * step's three template questions. The paragraph follows the latest card: an answer is
 * stated as said, an assumption is worded as one. Nothing outside the session is named.
 */
export function simulatedGuideStep(input: ProviderInput): GuideStep {
  if (input.step.id === CLARIFY_STEP) return simulatedClarify(input);
  if (input.step.id === MISSION_STEP) return simulatedMission(input);
  if (input.step.id === BUSINESS_GOAL_STEP) return simulatedBusinessGoal(input);
  if (input.step.id === RATIONALE_STEP) return simulatedRationale(input);
  if (input.step.id === QUESTIONS_ONLY_STEP) return simulatedEvidence(input);
  if (input.step.id === USER_TYPES_STEP) return simulatedUserTypes(input);
  if (input.step.id === ECOSYSTEM_STEP) return simulatedEcosystem(input);
  if (input.step.id === TARGET_STEP) return simulatedTarget(input);
  if (input.step.id === PERSONA_STEP) return simulatedPersona();
  if (input.step.id === JOURNEY_STEP) return simulatedJourney();
  if (input.step.id === PAINS_STEP) return simulatedPains(input);
  if (input.step.id === PRIORITIZE_STEP) return simulatedPrioritize(input);
  const questions = TEMPLATES[input.step.id]?.();
  if (!questions) throw new ProviderError("invalid-output", `No simulated options for step ${input.step.id}`);
  const say = `${leadFrom(input)} Now let's look at ${input.step.name.toLowerCase()}. Here are a few ways to see it.`;
  const proposal = PROPOSALS[input.step.id];
  const opts: GuideOption[] = [
    ...(proposal && input.step.id !== QUESTIONS_ONLY_STEP ? [{ kind: "proposal" as const, text: proposal, why: "This is how this kind of request usually starts." }] : []),
    ...questions.map((text) => ({ kind: "question" as const, text, why: null })),
  ];
  return { say, options: opts };
}

/**
 * CHG-016: two question/fallback pairs on different axes (what it is; new or part of something,
 * CHG-036), then the closing question on what "done" means. Generic: nothing outside the trigger
 * is named. CHG-044: the second round, two new pairs on other axes (the company's role, a
 * constraint), with no closing question.
 */
function simulatedClarify(input: ProviderInput): GuideStep {
  if (input.clarifyRound === 2) {
    return {
      say: "With that settled, two more things change what we build.",
      options: [
        { kind: "question", text: "Would you build it yourselves, or work with a partner who builds it?", why: null },
        { kind: "proposal", text: "I'm assuming you build it with a partner.", why: "That is the usual way into a field a company does not work in yet." },
        { kind: "question", text: "Does it have to work with the tools in use today, or can it stand alone?", why: null },
        { kind: "proposal", text: "I'm assuming it stands alone at first.", why: "Fewer links make a first version simpler." },
      ],
    };
  }
  return {
    say: "Before we get into it, two things in this request could send us in different directions: what exactly we would build, and whether it stands on its own.",
    options: [
      { kind: "question", text: "Do you mean something physical, a digital service, or both?", why: null },
      { kind: "proposal", text: "I'm assuming it's both, starting with the physical side.", why: "That is how this kind of request usually starts." },
      { kind: "question", text: "Is it a new product of its own, or something added to what people already have?", why: null },
      { kind: "proposal", text: "I'm assuming it's a new product of its own.", why: "The request names it as something to design, not a change to something else." },
      { kind: "question", text: "What do you need on the table to call this done: a business case, a prototype or a clear recommendation?", why: null },
    ],
  };
}

/** The paragraph's opening follows the latest card: an answer as said, an assumption as one. */
function leadFrom(input: ProviderInput): string {
  const last = input.previous.at(-1);
  if (!last) return "Before we go further, I'd like to understand what you have in mind.";
  return `You said "${excerpt(last.answer)}".`;
}

/** CHG-025: four candidate groups that differ by what they try to do, then who matters most. */
function simulatedUserTypes(input: ProviderInput): GuideStep {
  return {
    say: `${leadFrom(input)} Different people touch this, and their needs differ by what they are trying to do, so one group comes first.`,
    options: [
      { kind: "proposal", text: "People who use it often and know it well.", why: "Frequent users care most about speed." },
      { kind: "proposal", text: "People trying it for the first time.", why: "Newcomers need to understand it before they trust it." },
      { kind: "proposal", text: "People who run it or look after it.", why: "They care about keeping it working, not about using it." },
      { kind: "proposal", text: "People who use it only when something goes wrong.", why: "Their stakes are high and their patience is short." },
      { kind: "question", text: "Which of these groups matters most to you right now?", why: null },
    ],
  };
}

/** CHG-033: the five criteria lines, the same generic words on every option (nothing outside the trigger is named). */
const CRITERIA = { goal: "Moves the goal directly.", size: "Many of them.", whyUs: "Builds on what the company does.", strength: "Felt often.", learnSoon: "Easy to find this week." };
const PICK = { pick: "model" as const, wrongIf: "They do not feel this as a problem." };
const RUNNER_UP = { pick: "runner-up" as const };

/** CHG-033: three ecosystem players with their criteria, a pick and a runner-up, then which one to serve first. Generic: nothing outside the trigger is named. */
function simulatedEcosystem(input: ProviderInput): GuideStep {
  return {
    say: `${leadFrom(input)} Several players touch this, and we need to serve one first.`,
    options: [
      { kind: "proposal", text: "The people who use it day to day.", why: "If they don't love it, nothing else matters.", meta: { criteria: CRITERIA, ...PICK } },
      { kind: "proposal", text: "The businesses that sell or supply it.", why: "They decide what reaches people.", meta: { criteria: { ...CRITERIA, size: "Fewer of them, each larger." }, ...RUNNER_UP } },
      { kind: "proposal", text: "The partners who build on it.", why: "They extend what it can do.", meta: { criteria: { ...CRITERIA, size: "A handful." } } },
      { kind: "question", text: "Which of these players should we serve first?", why: null },
    ],
  };
}

/** CHG-029: two dimensions that change needs (how often, how much is at stake), a 2×2 grid, then which cell to target. */
function simulatedTarget(input: ProviderInput): GuideStep {
  const cell = (often: string, stakes: string) => ({ primary: { dimension: "How often it happens", segment: often }, secondary: { dimension: "What is at stake", segment: stakes } });
  return {
    say: `${leadFrom(input)} Needs change with how often it happens and how much is at stake, so let's cut on those two.`,
    options: [
      { kind: "proposal", text: "Frequent, high-stakes users.", why: "Most pain and most at stake.", meta: { cell: cell("Often", "High stakes"), criteria: CRITERIA, ...PICK } },
      { kind: "proposal", text: "Frequent, low-stakes users.", why: "Some friction, low stakes.", meta: { cell: cell("Often", "Low stakes"), criteria: CRITERIA, ...RUNNER_UP } },
      { kind: "proposal", text: "Occasional, high-stakes users.", why: "Rare but costly when it happens.", meta: { cell: cell("Now and then", "High stakes"), criteria: CRITERIA } },
      { kind: "proposal", text: "Occasional, low-stakes users.", why: "Low need.", meta: { cell: cell("Now and then", "Low stakes"), criteria: CRITERIA } },
      { kind: "question", text: "Which of these segments should we target first?", why: null },
    ],
  };
}

/** CHG-039: the story interview: "Tell me about the last time…", then three first-person stories with their four parts. */
function simulatedPersona(): GuideStep {
  const story = (text: string, why: string, parts: { happened: string; steps: string; frictions: string; alternatives: string }) => ({ kind: "proposal" as const, text, why, meta: { parts } });
  return {
    say: "Let's start with a real moment from your week.",
    options: [
      { kind: "question", text: "Tell me about the last time this happened to you: what was going on?", why: null },
      story(
        "Last Thursday I got home tired and had to sort it out on my own. I checked what I had, then tried the usual way, but it took twice as long as planned. In the end I gave up and did something quicker. We once tried a list, but nobody kept it up.",
        "A busy evening, handled alone.",
        { happened: "Last Thursday I got home tired", steps: "I checked what I had, then tried the usual way", frictions: "it took twice as long as planned", alternatives: "We once tried a list, but nobody kept it up" },
      ),
      story(
        "On Saturday my partner and I did the same job without knowing it. Each of us did it our own way, one with a note on the phone and one from memory. That evening we found it done twice and had to undo part of it. We had tried a shared app, but only one of us used it.",
        "Shared work, nobody sees the whole.",
        { happened: "On Saturday my partner and I did the same job", steps: "one with a note on the phone and one from memory", frictions: "had to undo part of it", alternatives: "We had tried a shared app, but only one of us used it" },
      ),
      story(
        "After the weekend I left it for later and forgot about it. On Wednesday I started again from scratch, step by step, because I didn't remember what was done. By Friday it had gone wrong and I lost the work. I used to write it down, but stopped.",
        "Something left for later and lost.",
        { happened: "After the weekend I left it for later", steps: "On Wednesday I started again from scratch, step by step", frictions: "By Friday it had gone wrong and I lost the work", alternatives: "I used to write it down, but stopped" },
      ),
    ],
  };
}

/** CHG-029: the open question, then four journey stages. */
function simulatedJourney(): GuideStep {
  return {
    say: "Walk me through it from start to end.",
    options: [
      { kind: "question", text: "Can you walk me through the last time you did this, from start to end?", why: null },
      { kind: "proposal", text: "Plan", why: "Decide what is needed." },
      { kind: "proposal", text: "Get it", why: "Buy or fetch it." },
      { kind: "proposal", text: "Use it", why: "Put it to use day to day." },
      { kind: "proposal", text: "Wrap up", why: "Deal with what is left." },
    ],
  };
}

/** CHG-029: the open question, then one pain per stage the user kept (at least three). */
function simulatedPains(input: ProviderInput): GuideStep {
  const stages = input.previous.filter((p) => p.step === JOURNEY_STEP && p.kind === "proposal").map((p) => p.asked);
  const picks = [...stages, ...stages, ...stages].slice(0, Math.max(3, Math.min(stages.length, 10)));
  return {
    say: "Let's look at what got in the way.",
    options: [
      { kind: "question", text: "What was hard or went wrong at each of these moments?", why: null },
      ...picks.map((stage, i) => ({ kind: "proposal" as const, text: `At "${stage}", something got in the way${i >= stages.length ? ` (${i + 1})` : ""}.`, why: "This is where friction usually shows.", meta: { stage } })),
    ],
  };
}

/** CHG-029: one row per pain the user kept, the first as the top pain covering the others, then the question. */
function simulatedPrioritize(input: ProviderInput): GuideStep {
  const pains = input.previous.filter((p) => p.step === PAINS_STEP && p.kind === "proposal" && p.meta?.letter);
  const letters = pains.map((p) => p.meta!.letter!);
  return {
    say: "Let's see which of these matters most.",
    options: [
      ...pains.map((p) => ({ kind: "proposal" as const, text: excerpt(p.asked), why: "How often and how much it hurts, as a first guess.", meta: { letter: p.meta!.letter!, frequency: "Weekly", severity: "Medium" } })),
      { kind: "proposal", text: `Top pain: ${letters[0]}`, why: "It comes first in the journey and the others follow from it.", meta: { top: true, letter: letters[0]!, covers: letters.slice(1) } },
      { kind: "question", text: "Which of these happens most, and which hurts most?", why: null },
    ],
  };
}

/** CHG-031: short questions on what backs the claims, each with its claim label. */
function simulatedEvidence(input: ProviderInput): GuideStep {
  return {
    say: `${leadFrom(input)} Some of what we said rests on data and some on belief, so let's check.`,
    options: [
      { kind: "question", text: "What data do we have today about this?", why: null, meta: { claim: "the problem itself" } },
      { kind: "question", text: "Has anyone measured how often this happens?", why: null, meta: { claim: "how often it happens" } },
    ],
  };
}

/** CHG-020: the four Rationale parts, in order; "why us" is a question when the company is unknown. */
function simulatedRationale(input: ProviderInput): GuideStep {
  return {
    say: `${leadFrom(input)} Here is the line of argument from the goal to the request, part by part.`,
    options: [
      { kind: "proposal", text: "It matters because people struggle with this today.", why: "Requests usually start from a real difficulty.", part: "people" },
      { kind: "proposal", text: "Now is the time because something has changed for the people involved.", why: "A change in habits or tools often opens the door.", part: "now" },
      { kind: "proposal", text: "What exists today does the basics but leaves this part unsolved.", why: "If it were solved, nobody would ask for it.", part: "gap" },
      { kind: "question", text: "What can you do here that others can't?", why: null, part: "us" },
      { kind: "proposal", text: "I'm assuming you know these people better than anyone else does.", why: "A company usually starts where it already knows its customers.", part: "us" },
    ],
  };
}

/** CHG-019: two goals to pick one from, then a guardrail, then the money or timing question. */
function simulatedBusinessGoal(input: ProviderInput): GuideStep {
  return {
    say: `${leadFrom(input)} A company can gain from this in different ways, so let's pick the one that matters most.`,
    options: [
      { kind: "proposal", text: "Success means people come back, not a one-off spike.", why: "Repeat use is what usually keeps a product alive." },
      { kind: "proposal", text: "Success means it brings in new customers.", why: "Some products exist to open the door to new people." },
      { kind: "proposal", text: "Guardrail: it must never put the trust people have in the company at risk.", why: "Trust is slow to win and quick to lose." },
      { kind: "question", text: "Does it need to make money from day one, or is it fine if it pays off later?", why: null },
    ],
  };
}

/** CHG-017: one opening question, then missions to pick from when they have none. Nothing outside the session is named. */
function simulatedMission(input: ProviderInput): GuideStep {
  return {
    say: `${leadFrom(input)} Before we look at goals, I'd like to know what the company is for, because that frames everything that follows.`,
    options: [
      { kind: "question", text: "What is the mission, in your own words?", why: null },
      { kind: "proposal", text: "This should serve what the company already stands for.", why: "A new product usually extends what the company is known for." },
      { kind: "proposal", text: "This opens something new for the company.", why: "Some requests exist to move into a new space." },
    ],
  };
}

/**
 * CHG-007: step 12 from the user's own answers. Each statement quotes the start of an answer
 * exactly; tags rotate pain, need, desire; an answer that names an app or tool also gives an idea.
 */
export function simulatedOpportunities(input: ProviderInput): GuideStep {
  const answers = input.previous.map((p, i) => ({ position: i + 1, answer: p.answer.trim() })).filter((a) => a.answer);
  if (answers.length === 0) throw new ProviderError("invalid-output", "No answers to build opportunities from.");
  const tags = ["pain", "need", "desire"] as const;
  const picks = answers.slice(-3);
  if (picks.length === 1) picks.push(picks[0]!);
  const options: GuideOption[] = picks.map((a, i) => {
    const quote = exactStart(a.answer);
    return {
      kind: "proposal",
      text: `${["It got in my way that", "I needed something when", "I would have liked better when"][i]} ${quote}`,
      why: "This is what they told about that moment.",
      tag: tags[i]!,
      quote,
      sources: [a.position],
    };
  });
  const wish = answers.find((a) => /\b(app|website|tool)\b/i.test(a.answer));
  if (wish) options.push({ kind: "proposal", text: `I wished for this: ${exactStart(wish.answer)}`, why: "They named a solution.", tag: "idea", quote: exactStart(wish.answer), sources: [wish.position] });
  options.push({ kind: "question", text: "Which of these matters most to you?", why: null });
  return { say: `Let me play your story back: ${excerpt(answers.at(-1)!.answer)}. Here is what I heard.`, options };
}

/** The first words of an answer, copied exactly (a substring), so the quote check passes. */
function exactStart(answer: string, words = 6): string {
  const match = answer.match(new RegExp(`^(\\S+(\\s+\\S+){0,${words - 1}})`));
  return (match?.[1] ?? answer).replace(/[.,;:!?]+$/, "");
}

const PROPOSALS: Record<number, string> = {
  1: "This should serve what the company already stands for.",
  2: "Success means people come back, not a one-off spike.",
  3: "This matters now because something changed for the people involved.",
  5: "Help the people involved get what they came for, so that they come back.",
  6: "The people who use this most often have different needs from occasional ones.",
  7: "The hardest moment is the first time people try it.",
  8: "Start with the simplest change that tests the idea.",
};

export function simulatedQuestions(input: ProviderInput): string[] {
  const base = TEMPLATES[input.step.id]?.();
  if (!base) throw new ProviderError("invalid-output", `No simulated questions for step ${input.step.id}`);
  const last = input.previous.at(-1);
  if (!last) return base;
  // Build on the latest answer, reusing the interviewee's own words.
  return [base[0]!, base[1]!, `You said "${excerpt(last.answer)}". Can you tell me more about that?`];
}

/**
 * CHG-005: a playback of the latest answer in this step's block, so it never brings in
 * anything the person did not say (and never block A answers into block B). None without one.
 */
export function simulatedHypothesis(input: ProviderInput): string | null {
  const blockOf = (step: number) => stepDef(step).block;
  const last = input.previous.filter((p) => blockOf(p.step) === input.block).at(-1);
  return last ? `Correct me if I'm wrong: "${excerpt(last.answer)}". Did I get that right?` : null;
}

function excerpt(answer: string, words = 8): string {
  const parts = answer.trim().replace(/\s+/g, " ").split(" ");
  const cut = parts.slice(0, words).join(" ").replace(/[.,;:!?]+$/, "");
  return parts.length > words ? `${cut}…` : cut;
}

const TEMPLATES: Record<number, () => string[]> = {
  0: () => [
    "When you talk about this, what exactly do you have in mind?",
    "Where did this request come from?",
    "For which place or situation is it meant?",
  ],
  1: () => [
    "What is the company's mission?",
    "Is this part of a bigger family of products? What is that family trying to achieve?",
    "If this works, what would it do for the people who use it, in one sentence?",
  ],
  2: () => [
    "Does it need to make money from day one, or is it fine if it pays off later?",
    "How will you know it was worth it?",
    "Is there anything this must never do or put at risk?",
  ],
  3: () => [
    "Why is this coming up now? What changed?",
    "What exists today for this, and what does it miss?",
    "Why hasn't anyone solved it yet?",
  ],
  4: () => [
    "What data do we have today about this?",
    "Of what you've told me, what has been measured and what is a belief?",
    "When did you last look at numbers about this, and what did they show?",
  ],
  5: () => [
    "If this works, what will people do differently from today?",
    "How would you notice it's working?",
    "Which behavior would you track first?",
  ],
  6: () => [
    "Who would be affected by this?",
    "What makes their needs different from each other?",
    "Which of them matters most to you right now, and why?",
  ],
  7: () => [
    "Where do you think people struggle most today?",
    "What makes you think so? Have you seen it happen?",
    "How badly does it get in their way when it happens?",
  ],
  8: () => [
    "Do you already have a solution in mind?",
    "What problem would it solve, and for whom?",
    "What would make it fail?",
  ],
  9: () => [
    "Tell me about the last time this came up for you. What was your goal that day?",
    "What happened just before that?",
    "When was the time before that?",
  ],
  10: () => [
    "Walk me through that day. What happened first?",
    "At that moment, what did you need to know that you didn't?",
    "What did it cost you that day?",
  ],
  11: () => [
    "When that happened, what did you do instead?",
    "What do you use today to get around it?",
    "When you do that, what are you trying to avoid?",
  ],
};

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
