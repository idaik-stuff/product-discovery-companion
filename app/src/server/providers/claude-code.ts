import { findClaude } from "./find-claude.ts";
import type { DraftIntentMdInput, IntentMdProse } from "../../shared/intent.ts";
import { checkIntentMdProse } from "./intent.ts";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DraftMvpInput, MvpDraft, AssumptionCategory, FindEvidenceInput, FindEvidenceResult, PreMortemInput, SuggestAssumptionsInput, SuggestAssumptionsResult, DescribeInput, ExploreInput, ExplorerIdea, GuideStep, GuideSuggestions, MergeInput, MergeProposalItem, ProviderInput, SolutionDraft, SuggestTestsInput, TestIdea } from "../../shared/types.ts";
import { checkCritique, checkExplorerIdeas, checkHmw, checkIdeasPick, checkMvpDraft, checkSolutionDraft, type Critique, type CritiqueInput, type HmwInput, type IdeasPick, type PickIdeasInput } from "./ideation.ts";
import { checkFindEvidence, checkPreMortem, checkSuggestTests, checkSuggestions as checkAssumptionSuggestions } from "./assumptions.ts";
import { checkMergeProposals } from "./scribe.ts";
import { type CriticalPick, type CriticalPickInput, checkCriticalPick } from "./c4.ts";
import { checkDraftIntent } from "./intent.ts";
import type { DraftIntentInput, DraftIntentResult } from "../../shared/intent.ts";
import { OPPORTUNITIES_STEP } from "../../shared/steps.ts";
import {
  GUIDE_STEP_SCHEMA,
  GUIDE_STEP_SYSTEM_PROMPT,
  USER_STEP_SYSTEM_PROMPT,
  ASSUMPTIONS_SCHEMA,
  ASSUMPTIONS_SYSTEM_PROMPT,
  DESCRIBE_SCHEMA,
  MVP_SCHEMA,
  MVP_SYSTEM_PROMPT,
  buildMvpPrompt,
  FIND_EVIDENCE_SCHEMA,
  SUGGEST_TESTS_SCHEMA,
  DRAFT_INTENT_SCHEMA,
  DRAFT_INTENT_SYSTEM_PROMPT,
  SUGGEST_TESTS_SYSTEM_PROMPT,
  FIND_EVIDENCE_SYSTEM_PROMPT,
  DESCRIBE_SYSTEM_PROMPT,
  EXPLORER_SCHEMA,
  EXPLORER_SYSTEM_PROMPT,
  GUIDE_SYSTEM_PROMPT,
  MERGE_SCHEMA,
  MERGE_SYSTEM_PROMPT,
  PREMORTEM_SCHEMA,
  PREMORTEM_SYSTEM_PROMPT,
  OPPORTUNITIES_SCHEMA,
  OPPORTUNITIES_SYSTEM_PROMPT,
  QUESTIONS_SCHEMA,
  SPELLING_SCHEMA,
  SPELLING_SYSTEM_PROMPT,
  WRITING_SCHEMA,
  WRITING_SYSTEM_PROMPT,
  STORY_SCHEMA,
  STORY_SYSTEM_PROMPT,
  THESIS_SCHEMA,
  THESIS_SYSTEM_PROMPT,
  JUDGE_STORY_SCHEMA,
  JUDGE_STORY_SYSTEM_PROMPT,
  JOURNEY_SCHEMA,
  JOURNEY_SYSTEM_PROMPT,
  BOARD_OPPS_SCHEMA,
  BOARD_OPPS_SYSTEM_PROMPT,
  CLASSIFY_SCHEMA,
  CLASSIFY_SYSTEM_PROMPT,
  buildOpportunitiesPrompt,
  buildClassifyPrompt,
  PICK_SCHEMA,
  HMW_SCHEMA,
  HMW_SYSTEM_PROMPT,
  buildHmwPrompt,
  PICK_IDEAS_SCHEMA,
  CRITIC_SCHEMA,
  CRITICAL_PICK_SCHEMA,
  INTENT_MD_SCHEMA,
  INTENT_MD_SYSTEM_PROMPT,
  buildIntentMdPrompt,
  CRITICAL_PICK_SYSTEM_PROMPT,
  buildCriticalPickPrompt,
  CRITIC_SYSTEM_PROMPT,
  buildCriticPrompt,
  PICK_IDEAS_SYSTEM_PROMPT,
  buildPickIdeasPrompt,
  MOMENT_PICK_SCHEMA,
  MOMENT_PICK_SYSTEM_PROMPT,
  buildMomentPickPrompt,
  PICK_SYSTEM_PROMPT,
  buildPickPrompt,
  SUMMARY_SCHEMA,
  SUMMARY_SYSTEM_PROMPT,
  buildAssumptionsPrompt,
  buildDescribePrompt,
  buildFindEvidencePrompt,
  buildSuggestTestsPrompt,
  buildDraftIntentPrompt,
  buildExplorePrompt,
  buildMergePrompt,
  buildPreMortemPrompt,
  buildSpellingPrompt,
  buildUserPrompt,
} from "./prompt.ts";
import { type BoardOppsInput, type Classification, type ClassifyInput, type GuideProvider, type JourneyDraft, type OppsDraft, type OpportunityPick, type PickInput, checkPick, type MomentPick, type MomentPickInput, checkMomentPick, type ProviderCallOptions, ProviderError, type StoryJudgment, type WritingCheck, checkClassification, checkGuideStep, checkJourneyDraft, checkOppsDraft, checkStory, checkStoryJudgment, checkSuggestions, checkSummary, checkThesis } from "./types.ts";

