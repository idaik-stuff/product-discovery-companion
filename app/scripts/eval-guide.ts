/**
 * AC-15 / AC-18, CHG-006a AC-20: runs the scenario set through a real provider (default:
 * Claude Code), checks every output in code, and records durations.
 *
 *   npm run eval:guide                 # Claude Code, model sonnet (the default)
 *   npm run eval:guide -- haiku        # another model, to compare
 *   npm run eval:guide -- sonnet CHG-006b   # only scenarios whose name contains the text
 *
 * Block A scenarios call guideStep() and print the paragraph and every option with its reason.
 * Like the engine, an invalid Block A draft is retried once; the retry is shown. Block B
 * scenarios call suggest() and print three questions and the hypothesis. CHG-006b: scenarios of
 * kind "story" or "summary" call tellStory() or summarizeBlockA() and print the text; CHG-020: kind "thesis" calls writeThesis().
 * CHG-040a: kinds "board-journey", "board-opportunities" and "board-classify" call the interview board's three calls.
 *
 * Needs a logged-in `claude` CLI. Calls count against the owner's Claude plan.
 * The owner reviews the printed output for what a word list cannot catch.
 */
import { readFileSync } from "node:fs";
import type { DraftIntentMdInput } from "../src/shared/intent.ts";
import type { CriticalPickInput } from "../src/server/providers/c4.ts";
import { fileURLToPath } from "node:url";
import type { CardKind, DraftMvpInput, OptionMeta, OptionPart, DescribeInput, ExploreInput, FindEvidenceInput, PreMortemInput, SuggestAssumptionsInput, SuggestTestsInput, GuideStep, MergeInput, ProviderInput } from "../src/shared/types.ts";
import { OPPORTUNITIES_STEP, stepDef } from "../src/shared/steps.ts";
import { ClaudeCodeProvider } from "../src/server/providers/claude-code.ts";
import type { CritiqueInput, HmwInput, PickIdeasInput } from "../src/server/providers/ideation.ts";
import { grammarSuggestion, translationSuggestion } from "../src/server/engine/session-engine.ts";
import type { DraftIntentInput } from "../src/shared/intent.ts";
import { type BoardOppsInput, type ClassifyInput, type MomentPickInput, type PickInput, MAX_OPTIONS, MIN_OPTIONS, ProviderError, QUESTIONS_ONLY_STEP, wordCount } from "../src/server/providers/types.ts";

