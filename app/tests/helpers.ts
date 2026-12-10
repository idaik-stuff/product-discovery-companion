import { afterEach, beforeEach, vi } from "vitest";
import { BoardEngine } from "../src/server/engine/board-engine.ts";
import type { DraftMvpInput, MvpDraft, AssumptionCategory, FindEvidenceInput, FindEvidenceResult, PreMortemInput, SuggestAssumptionsInput, SuggestAssumptionsResult, DescribeInput, ExploreInput, ExplorerIdea, GuideStep, GuideSuggestions, MergeInput, MergeProposalItem, ProviderInput, SolutionDraft, SuggestTestsInput, TestIdea } from "../src/shared/types.ts";
import type { DraftIntentInput, DraftIntentResult } from "../src/shared/intent.ts";
import { factsAsSections } from "../src/server/providers/intent.ts";
import { allNew } from "../src/server/providers/scribe.ts";
import { SessionEngine, type EngineOptions } from "../src/server/engine/session-engine.ts";
import { ProviderRegistry } from "../src/server/providers/registry.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import type { GuideProvider, ProviderCallOptions } from "../src/server/providers/types.ts";
import { SettingsService } from "../src/server/settings.ts";
import { openDb } from "../src/server/storage/db.ts";
import { Store } from "../src/server/storage/store.ts";

/** A provider that records every input it receives and returns fixed questions (and a hypothesis when set). */
export class RecordingProvider implements GuideProvider {
  readonly label = "Recording test double";
  readonly models = ["m1", "m2"];
  readonly usesApiKey = false;
  readonly calls: { input: ProviderInput; options: ProviderCallOptions }[] = [];
  /** CHG-006b: story and summary calls, kept apart from step calls. */
  readonly storyCalls: ProviderInput[] = [];
  readonly summaryCalls: ProviderInput[] = [];

  constructor(
    readonly id = "recording",
    private readonly withHypothesis = false,
  ) {}

  async suggest(input: ProviderInput, options: ProviderCallOptions): Promise<GuideSuggestions> {
    this.calls.push({ input, options });
    return {
      questions: [`${this.id} q1 step ${input.step.id}`, `${this.id} q2 step ${input.step.id}`, `${this.id} q3 step ${input.step.id}`],
      hypothesis: this.withHypothesis ? `${this.id} h step ${input.step.id}` : null,
    };
  }

  /**
   * CHG-006a: Block A steps. The same three texts as questions, then the hypothesis text as
   * a proposal when set, so tests read the same options in both blocks. Recorded like suggest().
   */
  async guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep> {
    const { questions, hypothesis } = await this.suggest(input, options);
    return {
      say: `${this.id} say step ${input.step.id}`,
      options: [
        ...questions.map((text) => ({ kind: "question" as const, text, why: null })),
        ...(hypothesis ? [{ kind: "proposal" as const, text: hypothesis, why: `${this.id} why step ${input.step.id}` }] : []),
      ],
    };
  }
  async tellStory(input: ProviderInput, _options: ProviderCallOptions): Promise<string> {
    this.storyCalls.push(input);
    return `${this.id} story of ${input.previous.length} cards`;
  }

  async summarizeBlockA(input: ProviderInput, _options: ProviderCallOptions): Promise<string> {
    this.summaryCalls.push(input);
    return `${this.id} summary of ${input.previous.length} cards`;
  }

  /** CHG-020: recorded for isolation checks. */
  readonly thesisCalls: ProviderInput[] = [];
  async writeThesis(input: ProviderInput, _options: ProviderCallOptions): Promise<string> {
    this.thesisCalls.push(input);
    return `${this.id} thesis of ${input.previous.length} cards`;
  }

  /** CHG-010: recorded for isolation checks. */
  readonly exploreCalls: ExploreInput[] = [];
  readonly describeCalls: DescribeInput[] = [];
  async exploreSolutions(input: ExploreInput, _options: ProviderCallOptions): Promise<ExplorerIdea[]> {
    this.exploreCalls.push(input);
    return [
      { text: `${this.id} idea A`, type: "digital", lens: "another-industry", lever: "information", answers: null, mechanism: "a", differs: "d", riskiest: "r?" },
      { text: `${this.id} idea B`, type: "physical", lens: "remove-a-constraint", lever: "decision", answers: null, mechanism: "b", differs: "d", riskiest: "r?" },
      { text: `${this.id} idea C`, type: "process", lens: "invert-the-problem", lever: "before", answers: null, mechanism: "c", differs: "d", riskiest: "r?" },
    ];
  }
  async describeSolution(input: DescribeInput, _options: ProviderCallOptions): Promise<SolutionDraft> {
    this.describeCalls.push(input);
    return { howItSolves: `${this.id} how`, steps: ["s1", "s2", "s3", "s4"], guardrail: null, impact: { level: "High", why: `${this.id} impact` }, effort: { level: "Low", why: `${this.id} effort` } };
  }