export interface RunRequest {
  command: string;
  args: string[];
  stdin: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}

export interface RunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** Spawns a process. Rejects with an error whose `code` is "ENOENT" when the command is missing. */
export type ProcessRunner = (req: RunRequest) => Promise<RunResult>;

const NOT_INSTALLED = "Claude Code is not installed: the `claude` command was not found. Install Claude Code or choose another provider in Settings.";
const NOT_LOGGED_IN = "Claude Code is not logged in. Open a terminal, run `claude` and sign in with /login, then retry.";

/**
 * Development provider (R10): runs the local `claude` CLI non-interactively with the
 * model chosen in settings and the owner's Claude Code login. It never reads or passes an API key.
 */
export class ClaudeCodeProvider implements GuideProvider {
  readonly id = "claude-code";
  readonly label = "Claude Code (your login, no API key)";
  /** The first is the default. Sonnet since CHG-006a (owner decision, 2026-11-10: better block A drafts in the eval). */
  readonly models = ["sonnet", "haiku", "opus"];
  readonly usesApiKey = false;

  constructor(
    private readonly run: ProcessRunner = spawnRunner,
    private readonly command: string = findClaude(),
    private readonly timeoutMs = 55_000,
    private readonly baseEnv: NodeJS.ProcessEnv = process.env,
  ) {}

  async suggest(input: ProviderInput, options: ProviderCallOptions): Promise<GuideSuggestions> {
    return parseResult(await this.call(buildArgs(options.model), buildUserPrompt(input)));
  }

  /** CHG-006a: Block A draft, a paragraph and three to six options, checked in code. */
  async guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep> {
    // CHG-007: step 12 (Opportunities) has its own prompt and schema.
    // CHG-029: the Block B steps (persona and pain points) have their own prompt.
    const args =
      input.step.id === OPPORTUNITIES_STEP
        ? buildArgs(options.model, OPPORTUNITIES_SCHEMA, OPPORTUNITIES_SYSTEM_PROMPT)
        : input.block === "B"
          ? buildArgs(options.model, GUIDE_STEP_SCHEMA, USER_STEP_SYSTEM_PROMPT)
          : buildArgs(options.model, GUIDE_STEP_SCHEMA, GUIDE_STEP_SYSTEM_PROMPT);
    const result = await this.call(args, buildUserPrompt(input));
    return checkGuideStep({ say: parseStructured(result, "say"), options: parseStructured(result, "options") }, input);
  }