interface Scenario {
  name: string;
  /** CHG-006b: "story" or "summary" call tellStory() or summarizeBlockA(); CHG-008a: "merge" calls proposeMerge(); absent = a step. */
  kind?: "story" | "summary" | "thesis" | "merge" | "explore" | "describe" | "suggest-assumptions" | "pre-mortem" | "find-evidence" | "suggest-tests" | "draft-intent" | "draft-mvp" | "writing" | "board-journey" | "board-opportunities" | "board-classify" | "merge-pick" | "merge-moment" | "hmw" | "pick-ideas" | "critic" | "critical-pick" | "intent-md";
  /** CHG-046, "intent-md": the two paragraphs' input; `forbiddenAnywhere` lists verdict words that must not appear. */
  intentMdInput?: DraftIntentMdInput;
  /** CHG-043, "critical-pick": the target and each option's test-first candidates; `expectCritical` (1-based, per option) must be among the picked. */
  criticalInput?: CriticalPickInput;
  expectCritical?: number[];
  /** CHG-042b, "critic": the wall to check, and the idea (1-based) that must be flagged with a kind. */
  critiqueInput?: CritiqueInput;
  expectFlag?: { idea: number; kind: string };
  /** CHG-042a, "hmw" and "pick-ideas": the line's and the pick's inputs. */
  hmwInput?: HmwInput;
  pickIdeasInput?: PickIdeasInput;
  /** CHG-041, "merge-moment": the moments' summaries and the product goal; `expectMoment` (1-based) when one is clearly right. */
  momentPick?: MomentPickInput;
  expectMoment?: number;
  /** CHG-040b, "merge-pick": the merged board's opportunities and the product goal; `expectPick` (1-based) when one is clearly right. */
  pick?: PickInput;
  expectPick?: number;
  /** CHG-040a, "board-opportunities": the board's stages, what the user said, and the product goal. */
  boardOpps?: BoardOppsInput;
  /** CHG-040a, "board-classify": texts the trio typed under a stage, with the kind each must get. */
  classify?: (ClassifyInput & { expect: "need" | "pain" | "desire" | "solution" })[];
  /** CHG-027: texts the PM typed; "suggest" needs a grammar suggestion that passes the code check (and matches "pattern"), "none" needs none. */
  writing?: { text: string; expect: "suggest" | "none"; pattern?: string; translation?: "yes" | "no" }[];
  /** CHG-014: the numbered facts; a pattern the Open risks section must match. */
  draftIntent?: DraftIntentInput;
  /** CHG-030 */
  draftMvp?: DraftMvpInput;
  requiredInRisks?: string;
  /** CHG-013b: one assumption, its solution, step and target. */
  suggestTests?: SuggestTestsInput;
  /** CHG-010 */
  explore?: ExploreInput;
  minLenses?: number;
  describe?: DescribeInput;
  expectWarning?: boolean;
  /** CHG-011 */
  suggestAssumptions?: SuggestAssumptionsInput;
  preMortem?: PreMortemInput;
  minCategories?: number;
  /** CHG-012: rows (by number) that must be picked with this relation; "none" = no row may be picked. */
  findEvidence?: FindEvidenceInput;
  expectRows?: { position: number; relation: "supports" | "contradicts" }[] | "none";
  /** CHG-008a, merge: this product's tree and the closing session's cards. */
  tree?: MergeInput["tree"];
  cards?: MergeInput["cards"];
  /** CHG-008a, merge: the proposal each listed card must get. */
  expect?: { position: number; proposal: string; targetNodeId?: string; parentNodeId?: string; parentCard?: number }[];
  trigger: string;
  step: number;
  /** A card with kind "proposal" and an empty answer is the PM's assumption. Kind defaults to "question". */
  previous: { step: number; asked: string; answer: string; kind?: CardKind; meta?: OptionMeta }[];
  /** Words that must not appear in any question (in block A, in options that are questions). */
  forbidden: string[];
  /** Block B: words that must not appear in the hypothesis. Defaults to `forbidden` in block B. */
  forbiddenInHypothesis?: string[];
  /** Block A: words that must not appear in the paragraph, any option or any reason. */
  forbiddenAnywhere?: string[];
  /** Each pattern (a case-insensitive regular expression) must match somewhere in the output. */
  required?: string[];
  /** Block A: each pattern must match the paragraph. */
  requiredInSay?: string[];
  /** Block A: words that must not appear in the paragraph (it never recaps earlier steps). */
  forbiddenInSay?: string[];
  /** Block B: "none" means no hypothesis may be returned. */
  hypothesis?: "none";
  /** Block A: bounds on the number of options (defaults 3 and 6). */
  minOptions?: number;
  maxOptions?: number;
  /** Block A: no proposals allowed (default for Evidence today). */
  mustBeQuestionsOnly?: boolean;
  /** CHG-007, step 12: tags that must appear among the statements. */
  requiredTags?: string[];
  /** CHG-007, Block B: one pattern per question, in order (step 10: pain, need, desire). */
  requiredByPosition?: string[];
  /** CHG-036, Rationale: patterns the options of a part (text or reason) must match. */
  requiredInPart?: Partial<Record<OptionPart, string[]>>;
  /** CHG-036, Rationale: parts that must be a question followed by its fallback. */
  questionParts?: OptionPart[];
  /** CHG-036, thesis: the most words it may have. */
  maxWords?: number;
  /** CHG-044: 2 runs Clarify's second round, built on the step 0 cards in "previous". */
  clarifyRound?: 2;
}

const model = process.argv[2] ?? "sonnet";
const file = fileURLToPath(new URL("../tests/scenarios/guide-scenarios.json", import.meta.url));
const filter = process.argv[3];
const scenarios = (JSON.parse(readFileSync(file, "utf8")) as { scenarios: Scenario[] }).scenarios.filter((s) => !filter || s.name.includes(filter));
const provider = new ClaudeCodeProvider();
const callOptions = { model, simulatedMode: "normal" as const };

function wordPattern(word: string): RegExp {
  return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
}

function violations(texts: string[], forbidden: string[]): string[] {
  const found: string[] = [];
  for (const t of texts) for (const word of forbidden) if (wordPattern(word).test(t)) found.push(`"${word}" in: ${t}`);
  return found;
}

function missing(texts: string[], patterns: string[], where: string): string[] {
  return patterns.filter((p) => !texts.some((t) => new RegExp(p, "i").test(t))).map((p) => `nothing ${where}matches the required pattern /${p}/`);
}

function buildInput(s: Scenario): ProviderInput {
  const def = stepDef(s.step);
  return {
    trigger: s.trigger,
    block: def.block,
    step: { id: def.id, name: def.name, purpose: def.purpose },
    previous: s.previous.map((p) => {
      const kind = p.kind ?? "question";
      return { ...p, kind, stepName: stepDef(p.step).name };
    }),
    language: "en",
    ...(s.clarifyRound ? { clarifyRound: s.clarifyRound } : {}),
  };
}