  /** CHG-030: recorded for isolation checks. */
  readonly mvpCalls: DraftMvpInput[] = [];
  async draftMvp(input: DraftMvpInput, _options: ProviderCallOptions): Promise<MvpDraft> {
    this.mvpCalls.push(input);
    return { coreFeatures: [`${this.id} feature`], exclusions: [`${this.id} exclusion`], risks: [{ risk: `${this.id} risk 1`, mitigation: "m1" }, { risk: `${this.id} risk 2`, mitigation: "m2" }] };
  }

  /** CHG-011: recorded for isolation checks. */
  readonly suggestAssumptionCalls: SuggestAssumptionsInput[] = [];
  readonly preMortemCalls: PreMortemInput[] = [];
  async suggestAssumptions(input: SuggestAssumptionsInput, _options: ProviderCallOptions): Promise<SuggestAssumptionsResult> {
    this.suggestAssumptionCalls.push(input);
    return {
      steps: input.steps.map((s) => ({ suggestions: [{ text: `${this.id} believes: ${s}`, category: "desirability" as const }], none: null })),
      checks: [
        { text: `${this.id} check 1`, category: "desirability" },
        { text: `${this.id} check 2`, category: "viability" },
      ],
    };
  }
  async preMortem(input: PreMortemInput, _options: ProviderCallOptions): Promise<{ text: string; category: AssumptionCategory }[]> {
    this.preMortemCalls.push(input);
    return [
      { text: `${this.id} failure 1`, category: "usability" },
      { text: `${this.id} failure 2`, category: "viability" },
      { text: `${this.id} failure 3`, category: "ethics" },
    ];
  }

  /** CHG-012: recorded for isolation checks; picks every row whose quote contains "free" as supporting. */
  readonly findEvidenceCalls: FindEvidenceInput[] = [];
  async findEvidence(input: FindEvidenceInput, _options: ProviderCallOptions): Promise<FindEvidenceResult> {
    this.findEvidenceCalls.push(input);
    return input.rows.flatMap((r, i) => (/free/i.test(r.quote) ? [{ position: i + 1, relation: "supports" as const }] : []));
  }

  /** CHG-013b: recorded for isolation checks; one fixed idea. */
  readonly suggestTestsCalls: SuggestTestsInput[] = [];
  async suggestTests(input: SuggestTestsInput, _options: ProviderCallOptions): Promise<TestIdea[]> {
    this.suggestTestsCalls.push(input);
    return [{ type: "survey", plan: `${this.id} asks about the last visit`, participants: "10 drivers", criterion: { text: "At least 6 of 10 did it", n: 6, m: 10 } }];
  }

  /** CHG-014: recorded for isolation checks; each section is its own facts. */
  readonly draftIntentCalls: DraftIntentInput[] = [];
  async draftIntent(input: DraftIntentInput, _options: ProviderCallOptions): Promise<DraftIntentResult> {
    this.draftIntentCalls.push(input);
    return factsAsSections(input);
  }

  /** CHG-008a: every card proposed as new; recorded for isolation checks. */
  readonly mergeCalls: MergeInput[] = [];
  async proposeMerge(input: MergeInput, _options: ProviderCallOptions): Promise<MergeProposalItem[]> {
    this.mergeCalls.push(input);
    return allNew(input, `${this.id} new`);
  }
}

export function makeEngine(extraProviders: GuideProvider[] = [], options: EngineOptions = {}) {
  const store = new Store(openDb(":memory:"));
  const registry = new ProviderRegistry([new SimulatedProvider(), ...extraProviders]);
  const settings = new SettingsService(store, registry);
  const engine = new SessionEngine(store, registry, settings, options);
  return { store, registry, settings, engine };
}

/**
 * CHG-026: steps 7 (Suspected pains) and 8 (Solution in mind) are retired, so a card there can only
 * come from a session made before. Tests that need that old data add it straight to the store.
 */
export function legacyCard(store: Store, sessionId: string, step: 7 | 8, asked: string, answer: string) {
  return store.addCard(sessionId, step, asked, answer, "own", false, "question");
}

/**
 * CHG-032: the step 4 "no data" card (CHG-031) as the stakeholder agreed to it, stored directly:
 * the only Block A card Assumptions offers as a strategy assumption.
 */
export function addNoDataCard(store: Store, sessionId: string, text = "No data yet on: the neighbors' streets. They are beliefs to check.") {
  return store.tx(() => store.addCard(sessionId, 4, text, "Agreed", "suggestion", false, "proposal", { meta: { noData: true } }));
}

/**
 * CHG-040a: sessions from before the trio's interview board. Steps 16 to 18 run as they did
 * (questions and proposals to the user, step by step). Call once at the top of a describe block
 * or file whose tests walk those steps the old way.
 */
export function withoutBoard() {
  let spy: { mockRestore(): void } | undefined;
  beforeEach(() => {
    spy = vi.spyOn(BoardEngine.prototype, "startIfNew").mockImplementation(() => undefined);
  });
  afterEach(() => spy?.mockRestore());
}