  /** CHG-020: the Rationale thesis, from the business goal and the step 3 cards only. */
  async writeThesis(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    const result = await this.call(buildArgs(options.model, THESIS_SCHEMA, THESIS_SYSTEM_PROMPT), buildUserPrompt(input));
    return checkThesis(parseStructured(result, "thesis"), input);
  }

  /** CHG-039: the four parts of the story told at step 8, and follow-ups for the missing ones. */
  async judgeStory(input: ProviderInput, options: ProviderCallOptions): Promise<StoryJudgment> {
    const result = await this.call(buildArgs(options.model, JUDGE_STORY_SCHEMA, JUDGE_STORY_SYSTEM_PROMPT), buildUserPrompt(input));
    return checkStoryJudgment({ parts: parseStructured(result, "parts"), followUps: parseStructured(result, "followUps") }, input);
  }

  /** CHG-040a: the interview board's journey, from the step 8 cards only. */
  async draftJourney(input: ProviderInput, options: ProviderCallOptions): Promise<JourneyDraft> {
    const result = await this.call(buildArgs(options.model, JOURNEY_SCHEMA, JOURNEY_SYSTEM_PROMPT), buildUserPrompt(input));
    return checkJourneyDraft({ stages: parseStructured(result, "stages") }, input);
  }

  /** CHG-040a: the board's opportunities and the model's advice, from the stages, facts and product goal only. */
  async draftOpportunities(input: BoardOppsInput, options: ProviderCallOptions): Promise<OppsDraft> {
    const result = await this.call(buildArgs(options.model, BOARD_OPPS_SCHEMA, BOARD_OPPS_SYSTEM_PROMPT), buildOpportunitiesPrompt(input));
    return checkOppsDraft({ opps: parseStructured(result, "opps"), top: parseStructured(result, "top") }, input);
  }

  /** CHG-042a: the How-might-we line, from the target, its quotes and the product goal only. */
  async howMightWe(input: HmwInput, options: ProviderCallOptions): Promise<string> {
    const result = await this.call(buildArgs(options.model, HMW_SCHEMA, HMW_SYSTEM_PROMPT), buildHmwPrompt(input));
    return checkHmw(parseStructured(result, "line"), input);
  }

  /** CHG-046: the two paragraphs of intent.md. */
  async draftIntentMd(input: DraftIntentMdInput, options: ProviderCallOptions): Promise<IntentMdProse> {
    const result = await this.call(buildArgs(options.model, INTENT_MD_SCHEMA, INTENT_MD_SYSTEM_PROMPT), buildIntentMdPrompt(input));
    return checkIntentMdProse({ howWeGotHere: parseStructured(result, "howWeGotHere"), hypothesis: parseStructured(result, "hypothesis") }, input);
  }

  /** CHG-043: the critical assumptions to test first, per option. */
  async pickCritical(input: CriticalPickInput, options: ProviderCallOptions): Promise<CriticalPick> {
    const result = await this.call(buildArgs(options.model, CRITICAL_PICK_SCHEMA, CRITICAL_PICK_SYSTEM_PROMPT), buildCriticalPickPrompt(input));
    return checkCriticalPick({ solutions: parseStructured(result, "solutions") }, input);
  }

  /** CHG-042b: the critic of the lever wall. */
  async critiqueIdeas(input: CritiqueInput, options: ProviderCallOptions): Promise<Critique> {
    const result = await this.call(buildArgs(options.model, CRITIC_SCHEMA, CRITIC_SYSTEM_PROMPT), buildCriticPrompt(input));
    return checkCritique({ ideas: parseStructured(result, "ideas") }, input);
  }

  /** CHG-042a: the model's three among the ideas on the wall. */
  async pickIdeas(input: PickIdeasInput, options: ProviderCallOptions): Promise<IdeasPick> {
    const result = await this.call(buildArgs(options.model, PICK_IDEAS_SCHEMA, PICK_IDEAS_SYSTEM_PROMPT), buildPickIdeasPrompt(input));
    return checkIdeasPick({ ideas: parseStructured(result, "ideas"), why: parseStructured(result, "why"), wrongIf: parseStructured(result, "wrongIf") }, input);
  }