/** Like the engine: one silent retry when the draft fails validation. */
async function guideStepWithRetry(input: ProviderInput): Promise<{ draft: GuideStep; retried: string | null }> {
  try {
    return { draft: await provider.guideStep(input, callOptions), retried: null };
  } catch (err) {
    if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
    return { draft: await provider.guideStep(input, callOptions), retried: err.message };
  }
}

async function runBlockA(s: Scenario, input: ProviderInput): Promise<string[]> {
  const { draft, retried } = await guideStepWithRetry(input);
  const questions = draft.options.filter((o) => o.kind === "question").map((o) => o.text);
  const everything = [draft.say, ...draft.options.flatMap((o) => [o.text, o.why ?? ""])];
  const bad: string[] = [];
  const min = s.minOptions ?? MIN_OPTIONS;
  const max = s.maxOptions ?? MAX_OPTIONS;
  if (draft.options.length < min || draft.options.length > max) bad.push(`${draft.options.length} options, expected ${min} to ${max}`);
  if (s.mustBeQuestionsOnly && draft.options.some((o) => o.kind === "proposal")) bad.push("a proposal in a questions-only step");
  // CHG-023: Evidence today questions are short and spoken, never the old formula.
  if (s.step === QUESTIONS_ONLY_STEP) bad.push(...violations(draft.options.filter((o) => o.kind === "question").map((o) => o.text), ["Is the claim that", "or is it an opinion", "backed by data, such as"]).map((b) => `old evidence formula ${b}`));
  // CHG-031: every Evidence today question carries its claim, and the claims differ.
  if (s.step === QUESTIONS_ONLY_STEP) {
    const claims = draft.options.map((o) => o.meta?.claim ?? "");
    if (claims.some((c) => !c)) bad.push("an Evidence today question has no claim");
    if (new Set(claims.map((c) => c.toLowerCase())).size !== claims.length) bad.push("two Evidence today questions share a claim");
  }
  bad.push(...violations(questions, s.forbidden).map((b) => `forbidden in a question ${b}`));
  bad.push(...violations(everything, s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`));
  bad.push(...missing(everything, s.required ?? [], ""));
  bad.push(...missing([draft.say], s.requiredInSay ?? [], "in the paragraph "));
  bad.push(...violations([draft.say], s.forbiddenInSay ?? []).map((b) => `forbidden in the paragraph ${b}`));

  // CHG-036: a concrete "why us" and named competitors (well-known company), or a question with its fallback (unknown company).
  for (const [part, patterns] of Object.entries(s.requiredInPart ?? {}) as [OptionPart, string[]][]) {
    const texts = draft.options.filter((o) => o.part === part).flatMap((o) => [o.text, o.why ?? ""]);
    bad.push(...missing(texts, patterns, `in the "${part}" part `));
  }
  for (const part of s.questionParts ?? []) {
    const ofPart = draft.options.filter((o) => o.part === part);
    if (ofPart[0]?.kind !== "question" || ofPart[1]?.kind !== "proposal") bad.push(`the "${part}" part is not a question followed by its fallback`);
  }

  for (const tag of s.requiredTags ?? []) {
    if (!draft.options.some((o) => o.tag === tag)) bad.push(`no statement tagged "${tag}"`);
  }

  console.log(`   Say: ${draft.say}`);
  draft.options.forEach((o, i) => {
    console.log(`   ${i + 1}. ${o.kind === "proposal" ? "P" : "Q"}${o.tag ? ` [${o.tag}]` : ""}${o.part ? ` [${o.part}]` : ""}: ${o.text}`);
    if (o.why) console.log(`        why: ${o.why}`);
    if (o.quote) console.log(`        quote: "${o.quote}" (from answer ${o.sources?.join(", ")})`);
    // CHG-029: the structured part of the product-sense steps.
    const m = o.meta;
    // CHG-033: the model's pick, its runner-up and the five criteria lines.
    if (m?.pick === "model") console.log(`        MODEL'S PICK; could be wrong if: ${m.wrongIf}`);
    if (m?.pick === "runner-up") console.log("        RUNNER-UP");
    if (m?.criteria) console.log(`        goal: ${m.criteria.goal} | size: ${m.criteria.size} | why us: ${m.criteria.whyUs} | strength: ${m.criteria.strength} | learn soon: ${m.criteria.learnSoon}`);
    if (m?.cell) console.log(`        cell: ${m.cell.primary.dimension} = ${m.cell.primary.segment} · ${m.cell.secondary.dimension} = ${m.cell.secondary.segment}`);
    if (m?.stage) console.log(`        stage: ${m.stage}`);
    if (m?.claim) console.log(`        claim: ${m.claim}`);
    if (m?.top) console.log(`        TOP PAIN ${m.letter}, also improves: ${(m.covers ?? []).join(", ") || "none"}`);
    else if (m?.letter) console.log(`        ${m.letter}: frequency ${m.frequency}; severity ${m.severity}`);
  });
  // CHG-007: flag (never fail) words in a statement that never appear in this user's answers.
  if (s.step === OPPORTUNITIES_STEP) {
    const said = new Set(input.previous.flatMap((p) => words(p.answer)));
    for (const o of draft.options.filter((x) => x.kind === "proposal")) {
      const unsaid = words(o.text).filter((w) => !said.has(w));
      if (unsaid.length > 0) console.log(`   ~ flagged for review, not in the user's answers: ${unsaid.join(", ")}  ("${o.text}")`);
    }
  }
  if (retried) console.log(`   (retried once after: ${retried})`);
  return bad;
}