  /** CHG-041: the moment the model would look at first, from the moments' summaries only. */
  async pickMoment(input: MomentPickInput, options: ProviderCallOptions): Promise<MomentPick> {
    const result = await this.call(buildArgs(options.model, MOMENT_PICK_SCHEMA, MOMENT_PICK_SYSTEM_PROMPT), buildMomentPickPrompt(input));
    return checkMomentPick({ moment: parseStructured(result, "moment"), why: parseStructured(result, "why"), wrongIf: parseStructured(result, "wrongIf") }, input);
  }

  /** CHG-040b: the opportunity the model would keep for the segment, from the merged board only. */
  async pickOpportunity(input: PickInput, options: ProviderCallOptions): Promise<OpportunityPick> {
    const result = await this.call(buildArgs(options.model, PICK_SCHEMA, PICK_SYSTEM_PROMPT), buildPickPrompt(input));
    return checkPick({ opp: parseStructured(result, "opp"), why: parseStructured(result, "why"), wrongIf: parseStructured(result, "wrongIf"), levels: parseStructured(result, "levels") }, input);
  }

  /** CHG-040a: the kind of one opportunity the trio typed. */
  async classifyOpportunity(input: ClassifyInput, options: ProviderCallOptions): Promise<Classification> {
    const result = await this.call(buildArgs(options.model, CLASSIFY_SCHEMA, CLASSIFY_SYSTEM_PROMPT), buildClassifyPrompt(input));
    return checkClassification({ kind: parseStructured(result, "kind"), why: parseStructured(result, "why") });
  }

  /** CHG-006b: the story so far, from the cards only. */
  async tellStory(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    const result = await this.call(buildArgs(options.model, STORY_SCHEMA, STORY_SYSTEM_PROMPT), buildUserPrompt(input));
    return checkStory(parseStructured(result, "story"), input);
  }

  /** CHG-006b: the Block A closing paragraph, from the cards only. */
  async summarizeBlockA(input: ProviderInput, options: ProviderCallOptions): Promise<string> {
    const result = await this.call(buildArgs(options.model, SUMMARY_SCHEMA, SUMMARY_SYSTEM_PROMPT), buildUserPrompt(input));
    return checkSummary(parseStructured(result, "summary"), input);
  }

  /** CHG-008a: the Scribe's proposals for a merge review, checked in code. */
  async proposeMerge(input: MergeInput, options: ProviderCallOptions): Promise<MergeProposalItem[]> {
    const result = await this.call(buildArgs(options.model, MERGE_SCHEMA, MERGE_SYSTEM_PROMPT), buildMergePrompt(input));
    return checkMergeProposals(parseStructured(result, "items"), input);
  }

  /** CHG-010: the Solution Explorer. */
  async exploreSolutions(input: ExploreInput, options: ProviderCallOptions): Promise<ExplorerIdea[]> {
    const result = await this.call(buildArgs(options.model, EXPLORER_SCHEMA, EXPLORER_SYSTEM_PROMPT), buildExplorePrompt(input));
    return checkExplorerIdeas(parseStructured(result, "ideas"), input);
  }

  /** CHG-010: how one solution solves the target, its story map and a guardrail warning. */
  async describeSolution(input: DescribeInput, options: ProviderCallOptions): Promise<SolutionDraft> {
    const result = await this.call(buildArgs(options.model, DESCRIBE_SCHEMA, DESCRIBE_SYSTEM_PROMPT), buildDescribePrompt(input));
    let guardrail: unknown = null;
    try {
      guardrail = parseStructured(result, "guardrail");
    } catch {
      guardrail = null;
    }
    return checkSolutionDraft({ howItSolves: parseStructured(result, "howItSolves"), steps: parseStructured(result, "steps"), guardrail, impact: parseStructured(result, "impact"), effort: parseStructured(result, "effort") }, input);
  }