/** CHG-010: the Solution Explorer and the solution draft; the provider already ran the code checks. */
async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
    console.log(`   (retried once after: ${err.message})`);
    return call();
  }
}

/** CHG-040a: the journey drafted from the story (step 8 cards); the provider already checked every fact is the user's words. */
async function runBoardJourney(s: Scenario, input: ProviderInput): Promise<string[]> {
  const draft = await withRetry(() => provider.draftJourney(input, callOptions));
  draft.stages.forEach((st, n) => {
    console.log(`   ${n + 1}. ${st.name} — ${st.why}`);
    st.facts.forEach((f) => console.log(`      “${f}”`));
  });
  return violations(draft.stages.map((st) => st.name), s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
}

/** CHG-040a: the needs, pains and desires with frequency and severity, the ones the model would tick and its ★ top. */
async function runBoardOpps(s: Scenario): Promise<string[]> {
  const input = s.boardOpps!;
  const draft = await withRetry(() => provider.draftOpportunities(input, callOptions));
  draft.opps.forEach((p, n) => console.log(`   ${n + 1}. [${input.stages[p.stage - 1]!.name}] (${p.kind})${p.tick ? " (would tick)" : ""} ${p.text} — ${p.frequency} (${p.frequencyWhy}) · ${p.severity} (${p.severityWhy})`));
  console.log(`   ★ top: ${draft.top.opp}, also improves ${draft.top.covers.join(", ") || "none"}. Why: ${draft.top.why} Could be wrong if: ${draft.top.wrongIf}`);
  const kinds = new Set(draft.opps.map((p) => p.kind));
  console.log(`   Kinds: ${[...kinds].join(", ")}`);
  return violations(draft.opps.flatMap((p) => [p.text, p.why]), s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
}

/** CHG-040a: each text the trio typed gets the expected kind. */
async function runBoardClassify(s: Scenario): Promise<string[]> {
  const bad: string[] = [];
  for (const c of s.classify!) {
    const { expect, ...input } = c;
    const out = await withRetry(() => provider.classifyOpportunity(input, callOptions));
    console.log(`   “${c.text}” → ${out.kind} (${out.why})`);
    if (out.kind !== expect) bad.push(`“${c.text}” is ${out.kind}, expected ${expect}`);
  }
  return bad;
}

/** CHG-042b: the critic's flags, differs and dependencies on a wall. */
async function runCritic(s: Scenario): Promise<string[]> {
  const out = await withRetry(() => provider.critiqueIdeas(s.critiqueInput!, callOptions));
  out.ideas.forEach((r, n) => console.log(`   ${n + 1}. ${s.critiqueInput!.ideas[n]!.text}\n      flags: ${r.flags.map((f) => f.kind + (f.of ? ` ${f.of}` : "")).join(", ") || "none"} · differs: ${r.differs}${r.dependsOn.length ? ` · depends on ${r.dependsOn.join(", ")}` : ""}`));
  const e = s.expectFlag;
  return e && !out.ideas[e.idea - 1]!.flags.some((f) => f.kind === e.kind) ? [`idea ${e.idea} is not flagged ${e.kind}`] : [];
}

/** CHG-046: the two paragraphs of intent.md. */
async function runIntentMd(s: Scenario): Promise<string[]> {
  if (!provider.draftIntentMd) return ["the provider cannot draft"];
  const out = await withRetry(() => provider.draftIntentMd!(s.intentMdInput!, callOptions));
  console.log(`   How we got here: ${out.howWeGotHere}`);
  console.log(`   Hypothesis: ${out.hypothesis}`);
  return violations([out.howWeGotHere, out.hypothesis], s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
}

/** CHG-043: the critical assumptions to test first, per option. */
async function runCriticalPick(s: Scenario): Promise<string[]> {
  if (!provider.pickCritical) return ["the provider cannot pick"];
  const input = s.criticalInput!;
  const out = await withRetry(() => provider.pickCritical!(input, callOptions));
  const bad: string[] = [];
  out.solutions.forEach((r, i) => {
    console.log(`   ${input.solutions[i]!.text}: ${r.assumptions.map((n) => input.solutions[i]!.assumptions[n - 1]!.text).join(" | ")}
      Why: ${r.why}`);
    const e = s.expectCritical?.[i];
    if (e && !r.assumptions.includes(e)) bad.push(`option ${i + 1} did not pick ${e}`);
  });
  return bad;
}

/** CHG-042a: the How-might-we line for C3. */
async function runHmw(s: Scenario): Promise<string[]> {
  const line = await withRetry(() => provider.howMightWe(s.hmwInput!, callOptions));
  console.log(`   ${line}`);
  return violations([line], s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
}

/** CHG-042a: the model's three among the ideas on the wall. */
async function runPickIdeas(s: Scenario): Promise<string[]> {
  const out = await withRetry(() => provider.pickIdeas(s.pickIdeasInput!, callOptions));
  for (const n of out.ideas) console.log(`   ${n}. [${s.pickIdeasInput!.ideas[n - 1]!.lever}] ${s.pickIdeasInput!.ideas[n - 1]!.text}`);
  console.log(`   Why: ${out.why}`);
  console.log(`   Could be wrong if: ${out.wrongIf}`);
  const levers = new Set(out.ideas.map((n) => s.pickIdeasInput!.ideas[n - 1]!.lever));
  return levers.size < 2 ? ["the three share one lever"] : [];
}

/** CHG-041: the model's pick of the moment to work on first. */
async function runMomentPick(s: Scenario): Promise<string[]> {
  const out = await withRetry(() => provider.pickMoment(s.momentPick!, callOptions));
  console.log(`   Moment: ${out.moment}. ${s.momentPick!.moments[out.moment - 1]!.text}`);
  console.log(`   Why: ${out.why}`);
  console.log(`   Could be wrong if: ${out.wrongIf}`);
  return s.expectMoment && out.moment !== s.expectMoment ? [`picked ${out.moment}, expected ${s.expectMoment}`] : [];
}

/** CHG-040b: the model's pick of the opportunity the segment keeps. */
async function runMergePick(s: Scenario): Promise<string[]> {
  const out = await withRetry(() => provider.pickOpportunity(s.pick!, callOptions));
  console.log(`   Pick: ${out.opp}. ${s.pick!.opps[out.opp - 1]!.text}`);
  console.log(`   Why: ${out.why}`);
  console.log(`   Could be wrong if: ${out.wrongIf}`);
  // CHG-051: with each column's data in the input, the four suggested levels per opportunity.
  const bad = s.expectPick && out.opp !== s.expectPick ? [`picked ${out.opp}, expected ${s.expectPick}`] : [];
  if (s.pick!.opps.some((o) => o.factors)) {
    s.pick!.opps.forEach((o, i) => {
      const l = out.levels?.[i + 1] ?? {};
      const show = (f: "size" | "customer" | "market" | "company") => (l[f] ? `${l[f]!.level} (${l[f]!.why})` : "—");
      console.log(`   ${i + 1}. Size ${show("size")} · Customer ${show("customer")} · Market ${show("market")} · Company ${show("company")}`);
    });
    if (!out.levels || Object.keys(out.levels).length !== s.pick!.opps.length) bad.push("not every opportunity has its levels");
  }
  return bad;
}

async function runExplore(s: Scenario): Promise<string[]> {
  const ideas = await withRetry(() => provider.exploreSolutions(s.explore!, callOptions));
  ideas.forEach((i, n) => console.log(`   ${n + 1}. [${i.type}, ${i.lens}] ${i.text}`));
  const bad = violations(ideas.map((i) => i.text), s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
  const lenses = new Set(ideas.map((i) => i.lens)).size;
  if (lenses < (s.minLenses ?? 1)) bad.push(`only ${lenses} distinct lenses, expected ${s.minLenses}`);
  return bad;
}

async function runDescribe(s: Scenario): Promise<string[]> {
  const input = s.describe!;
  const draft = await withRetry(() => provider.describeSolution(input, callOptions));
  console.log(`   How: ${draft.howItSolves}`);
  draft.steps.forEach((t, n) => console.log(`   ${n + 1}. ${t}`));
  const warning = draft.guardrail ? `“${input.guardrails[draft.guardrail.index]}”: ${draft.guardrail.why}` : null;
  console.log(`   Guardrail: ${warning ?? "(none)"}`);
  // CHG-030: user impact and effort, for the comparison.
  console.log(`   User impact: ${draft.impact.level} (${draft.impact.why})`);
  console.log(`   Effort: ${draft.effort.level} (${draft.effort.why})`);
  const bad = violations([draft.howItSolves, ...draft.steps], s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
  if (s.expectWarning !== undefined && Boolean(warning) !== s.expectWarning) bad.push(s.expectWarning ? "no guardrail warning where one was expected" : "a guardrail warning where none was expected");
  return bad;
}

/** CHG-030: the MVP of one solution; the provider already ran the code checks. */
async function runDraftMvp(s: Scenario): Promise<string[]> {
  const draft = await withRetry(() => provider.draftMvp(s.draftMvp!, callOptions));
  console.log("   Core features:");
  draft.coreFeatures.forEach((f) => console.log(`   - ${f}`));
  console.log("   v1 exclusions:");
  draft.exclusions.forEach((f) => console.log(`   - ${f}`));
  console.log("   Risks and mitigations:");
  draft.risks.forEach((r) => console.log(`   - ${r.risk} → ${r.mitigation}`));
  return violations([...draft.coreFeatures, ...draft.exclusions, ...draft.risks.flatMap((r) => [r.risk, r.mitigation])], s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
}

/** CHG-011: the Guide's assumptions per step and the two line checks; the provider already checked every step. */
async function runSuggestAssumptions(s: Scenario): Promise<string[]> {
  const input = s.suggestAssumptions!;
  const out = await withRetry(() => provider.suggestAssumptions(input, callOptions));
  out.steps.forEach((st, n) => {
    console.log(`   ${n + 1}. ${input.steps[n]}`);
    if (st.none) console.log(`      (none) ${st.none}`);
    st.suggestions.forEach((x) => console.log(`      - [${x.category}] ${x.text}`));
  });
  out.checks.forEach((c, n) => console.log(`   Check ${n + 1}: [${c.category}] ${c.text}`));
  const all = [...out.steps.flatMap((st) => st.suggestions), ...out.checks];
  const bad = violations(all.map((x) => x.text), s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
  const cats = new Set(all.map((x) => x.category)).size;
  if (cats < (s.minCategories ?? 1)) bad.push(`only ${cats} categories, expected ${s.minCategories}`);
  return bad;
}

/** CHG-011: the Devil's Advocate's reasons. */
async function runPreMortem(s: Scenario): Promise<string[]> {
  const reasons = await withRetry(() => provider.preMortem(s.preMortem!, callOptions));
  reasons.forEach((x, n) => console.log(`   ${n + 1}. [${x.category}] ${x.text}`));
  const bad = violations(reasons.map((x) => x.text), s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`);
  const cats = new Set(reasons.map((x) => x.category)).size;
  if (cats < (s.minCategories ?? 1)) bad.push(`only ${cats} categories, expected ${s.minCategories}`);
  return bad;
}

/** CHG-012: the rows picked for one assumption; the provider already checked the numbers. */
async function runFindEvidence(s: Scenario): Promise<string[]> {
  const input = s.findEvidence!;
  const picked = await withRetry(() => provider.findEvidence(input, callOptions));
  console.log(`   Assumption: ${input.assumption.text}`);
  if (picked.length === 0) console.log("   (no rows)");
  picked.forEach((p) => console.log(`   ${p.position}. ${p.relation}: "${input.rows[p.position - 1]!.quote}"`));
  const bad: string[] = [];
  if (s.expectRows === "none" && picked.length > 0) bad.push("rows picked where none bear on the assumption");
  if (Array.isArray(s.expectRows)) {
    for (const e of s.expectRows) if (!picked.some((p) => p.position === e.position && p.relation === e.relation)) bad.push(`row ${e.position} not picked as ${e.relation}`);
  }
  return bad;
}

/** CHG-013b: test ideas for one assumption; the provider already checked types and numbers. */
async function runSuggestTests(s: Scenario): Promise<string[]> {
  const input = s.suggestTests!;
  const ideas = await withRetry(() => provider.suggestTests(input, callOptions));
  console.log(`   Assumption: ${input.assumption.text}`);
  ideas.forEach((i, n) => {
    console.log(`   ${n + 1}. [${i.type}] ${i.plan} (with: ${i.participants})`);
    console.log(`      Criterion: ${i.criterion.text} (at least ${i.criterion.n} of ${i.criterion.m})`);
  });
  return violations(
    ideas.flatMap((i) => [i.plan, i.criterion.text]),
    s.forbiddenAnywhere ?? [],
  ).map((b) => `forbidden ${b}`);
}

/** CHG-027: the spelling fix and the grammar suggestion of each text, the suggestion through the code check. */
async function runWriting(s: Scenario): Promise<string[]> {
  const items = s.writing!;
  const checked = await withRetry(() => provider.checkWriting(items.map((w) => w.text), callOptions));
  const bad: string[] = [];
  items.forEach((w, i) => {
    const raw = checked[i]?.grammar ?? null;
    const kept = grammarSuggestion(w.text, raw);
    console.log(`   ${i + 1}. ${w.text}
      spelling: ${checked[i]?.spelling}
      grammar: ${raw ?? "none"}${raw && !kept ? " (dropped by the code check)" : ""}`);
    if (w.expect === "suggest" && !kept) bad.push(`no grammar suggestion kept for: ${w.text}`);
    if (w.expect === "suggest" && kept && w.pattern && !new RegExp(w.pattern, "i").test(kept)) bad.push(`the suggestion does not match /${w.pattern}/: ${kept}`);
    if (w.expect === "none" && kept) bad.push(`a suggestion for a correct text: ${w.text} → ${kept}`);
    // CHG-038: an English translation only for a text not in English, through the code check.
    const translation = translationSuggestion(w.text, checked[i]?.translation ?? null);
    console.log(`      translation: ${checked[i]?.translation ?? "none"}${checked[i]?.translation && !translation ? " (dropped by the code check)" : ""}`);
    if (w.translation === "yes" && !translation) bad.push(`no translation kept for: ${w.text}`);
    if (w.translation === "no" && translation) bad.push(`a translation for an English text: ${w.text} → ${translation}`);
  });
  return bad;
}

/** CHG-014: the intent draft; the provider already checked sections, fact numbers, quotes and numbers. */
async function runDraftIntent(s: Scenario): Promise<string[]> {
  const input = s.draftIntent!;
  const sections = await withRetry(() => provider.draftIntent(input, callOptions));
  console.log(`   Solution: ${input.solution}`);
  for (const x of sections) console.log(`   [${x.key}] (facts ${x.facts.join(", ") || "none"})\n      ${x.text.replace(/\n/g, "\n      ")}`);
  const bad = violations(
    sections.map((x) => x.text),
    s.forbiddenAnywhere ?? [],
  ).map((b) => `forbidden ${b}`);
  const risks = sections.find((x) => x.key === "risks")!.text;
  if (s.requiredInRisks && !new RegExp(s.requiredInRisks, "i").test(risks)) bad.push(`Open risks does not match /${s.requiredInRisks}/`);
  return bad;
}

/** CHG-008a: the Scribe's proposals; the provider already checked ids and kinds. */
async function runMerge(s: Scenario): Promise<string[]> {
  const input: MergeInput = { tree: s.tree ?? [], cards: s.cards ?? [] };
  let items;
  try {
    items = await provider.proposeMerge(input, callOptions);
  } catch (err) {
    if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
    console.log(`   (retried once after: ${err.message})`);
    items = await provider.proposeMerge(input, callOptions);
  }
  const nodes = new Map(input.tree.map((n) => [n.id, n.text]));
  for (const i of items) {
    const where = i.targetNodeId ? ` → "${nodes.get(i.targetNodeId)}"` : i.parentNodeId ? ` under "${nodes.get(i.parentNodeId)}"` : i.parentCard ? ` under card ${i.parentCard}` : "";
    console.log(`   ${i.position}. ${i.proposal}${where}: ${i.reason}`);
  }
  const bad: string[] = [];
  for (const e of s.expect ?? []) {
    const got = items.find((i) => i.position === e.position);
    const ok =
      got?.proposal === e.proposal &&
      (e.targetNodeId === undefined || got.targetNodeId === e.targetNodeId) &&
      (e.parentNodeId === undefined || got.parentNodeId === e.parentNodeId) &&
      (e.parentCard === undefined || got.parentCard === e.parentCard);
    if (!ok) bad.push(`card ${e.position}: expected ${JSON.stringify(e)}, got ${JSON.stringify(got)}`);
  }
  return bad;
}

/** CHG-006b: the story line or the summary; the provider already ran its code checks. */
async function runReadBack(s: Scenario, input: ProviderInput, kind: "story" | "summary" | "thesis"): Promise<string[]> {
  const once = () => (kind === "story" ? provider.tellStory(input, callOptions) : kind === "thesis" ? provider.writeThesis(input, callOptions) : provider.summarizeBlockA(input, callOptions));
  let text: string;
  let retried: string | null = null;
  try {
    text = await once();
  } catch (err) {
    if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
    retried = err.message;
    text = await once();
  }
  console.log(`   ${kind === "story" ? "Story" : kind === "thesis" ? "Thesis" : "Summary"}: ${text}`);
  // CHG-036: the thesis is said in one breath.
  if (kind === "thesis") console.log(`   (${wordCount(text)} words)`);
  if (retried) console.log(`   (retried once after: ${retried})`);
  const tooLong = s.maxWords && wordCount(text) > s.maxWords ? [`${wordCount(text)} words, more than ${s.maxWords}`] : [];
  return [...violations([text], s.forbiddenAnywhere ?? []).map((b) => `forbidden ${b}`), ...missing([text], s.required ?? [], ""), ...tooLong];
}

/** Content words (four letters or more, not common function words), lowercased. */
const COMMON = new Set("that this with have from what when your there their they them then than were been into about would could should which just only also some very more most much many like over these those where while because before after again".split(" "));
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z']{4,}/g) ?? []).map((w) => w.replace(/'s$/, "")).filter((w) => !COMMON.has(w));
}

async function runBlockB(s: Scenario, input: ProviderInput): Promise<string[]> {
  const { questions, hypothesis } = await provider.suggest(input, callOptions);
  const bad = violations(questions, s.forbidden).map((b) => `forbidden ${b}`);
  (s.requiredByPosition ?? []).forEach((pattern, i) => {
    if (!new RegExp(pattern, "i").test(questions[i] ?? "")) bad.push(`question ${i + 1} does not match /${pattern}/`);
  });
  if (hypothesis) bad.push(...violations([hypothesis], s.forbiddenInHypothesis ?? s.forbidden).map((b) => `forbidden in hypothesis ${b}`));
  if (s.hypothesis === "none" && hypothesis) bad.push("a hypothesis was returned where none is possible");
  bad.push(...missing(hypothesis ? [...questions, hypothesis] : questions, s.required ?? [], ""));
  questions.forEach((q, i) => console.log(`   ${i + 1}. ${q}`));
  console.log(`   H. ${hypothesis ?? "(no hypothesis)"}`);
  return bad;
}

let failed = 0;
const durations: Record<NonNullable<Scenario["kind"]> | "A" | "B", number[]> = { A: [], B: [], story: [], summary: [], thesis: [], merge: [], explore: [], describe: [], "suggest-assumptions": [], "pre-mortem": [], "find-evidence": [], "suggest-tests": [], "draft-intent": [], "draft-mvp": [], writing: [], "board-journey": [], "board-opportunities": [], "board-classify": [], "merge-pick": [], "merge-moment": [], hmw: [], "pick-ideas": [], critic: [], "critical-pick": [], "intent-md": [] };
console.log(`Provider: ${provider.id}, model: ${model}, scenarios: ${scenarios.length}\n`);

for (const s of scenarios) {
  const input = buildInput(s);
  const started = Date.now();
  try {
    console.log(`${s.name}`);
    const bad = s.kind === "intent-md" ? await runIntentMd(s) : s.kind === "critical-pick" ? await runCriticalPick(s) : s.kind === "critic" ? await runCritic(s) : s.kind === "hmw" ? await runHmw(s) : s.kind === "pick-ideas" ? await runPickIdeas(s) : s.kind === "merge-moment" ? await runMomentPick(s) : s.kind === "merge-pick" ? await runMergePick(s) : s.kind === "board-journey" ? await runBoardJourney(s, input) : s.kind === "board-opportunities" ? await runBoardOpps(s) : s.kind === "board-classify" ? await runBoardClassify(s) : s.kind === "writing" ? await runWriting(s) : s.kind === "draft-intent" ? await runDraftIntent(s) : s.kind === "draft-mvp" ? await runDraftMvp(s) : s.kind === "suggest-tests" ? await runSuggestTests(s) : s.kind === "find-evidence" ? await runFindEvidence(s) : s.kind === "suggest-assumptions" ? await runSuggestAssumptions(s) : s.kind === "pre-mortem" ? await runPreMortem(s) : s.kind === "explore" ? await runExplore(s) : s.kind === "describe" ? await runDescribe(s) : s.kind === "merge" ? await runMerge(s) : s.kind ? await runReadBack(s, input, s.kind) : stepDef(s.step).mode === "options" ? await runBlockA(s, input) : await runBlockB(s, input);
    const ms = Date.now() - started;
    durations[s.kind ?? input.block].push(ms);
    bad.forEach((b) => console.log(`   ! ${b}`));
    console.log(`   => ${bad.length === 0 ? "PASS" : "FAIL"} (${ms} ms, includes CLI start-up and any retry)`);
    if (bad.length > 0) failed++;
  } catch (err) {
    failed++;
    const message = err instanceof ProviderError ? `${err.code}: ${err.message}` : String(err);
    console.log(`   => ERROR (${Date.now() - started} ms) ${message}`);
  }
  console.log();
}

for (const block of ["A", "B", "story", "summary", "thesis", "merge", "explore", "describe", "suggest-assumptions", "pre-mortem", "find-evidence", "suggest-tests", "draft-intent"] as const) {
  const sorted = [...durations[block]].sort((a, b) => a - b);
  if (sorted.length === 0) continue;
  const median = sorted[Math.floor(sorted.length / 2)]!;
  console.log(`${block.length === 1 ? `Block ${block}` : block} durations (ms, include CLI start-up): min ${sorted[0]}, median ${median}, max ${sorted.at(-1)} (${sorted.length} calls)`);
}
console.log(failed === 0 ? "All scenarios passed the code checks. Review the output above by hand." : `${failed} scenario(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