  /** CHG-030: the MVP of one solution. */
  async draftMvp(input: DraftMvpInput, options: ProviderCallOptions): Promise<MvpDraft> {
    const result = await this.call(buildArgs(options.model, MVP_SCHEMA, MVP_SYSTEM_PROMPT), buildMvpPrompt(input));
    return checkMvpDraft({ coreFeatures: parseStructured(result, "coreFeatures"), exclusions: parseStructured(result, "exclusions"), risks: parseStructured(result, "risks") }, input);
  }

  /** CHG-011: assumptions per story map step and the two line checks. */
  async suggestAssumptions(input: SuggestAssumptionsInput, options: ProviderCallOptions): Promise<SuggestAssumptionsResult> {
    const result = await this.call(buildArgs(options.model, ASSUMPTIONS_SCHEMA, ASSUMPTIONS_SYSTEM_PROMPT), buildAssumptionsPrompt(input));
    return checkAssumptionSuggestions({ steps: parseStructured(result, "steps"), checks: parseStructured(result, "checks") }, input);
  }

  /** CHG-011: the Devil's Advocate's pre-mortem. */
  async preMortem(input: PreMortemInput, options: ProviderCallOptions): Promise<{ text: string; category: AssumptionCategory }[]> {
    const result = await this.call(buildArgs(options.model, PREMORTEM_SCHEMA, PREMORTEM_SYSTEM_PROMPT), buildPreMortemPrompt(input));
    return checkPreMortem(parseStructured(result, "reasons"), input);
  }

  /** CHG-012: the mapping hint's evidence rows. */
  async findEvidence(input: FindEvidenceInput, options: ProviderCallOptions): Promise<FindEvidenceResult> {
    const result = await this.call(buildArgs(options.model, FIND_EVIDENCE_SCHEMA, FIND_EVIDENCE_SYSTEM_PROMPT), buildFindEvidencePrompt(input));
    return checkFindEvidence(parseStructured(result, "rows"), input);
  }

  /** CHG-013b: test ideas for one assumption. */
  async suggestTests(input: SuggestTestsInput, options: ProviderCallOptions): Promise<TestIdea[]> {
    const result = await this.call(buildArgs(options.model, SUGGEST_TESTS_SCHEMA, SUGGEST_TESTS_SYSTEM_PROMPT), buildSuggestTestsPrompt(input));
    return checkSuggestTests(parseStructured(result, "ideas"));
  }

  /** CHG-014: the intent document, worded from its facts. */
  async draftIntent(input: DraftIntentInput, options: ProviderCallOptions): Promise<DraftIntentResult> {
    const result = await this.call(buildArgs(options.model, DRAFT_INTENT_SCHEMA, DRAFT_INTENT_SYSTEM_PROMPT), buildDraftIntentPrompt(input));
    return checkDraftIntent(parseStructured(result, "sections"), input);
  }

  async fixSpelling(texts: string[], options: ProviderCallOptions): Promise<string[]> {
    const result = await this.call(buildArgs(options.model, SPELLING_SCHEMA, SPELLING_SYSTEM_PROMPT), buildSpellingPrompt(texts));
    const fixed = parseStructured(result, "texts");
    if (!Array.isArray(fixed) || fixed.length !== texts.length || fixed.some((t) => typeof t !== "string")) {
      throw new ProviderError("invalid-output", "Claude Code did not return the corrected texts.");
    }
    return fixed as string[];
  }

  /** CHG-027: spelling fixes and grammar suggestions in one call (both checked in code by the caller). */
  async checkWriting(texts: string[], options: ProviderCallOptions): Promise<WritingCheck[]> {
    const result = await this.call(buildArgs(options.model, WRITING_SCHEMA, WRITING_SYSTEM_PROMPT), buildSpellingPrompt(texts));
    const fixed = parseStructured(result, "texts");
    const grammar = parseStructured(result, "grammar");
    const ok = (list: unknown, nullable: boolean) => Array.isArray(list) && list.length === texts.length && list.every((t) => typeof t === "string" || (nullable && t === null));
    if (!ok(fixed, false) || !ok(grammar, true)) throw new ProviderError("invalid-output", "Claude Code did not return the checked texts.");
    // CHG-038: translations are optional; a missing or malformed list means none.
    let translation: unknown = null;
    try {
      translation = parseStructured(result, "translation");
    } catch {
      translation = null;
    }
    const translations = ok(translation, true) ? (translation as (string | null)[]) : [];
    return (fixed as string[]).map((spelling, i) => ({ spelling, grammar: (grammar as (string | null)[])[i] ?? null, translation: translations[i] ?? null }));
  }

  private async call(args: string[], stdin: string): Promise<RunResult> {
    // An empty working folder, so no project CLAUDE.md or settings are picked up.
    const cwd = mkdtempSync(join(tmpdir(), "dc-claude-"));
    try {
      return await this.run({ command: this.command, args, stdin, cwd, env: loginOnlyEnv(this.baseEnv), timeoutMs: this.timeoutMs });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new ProviderError("unavailable", NOT_INSTALLED);
      if ((err as NodeJS.ErrnoException).code === "ETIMEDOUT") throw new ProviderError("timeout", "Claude Code did not answer in time.");
      throw new ProviderError("unavailable", "Claude Code could not be started.");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
}

export function buildArgs(model: string, schema: object = QUESTIONS_SCHEMA, systemPrompt: string = GUIDE_SYSTEM_PROMPT): string[] {
  return [
    "--print",
    "--model",
    model,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(schema),
    "--tools",
    "",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--system-prompt",
    systemPrompt,
  ];
}

/**
 * Removes every API key and inherited Claude Code session variable, so the CLI always
 * authenticates with the owner's own login (R7, R10).
 */
export function loginOnlyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_AGENT_SDK)/i.test(key)) continue;
    clean[key] = value;
  }
  return clean;
}

export function parseResult(result: RunResult): GuideSuggestions {
  const questions = parseStructured(result, "questions");
  let hypothesis: unknown = null;
  try {
    hypothesis = parseStructured(result, "hypothesis");
  } catch {
    hypothesis = null; // an answer without a hypothesis is fine: none is shown
  }
  return checkSuggestions({ questions, hypothesis });
}

/** Reads one field of the structured JSON answer; maps login and error replies to ProviderError. */
export function parseStructured(result: RunResult, field: string): unknown {
  const text = `${result.stdout}\n${result.stderr}`;
  let parsed: { is_error?: boolean; result?: unknown; structured_output?: unknown } | undefined;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    parsed = undefined;
  }
  const message = typeof parsed?.result === "string" ? parsed.result : text;
  if (/not logged in|\/login|please log in|invalid api key/i.test(message)) throw new ProviderError("unavailable", NOT_LOGGED_IN);
  if (!parsed) {
    throw new ProviderError(result.exitCode === 0 ? "invalid-output" : "unavailable", "Claude Code returned an unexpected response.");
  }
  if (parsed.is_error) throw new ProviderError("unavailable", "Claude Code reported an error. Try again in a moment.");

  const structured = parsed.structured_output as Record<string, unknown> | undefined;
  if (structured && structured[field] !== undefined) return structured[field];
  if (typeof parsed.result === "string") {
    try {
      const value = (JSON.parse(parsed.result) as Record<string, unknown>)[field];
      if (value !== undefined) return value;
    } catch {
      // fall through
    }
  }
  throw new ProviderError("invalid-output", "Claude Code returned an unexpected answer.");
}

/** Default runner: no shell, prompt through stdin, hard timeout. */
export const spawnRunner: ProcessRunner = (req) =>
  new Promise((resolve, reject) => {
    const child = spawn(req.command, req.args, { cwd: req.cwd, env: req.env, shell: false, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }));
    }, req.timeoutMs);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr });
    });
    child.stdin.end(req.stdin, "utf8");
  });
