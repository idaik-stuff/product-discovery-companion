export type Block = "A" | "B";

export type CardType =
  | "frame"
  | "evidence"
  | "outcome"
  | "userTypes"
  | "hypothesis"
  | "idea"
  | "context"
  | "opportunity"
  | "alternatives"
  | "player"
  | "segment"
  | "persona"
  | "stage"
  | "pain";

export interface Product {
  id: string;
  name: string;
  createdAt: string;
}

export interface SessionSummary {
  id: string;
  productId: string;
  person: string;
  trigger: string;
  entryBlock: Block;
  createdAt: string;
  /** CHG-008a: open (in progress), pending (closed, waiting for its merge review), merged. */
  mergeState: MergeState;
  closedAt: string | null;
  /** CHG-008b: the product's user-type node this session was held with, for coverage. */
  userTypeNodeId: string | null;
  /** CHG-015b: an interview, or what people said during a test (kept out of the user counters). */
  source: "interview" | "test";
  testId: string | null;
  /**
   * CHG-025: the round this session belongs to (the session where step 6 of its user type
   * was done; a new round points to itself). Null for sessions with no round link.
   */
  roundSessionId: string | null;
  /**
   * CHG-034: in a session that started in Block A, who the PM talks to in Block B (a name or a
   * short description); null until written. `person` stays the stakeholder.
   */
  userPerson: string | null;
}

/** CHG-008a: a session's lifecycle. */
export type MergeState = "open" | "pending" | "merged";

/** CHG-008a: what a card becomes in the product tree (guide 7.4). */
export type NodeKind =
  | "context"
  | "mission"
  | "goal"
  | "rationale"
  | "outcome"
  | "user_type"
  | "suspected"
  | "idea"
  | "moment"
  | "alternative"
  | "opportunity";

/** CHG-008a: one card merged into a node. */
export interface Evidence {
  id: string;
  sessionId: string;
  cardId: string;
  quote: string;
  person: string;
  role: "stakeholder" | "user";
  /** CHG-015b: said during a test, not in an interview (set by the tree read). */
  fromTest?: boolean;
}

/** CHG-008a: a node of a product's living tree. */
export interface TreeNode {
  id: string;
  parentId: string | null;
  kind: NodeKind;
  text: string;
  tag: CardTag | null;
  /** "orphaned" when the sessions behind it were deleted; never deleted automatically. */
  status: "active" | "orphaned";
  evidence: Evidence[];
  /** Opportunities: distinct user sessions behind it (with its children), out of the product's user sessions. */
  counter: { users: number; of: number } | null;
  /** CHG-008b: it is or was a stakeholder's suspected pain. */
  wasSuspected: boolean;
  /** CHG-008b: for a suspected pain, whether users confirmed it. Computed from evidence and open conflicts. */
  suspectedState: SuspectedState | null;
  /** CHG-008b: distinct user sessions with evidence on this node. */
  heardFrom: number;
  /** CHG-008b: part of an open contradiction. */
  inConflict: boolean;
}

/** CHG-008b: heard from N users, not heard yet, or contradicted by a user. */
export type SuspectedState = "heard" | "not-heard" | "contradicted";

/** CHG-008b: two nodes that say opposite things, shown side by side until resolved. */
export interface Conflict {
  id: string;
  nodeId: string;
  otherNodeId: string;
  resolved: boolean;
}

/** CHG-008b: Block B sessions held with each user type of the tree. */
export interface Coverage {
  types: { nodeId: string; text: string; sessions: number }[];
  /** Block B sessions with no user type set. */
  untyped: number;
  /** CHG-025: Block B sessions of a round whose user type is not a node of the tree yet (not merged), by group text. */
  groups: { text: string; sessions: number }[];
}

export interface ProductTree {
  productId: string;
  nodes: TreeNode[];
  /** Merged sessions of this product with at least one Block B card. */
  userSessions: number;
  /** CHG-008b */
  conflicts: Conflict[];
  coverage: Coverage;
}

/** CHG-013b: how an assumption is tested (run outside the tool). */
export type TestType = "prototype" | "survey" | "data" | "spike" | "other";
export const TEST_TYPES: readonly TestType[] = ["prototype", "survey", "data", "spike", "other"];
export type TestState = "planned" | "running" | "learned";
export type Verdict = "supported" | "refuted" | "inconclusive";
/** CHG-043: whether an experiment met its "success if", set by the trio. */
export type Met = "yes" | "no" | "unclear";
export const METS: readonly Met[] = ["yes", "no", "unclear"];

/** CHG-043: each category's question in the C4 table. */
export const CATEGORY_QUESTION: Record<AssumptionCategory, string> = {
  desirability: "Do they really want it and will they use it?",
  usability: "Do they understand it and use it without help?",
  feasibility: "Can we build it with our tech and resources?",
  viability: "Is it profitable and does it fit the business?",
  ethics: "Is it safe and respectful of privacy and wellbeing?",
};

/** CHG-043: C4, the assumptions and experiments for the three options. */
export interface C4Board {
  productId: string;
  target: string | null;
  productGoal: string | null;
  solutions: { id: string; text: string; impact: SolutionRating | null; effort: SolutionRating | null; riskiest: string | null }[];
  /** The table view: per category, per solution, its assumptions. */
  table: { category: AssumptionCategory; question: string; cells: Record<string, { id: string; text: string }[]> }[];
  /**
   * CHG-053: per solution, per category, the one suggestion shown in the cell (the Guide's, then
   * the Devil's Advocate's), never one already added. Not an assumption until the trio adds it.
   */
  suggestions: Record<string, Partial<Record<AssumptionCategory, { text: string; origin: "guide" | "devil" }>>>;
  /** CHG-053: per solution, whether the Guide has answered, its last failure, and whether the team wrote a pre-mortem reason. */
  help: Record<string, { asked: boolean; error: string | null; premortem: boolean }>;
  /** The matrix view. */
  map: { id: string; text: string; category: AssumptionCategory; solutionIds: string[]; importance: Importance | null; evidence: EvidenceLevel | null; testFirst: boolean; met: Met | null }[];
  /** The model's recommended critical assumptions, per solution (ticked when made). */
  pick: { bySolution: Record<string, string[]>; why: Record<string, string> } | null;
  pickError: string | null;
  /** An option has test-first candidates, nothing ticked and no pick yet: the model picks on the next prepare. */
  pickPending: boolean;
  /** The experiments: one row per ticked assumption. */
  experiments: C4Experiment[];
  mvpSolutionId: string | null;
}

export interface C4Experiment {
  assumptionId: string;
  text: string;
  solutionIds: string[];
  test: { id: string; plan: string; criterion: SuccessCriterion; originalCriterion: SuccessCriterion | null; suggested: boolean; outcome: string | null; met: Met | null } | null;
  error: string | null;
}
/** CHG-015a: the learning card ends with what the team will do. */
export type LearningDecision = "continue" | "adjust" | "drop";
export const LEARNING_DECISIONS: readonly LearningDecision[] = ["continue", "adjust", "drop"];
export const VERDICTS: readonly Verdict[] = ["supported", "refuted", "inconclusive"];

/** CHG-013b: the result that would prove the team right: "at least n of m". */
export interface SuccessCriterion {
  text: string;
  n: number;
  m: number;
}

/** CHG-013b: a test card, with its learning card once learned. */
export interface AssumptionTest {
  id: string;
  assumptionId: string;
  type: TestType;
  plan: string;
  participants: string;
  criterion: SuccessCriterion;
  /** Set when the criterion was changed after the test started: the one agreed before. */
  originalCriterion: SuccessCriterion | null;
  state: TestState;
  origin: "team" | "guide";
  /** A Guide card stays "suggested" until edited. */
  edited: boolean;
  resultN: number | null;
  resultM: number | null;
  learning: string | null;
  verdict: Verdict | null;
  verdictHistory: { verdict: Verdict; at: string }[];
  /** CHG-015a: what the team will do about it (null on cards saved before CHG-015a). */
  decision: LearningDecision | null;
  /** CHG-015a: the result questions the opportunity itself. */
  questionsOpportunity: boolean;
  questionsReason: string | null;
  /** Computed in code once learned: share >= n/m and at least m people. */
  criterionMet: boolean | null;
  fewerThanPlanned: boolean;
  /** The verdict is not the one the numbers point to. */
  verdictDiffers: boolean;
  createdAt: string;
  startedAt: string | null;
  learnedAt: string | null;
}

/** CHG-013b: one Guide idea for a test. */
export interface TestIdea {
  type: TestType;
  plan: string;
  participants: string;
  criterion: SuccessCriterion;
}

/** CHG-013b: what suggestTests receives: one assumption, its solution, its story step and the target. */
export interface SuggestTestsInput {
  assumption: { text: string; category: AssumptionCategory };
  solution: { text: string; howItSolves: string };
  step: string | null;
  opportunity: string;
}

/** CHG-013b: an assumption's state on the testing page. */
export type TestingState = "none" | TestState;

export interface TestingItem {
  assumption: Assumption;
  state: TestingState;
  /** The verdict of its latest learned test. */
  verdict: Verdict | null;
  /** Oldest first. */
  tests: AssumptionTest[];
  ideas: TestIdea[] | null;
  ideasError: string | null;
  /** CHG-015a: its evidence side on the map, for Move to Some evidence. */
  evidence: EvidenceLevel | null;
}

/** CHG-013b: one solution's column in Compare. */
export interface CompareColumn {
  solutionId: string;
  text: string;
  assumptions: { id: string; text: string; state: TestingState; verdict: Verdict | null }[];
  supported: number;
  refuted: number;
  /** No test, planned, running, or inconclusive. */
  open: number;
  /** CHG-015a: dropped after a learning card; it cannot go forward until restored. */
  dropped: boolean;
}

/** CHG-013b: the decision on which solution goes forward (null solution: none of them). */
export interface SolutionDecision {
  id: string;
  solutionId: string | null;
  solutionText: string | null;
  reason: string;
  createdAt: string;
  supersededBy: string | null;
  /** CHG-050: when it was superseded; null before CHG-050. */
  supersededAt: string | null;
}

export interface TestingPage {
  productId: string;
  solutions: { id: string; text: string }[];
  solutionId: string | null;
  items: TestingItem[];
  compare: CompareColumn[];
  current: SolutionDecision | null;
  decisions: SolutionDecision[];
  /** Set right after a choice with refuted or open assumptions: names them; never blocks. */
  warning: string | null;
  /** CHG-015a: every chosen solution is dropped: back to ideation. */
  allDropped: boolean;
  /** CHG-015a: learning cards that question the opportunity itself. */
  questioning: { testId: string; assumption: string; reason: string }[];
}

/** CHG-013a: one assumption under a solution in the product tree. */
export interface OstAssumption {
  id: string;
  text: string;
  category: AssumptionCategory;
  /** Null until placed on the map. */
  importance: Importance | null;
  evidence: EvidenceLevel | null;
  testFirst: boolean;
  /** Linked to two or more solutions: test once. */
  testOnce: boolean;
  /** A strategy assumption's Block A node text. */
  strategyText: string | null;
  /** CHG-013b: its tests, oldest first. */
  tests: { id: string; type: TestType; criterion: SuccessCriterion; state: TestState; resultN: number | null; resultM: number | null; verdict: Verdict | null; learning: string | null }[];
}

/** CHG-013a: one idea on a target's board; a chosen one has a solution and its assumptions. */
export interface OstSolution {
  ideaId: string;
  solutionId: string | null;
  text: string;
  chosen: boolean;
  /** CHG-013b: the solution chosen to go forward. */
  goingForward: boolean;
  howItSolves: string | null;
  assumptions: OstAssumption[];
}

/** CHG-013a: what hangs under an opportunity that is or was the target. Built in code, never stored in the tree. */
export interface OstBranch {
  opportunityId: string;
  opportunityText: string;
  current: boolean;
  /** The reason of the latest decision for this opportunity. */
  reason: string;
  /** Chosen first, then the others in board order. */
  solutions: OstSolution[];
}

export interface OstView {
  productId: string;
  /** The current target first, then earlier targets, newest first. */
  branches: OstBranch[];
}

/** CHG-011: the five assumption categories (guide 10.1). */
export type AssumptionCategory = "desirability" | "usability" | "feasibility" | "viability" | "ethics";
export const CATEGORIES: readonly AssumptionCategory[] = ["desirability", "usability", "feasibility", "viability", "ethics"];
export type AssumptionOrigin = "team" | "guide" | "devil" | "strategy";
export type AssumptionExercise = "walk" | "premortem" | "check" | "strategy";

export interface Assumption {
  id: string;
  text: string;
  category: AssumptionCategory;
  origin: AssumptionOrigin;
  exercise: AssumptionExercise;
  storyStepId: string | null;
  sourceNodeId: string | null;
  /** The chosen solutions it is linked to; two or more = test once. */
  solutionIds: string[];
}

/** CHG-011: what the Guide suggests for one solution's story map, held in its panel until the PM adds items. */
export interface AssumptionSuggestions {
  steps: { stepId: string; suggestions: { text: string; category: AssumptionCategory }[]; none: string | null }[];
  checks: { text: string; category: AssumptionCategory }[];
}

/** CHG-012: the two axes of the assumption map. */
export type Importance = "high" | "low";
export type EvidenceLevel = "little" | "some";
export type EvidenceRelation = "supports" | "contradicts";

/** CHG-012: the evidence hint, rebuilt from stored rows (quotes never come from the model). */
export interface EvidenceHint {
  rows: { evidenceId: string; quote: string; person: string; role: "stakeholder" | "user"; nodeText: string; relation: EvidenceRelation }[];
  suggested: EvidenceLevel;
  /** "No evidence found", "Only stakeholders said it", or null when users back it. */
  note: string | null;
}

export interface MapItem {
  assumption: Assumption;
  importance: Importance | null;
  evidence: EvidenceLevel | null;
  testFirst: boolean;
  hint: EvidenceHint | null;
  hintError: string | null;
  /** CHG-013b: the verdict of its latest learned test. */
  verdict: Verdict | null;
}

export interface AssumptionMap {
  productId: string;
  solutions: { id: string; text: string }[];
  /** null = All. */
  solutionId: string | null;
  items: MapItem[];
  /** Per chosen solution: its test-first assumptions (AC-07 warns below two or above three). */
  testFirst: { solutionId: string; assumptions: { id: string; text: string }[] }[];
}

/** CHG-012, findEvidence input: one assumption and this product's evidence rows, numbered by position. */
export interface FindEvidenceInput {
  assumption: { text: string; category: AssumptionCategory };
  rows: { quote: string; role: "stakeholder" | "user"; node: string }[];
}

export type FindEvidenceResult = { position: number; relation: EvidenceRelation }[];

export interface AssumptionsBoard {
  productId: string;
  solutions: { id: string; text: string }[];
  /** The solution shown; null when none is chosen. */
  current: { id: string; text: string; howItSolves: string; steps: { id: string; text: string }[] } | null;
  /** Live assumptions linked to the current solution (merged ones hidden). */
  assumptions: Assumption[];
  /** CHG-032: the step 4 "no data" nodes (beliefs with nothing behind them), not yet added. */
  strategyOffers: { nodeId: string; kind: NodeKind; text: string }[];
  /** Per chosen solution, the categories with no assumption. */
  coverage: { solutionId: string; missing: AssumptionCategory[] }[];
  thinkingPrompts: { category: AssumptionCategory; question: string }[];
  /** The Devil's Advocate opens only after a team pre-mortem reason. */
  devilAvailable: boolean;
  suggestions: AssumptionSuggestions | null;
  devilReasons: { text: string; category: AssumptionCategory }[] | null;
  panelError: string | null;
}

/** CHG-011, suggestAssumptions input: this solution and the target only (no written assumption). */
export interface SuggestAssumptionsInput {
  solution: string;
  howItSolves: string;
  steps: string[];
  opportunity: string;
  goals: string[];
}

/** Checked output: one entry per step position, in order. */
export interface SuggestAssumptionsResult {
  steps: { suggestions: { text: string; category: AssumptionCategory }[]; none: string | null }[];
  checks: { text: string; category: AssumptionCategory }[];
}

/** CHG-011, preMortem input: the solution, its story map and the evidence rows; never the team's work. */
export interface PreMortemInput {
  solution: string;
  steps: string[];
  evidence: { quote: string; person: string; role: "stakeholder" | "user" }[];
}

/** CHG-010: an idea's type, and the Explorer's lenses. */
export type IdeaType = "digital" | "physical" | "process";
/** CHG-042a: the lever wall's columns: where an idea acts on the problem. */
export type Lever = "information" | "decision" | "before";
export const LEVERS: readonly Lever[] = ["information", "decision", "before"];
/** CHG-042b: the critic's warnings on an idea; the words shown are built in code. */
export type CriticFlagKind = "not-the-moment" | "doesnt-answer" | "feature-of" | "same-as";
export const CRITIC_FLAG_KINDS: readonly CriticFlagKind[] = ["not-the-moment", "doesnt-answer", "feature-of", "same-as"];
export interface CriticFlag {
  kind: CriticFlagKind;
  /** For "feature-of" and "same-as": the other idea. */
  of: string | null;
}
export interface IdeaCritique {
  flags: CriticFlag[];
  /** What makes it a different approach from the other ideas on the wall. */
  differs: string;
  /** The ideas it cannot be built without. */
  dependsOn: string[];
}

/** CHG-042a: what a user said that an idea answers, with who said it. */
export interface IdeaAnswer {
  text: string;
  person: string | null;
}
export const IDEA_TYPES: readonly IdeaType[] = ["digital", "physical", "process"];
export type Lens = "another-industry" | "remove-a-constraint" | "invert-the-problem" | "change-the-business-model";
export const LENSES: readonly Lens[] = ["another-industry", "remove-a-constraint", "invert-the-problem", "change-the-business-model"];
export type IdeaOrigin = "team" | "user" | "stakeholder" | "explorer";

export interface Idea {
  id: string;
  text: string;
  type: IdeaType | null;
  origin: IdeaOrigin;
  author: string | null;
  lens: Lens | null;
  sourceNodeId: string | null;
  chosen: boolean;
  /** The solution made from it once chosen. */
  solutionId: string | null;
  /** CHG-015a: its solution was dropped after a test. */
  dropped: boolean;
  /** CHG-042a: its column on the lever wall; null until placed (interview ideas, older ideas). */
  lever: Lever | null;
  answer: IdeaAnswer | null;
  /** CHG-042a, Explorer ideas: its core mechanism, how it differs, and its riskiest assumption (kept for C4). */
  mechanism: string | null;
  differs: string | null;
  riskiest: string | null;
  /** CHG-042b: the critic's check, or null when not checked yet. */
  critic: IdeaCritique | null;
}

/** CHG-010: the ideation page for the product's target opportunity. */
export interface IdeationBoard {
  productId: string;
  /** Null when no target has been chosen yet (AC-06). */
  target: { nodeId: string; text: string; counter: { users: number; of: number } | null; quotes: string[] } | null;
  goals: string[];
  guardrails: string[];
  ideas: Idea[];
  /** Two or more chosen ideas share a type. */
  typeWarning: string | null;
  thinkingPrompts: string[];
  explorerError: string | null;
  /** CHG-030: the chosen options side by side, the current MVP and the earlier ones. */
  comparison: ComparisonRow[];
  mvp: MvpView | null;
  mvpHistory: MvpHistoryEntry[];
  /** CHG-042a: what the target's users said, numbered for "Answers" and the Explorer. */
  evidence: IdeaAnswer[];
  /** CHG-042a: the How-might-we line, written by the model; the team's once edited. */
  hmw: { text: string; by: "model" | "team" } | null;
  hmwError: string | null;
  /** CHG-042a: the Explorer was run once for this target (it runs from the start). */
  explored: boolean;
  /** CHG-042a: the model's pick of three different approaches (ticked when made), said openly. */
  pick: { ideaIds: string[]; why: string; wrongIf: string } | null;
  pickError: string | null;
  /** CHG-042a: the ticked options for the table: how each solves the target and its story map. */
  options: OptionRow[];
  /** CHG-042b: the critic's last failure, and whether the ticked options can each be built without the others. */
  criticError: string | null;
  independence: { ok: true } | { ok: false; pair: [string, string] } | null;
}

export interface OptionRow {
  ideaId: string;
  solutionId: string;
  text: string;
  howItSolves: string;
  steps: string[];
  guardrailWarning: string | null;
  draftError: string | null;
  /** CHG-042b: from the critic. */
  differs: string | null;
}

export interface StoryStep {
  id: string;
  position: number;
  text: string;
  suggested: boolean;
}

export interface Solution {
  id: string;
  productId: string;
  idea: Idea;
  target: IdeationBoard["target"];
  howItSolves: string;
  howSuggested: boolean;
  guardrailWarning: string | null;
  steps: StoryStep[];
  /** Why the last draft failed, until the next attempt. */
  draftError: string | null;
  /** CHG-030: user impact and effort (the skill's comparison), suggested until the PM sets them. */
  impact: SolutionRating | null;
  effort: SolutionRating | null;
}

/** CHG-030: High, Medium or Low with why; "suggested" while it is the Guide's draft. */
export interface SolutionRating {
  level: Level;
  why: string;
  suggested: boolean;
}

/** CHG-030: one chosen option in the comparison table. */
export interface ComparisonRow {
  ideaId: string;
  solutionId: string;
  text: string;
  type: IdeaType | null;
  impact: SolutionRating | null;
  effort: SolutionRating | null;
}

export type MvpItemKind = "feature" | "exclusion" | "risk";

/** CHG-030: a core feature, a v1 exclusion, or a risk with its mitigation. */
export interface MvpItem {
  id: string;
  kind: MvpItemKind;
  text: string;
  mitigation: string | null;
  suggested: boolean;
  /** A risk added as an assumption: its assumption id. */
  assumptionId: string | null;
}

/** CHG-030: the trio's first bet for the target, with its draft and closing line. */
export interface MvpView {
  id: string;
  solutionId: string;
  solutionText: string;
  reason: string;
  segment: string | null;
  /** The user types of the users behind the target; the PM picks one when there are several. */
  segments: string[];
  closingLine: string;
  closingEdited: boolean;
  items: MvpItem[];
  draftError: string | null;
}

/** CHG-030: an earlier MVP of this target, kept in the log. */
export interface MvpHistoryEntry {
  solutionText: string;
  reason: string;
  chosenAt: string;
  supersededAt: string;
}

/** CHG-030: draftMvp's input: the MVP only, never other options or assumptions; CHG-046: its own experiments' results only. */
export interface DraftMvpInput {
  solution: { text: string; type: IdeaType | null };
  steps: string[];
  opportunity: string;
  quotes: string[];
  goals: string[];
  guardrails: string[];
  /** CHG-046 (owner's exception to CHG-013b): this solution's experiments, with what happened. */
  experiments: { assumption: string; criterion: string; ran: boolean; outcome: string | null; met: "yes" | "no" | "unclear" | null }[];
}

export interface MvpDraft {
  coreFeatures: string[];
  exclusions: string[];
  risks: { risk: string; mitigation: string }[];
}

/** CHG-030: one pain post-it on the wall, with what its users said in Prioritize. */
export interface WallPain {
  nodeId: string;
  text: string;
  users: number;
  /** Users who chose it as their top pain. */
  topFor: number;
  ratings: { person: string; frequency: string; severity: string }[];
  quotes: string[];
  /** Pains whose top-pain reason named this one (its children in the tree). */
  children: WallPain[];
}

/** CHG-030: the wall: the tree down to the pain points. */
export interface WallView {
  productId: string;
  outcomes: string[];
  segments: { nodeId: string; text: string; sessions: number }[];
  stages: { nodeId: string | null; text: string; pains: WallPain[] }[];
  target: string | null;
}

/** CHG-030: where the trio is in Block C. */
export interface BlockCProgress {
  hasPains: boolean;
  target: boolean;
  compared: boolean;
  mvp: boolean;
}

/** CHG-049: what the product bar shows: the product, its sessions by state, and Block C's progress. */
export interface ProductProgress extends BlockCProgress {
  productName: string;
  sessions: { open: number; pending: number; merged: number };
  /** C3 has options ticked (C4 can open). */
  options: boolean;
  /** C5: the current decision's intent.md is drafted. */
  intentMd: boolean;
}

/** CHG-010, Explorer input: the target and its evidence, goals and guardrails, never any idea. */
export interface ExploreInput {
  opportunity: string;
  quotes: string[];
  goals: string[];
  guardrails: string[];
}

export interface ExplorerIdea {
  text: string;
  type: IdeaType;
  lens: Lens;
  /** CHG-042a */
  lever: Lever;
  /** 1-based position in the input's quotes, or null when there are none. */
  answers: number | null;
  mechanism: string;
  differs: string;
  riskiest: string;
}

/** CHG-010, describeSolution input: one solution and the target, never another idea or solution. */
export interface DescribeInput {
  solution: { text: string; type: IdeaType | null };
  opportunity: string;
  quotes: string[];
  guardrails: string[];
}

export interface SolutionDraft {
  howItSolves: string;
  steps: string[];
  /** Index into the guardrails given, and why it may break it; null when none. */
  guardrail: { index: number; why: string } | null;
  /** CHG-030: user impact and effort, High, Medium or Low with why. */
  impact: Rated;
  effort: Rated;
}

/** CHG-009: the four criteria the trio rates, and the only values a rating takes (no score). */
export type Criterion = "size" | "market" | "company" | "customer";
export const CRITERIA: readonly Criterion[] = ["size", "market", "company", "customer"];
export type RatingValue = "high" | "medium" | "low";

/** CHG-009: the evidence behind a target opportunity when it was chosen. */
export interface EvidenceSnapshot {
  users: number;
  of: number;
  sessionIds: string[];
  openConflicts: number;
}

export interface Decision {
  id: string;
  kind: "target_opportunity";
  nodeId: string;
  nodeText: string;
  reason: string;
  snapshot: EvidenceSnapshot;
  createdAt: string;
  /** "go-back" (CHG-050) when set aside by Go back with no newer decision. */
  supersededBy: string | null;
  /** CHG-050: when it was superseded; null before CHG-050. */
  supersededAt: string | null;
}

/** CHG-050: the product phases the trio can go back to: C2 (the target) and C4 (what goes forward). */
export type GoBackPhase = "target" | "forward";

/**
 * CHG-050 part 3: what going back to a step of a closed session will do, shown before the PM
 * confirms. A session waiting for its merge only reopens; a merged one has its merge undone, and
 * so have the later merges that rest on it (named first).
 */
export interface UndoMergePreview {
  sessionId: string;
  step: number;
  /** True when the session is merged (its merge is undone); false when it is waiting for its merge. */
  merged: boolean;
  /** Later merges placed on this one's nodes: undone too, back to Waiting for merge, cards kept. */
  dependants: { id: string; person: string }[];
  /** The nodes that leave the product tree (only these merges made them). */
  nodes: string[];
  /** Evidence these merges added on nodes other sessions also support (those nodes stay). */
  sharedEvidence: number;
  /** What becomes history: the target set from these merges and what came after it. */
  history: string[];
}

/** CHG-050: what Go back will do, shown before the PM confirms. */
export interface GoBackPreview {
  phase: GoBackPhase;
  /** What becomes history (superseded, kept readable). */
  history: string[];
  /** What stays as it is. */
  unchanged: string[];
}

/** CHG-009: one opportunity in the matrix. Hints are built in code from the tree; an empty list shows "?". */
export interface PriorityRow {
  nodeId: string;
  text: string;
  tag: CardTag | null;
  counter: { users: number; of: number } | null;
  suspectedState: SuspectedState | null;
  hasChildren: boolean;
  hints: Record<Criterion, string[]>;
  ratings: Partial<Record<Criterion, RatingValue>>;
  /** A target needs at least one user quote. */
  choosable: boolean;
  notChoosableReason: string | null;
  /** Fewer than two user sessions. */
  thin: boolean;
  isTarget: boolean;
}

/** CHG-009: the evidence behind the current target changed since it was chosen. */
export interface ReviewNotice {
  nodeId: string;
  text: string;
  /** Where its matrix is: the parent node, or null for the top level. */
  parentId: string | null;
  changes: string[];
}

export interface PrioritizationLevel {
  productId: string;
  /** Product goals, as context. */
  goals: string[];
  /** From the top down to the node whose children are compared; empty at the top. */
  path: { nodeId: string; text: string; kind: NodeKind }[];
  /** At the top: the moments to drill into. */
  moments: { nodeId: string; text: string; opportunities: number }[];
  rows: PriorityRow[];
  target: Decision | null;
  notice: ReviewNotice | null;
  interviewNext: string[];
}

export interface DecisionLog {
  target: Decision | null;
  notice: ReviewNotice | null;
  log: Decision[];
}

/** CHG-008a: the Scribe's proposal for one card. */
export type MergeProposal = "same" | "new" | "child" | "conflict";

/** Where a card goes: a node to be the same as, a parent node, a parent card of the same session, or the top. */
export interface MergePlacement {
  proposal: MergeProposal;
  targetNodeId: string | null;
  parentNodeId: string | null;
  parentCardId: string | null;
}

export type MergeDecision = "pending" | "accepted" | "moved" | "rejected";

export interface MergeItem extends MergePlacement {
  cardId: string;
  position: number;
  card: Card;
  nodeKind: NodeKind;
  reason: string;
  decision: MergeDecision;
  /** The PM's own placement when the decision is "moved". */
  moved: MergePlacement | null;
}

export interface MergeReview {
  session: SessionSummary;
  items: MergeItem[];
  tree: ProductTree;
  /** The Scribe failed: every card was offered as new. */
  scribeFailed: boolean;
  /** CHG-025: the user type of the session's round, when it has one. */
  group: string | null;
  /** CHG-029: the card of the interview's top pain (shown first, marked), when it has one. */
  topPainCardId?: string | null;
  /** CHG-040b: the merge board, for a session with an interview board; null otherwise. */
  board?: import("./board.ts").MergeBoardView | null;
}

/** CHG-008a: what the Scribe receives: this product's tree and the closing session's cards only. */
export interface MergeInput {
  tree: { id: string; kind: NodeKind; text: string; parentId: string | null }[];
  cards: {
    position: number;
    step: number;
    stepName: string;
    nodeKind: NodeKind;
    kind: CardKind;
    asked: string;
    answer: string;
    tag: CardTag | null;
    quote: string | null;
  }[];
}

/** One Scribe item, already checked (`checkMergeProposals`). */
export interface MergeProposalItem {
  position: number;
  proposal: MergeProposal;
  targetNodeId: string | null;
  parentNodeId: string | null;
  /** 1-based position of another card of this session. */
  parentCard: number | null;
  reason: string;
}

export type StepStatus = "pending" | "current" | "done" | "skipped";

/** idle = not ticked; ticked = shortlisted ("next"); asking = "asking now"; answered. */
export type SuggestionState = "idle" | "ticked" | "asking" | "answered";

/**
 * CHG-005: three open questions per step, plus at most one hypothesis to confirm.
 * CHG-006a: in Block A, a proposal is stored with kind "hypothesis" and carries its reason.
 */
export type SuggestionKind = "question" | "hypothesis";

export interface Suggestion {
  index: number;
  kind: SuggestionKind;
  text: string;
  state: SuggestionState;
  /** CHG-006a: the one-line reason of a Block A proposal; null for questions and older hypotheses. */
  why: string | null;
  /** CHG-007: pain/need/desire (step 10 questions, step 12 opportunities) or idea (step 12); null otherwise. */
  tag: CardTag | null;
  /** CHG-007: the user's exact words a step 12 option rests on; null otherwise. */
  quote: string | null;
  /** CHG-020: the Rationale part (step 3) or "thesis"; null otherwise. */
  part: OptionPart | null;
  /** CHG-020: on the thesis option, the parts changed since it was written. */
  stale: boolean;
  /** CHG-025, step 6 of a new round: a user type offered in an earlier round and not explored yet. */
  earlier?: boolean;
  /** CHG-029: the structured part of an option (rating, grid cell, stage, letter, frequency, severity, top pain). */
  meta?: OptionMeta | null;
}

/** High, Medium or Low (CHG-030: a solution's user impact and effort). */
export type Level = "High" | "Medium" | "Low";
export const LEVELS: readonly Level[] = ["High", "Medium", "Low"];
export interface Rated {
  level: Level;
  why: string;
}

/**
 * CHG-033: the five criteria the model weighs every player (step 6) and segment (step 7) on, one
 * short line each, before it picks one. A suggestion only: it never reaches a card or a prompt.
 */
export interface Criteria {
  goal: string;
  size: string;
  whyUs: string;
  strength: string;
  learnSoon: string;
}
export const CRITERIA_KEYS: readonly (keyof Criteria)[] = ["goal", "size", "whyUs", "strength", "learnSoon"];
export const CRITERIA_LABEL: Record<keyof Criteria, string> = { goal: "Goal", size: "Size", whyUs: "Why us", strength: "Problem strength", learnSoon: "Learn soon" };

/**
 * CHG-029: what an option or a card carries besides its text, by step: a grid cell its two
 * segments; a pain its stage and letter; a Prioritize row its letter, frequency and severity; the
 * top pain its letter and the pains it covers. CHG-033: a player or segment option its criteria
 * lines and, on two of them, the model's pick (with what would make it wrong) and the runner-up.
 */
export interface OptionMeta {
  /** CHG-033: on step 6 and 7 options only; stripped from the card. */
  criteria?: Criteria;
  pick?: "model" | "runner-up";
  wrongIf?: string;
  cell?: { primary: { dimension: string; segment: string }; secondary: { dimension: string; segment: string } };
  stage?: string;
  letter?: string;
  frequency?: string;
  severity?: string;
  top?: boolean;
  covers?: string[];
  /** CHG-031, Evidence today: the claim a question asks about, in a few words. */
  claim?: string;
  /** CHG-031, Evidence today: the single option, built in code, that keeps the open claims as beliefs. */
  noData?: boolean;
  /** CHG-044, Clarify: 2 on the options of the second round, written after the first answer. */
  round?: number;
  /** CHG-040a: a card written from the interview board on Finish. */
  board?: boolean;
  /** CHG-040a: a step 16 card that holds what the user said in a stage (context in the tree). */
  fact?: boolean;
  /** CHG-039, a proposed story: for each of the four parts, the words of the story that show it. */
  parts?: { happened: string; steps: string; frictions: string; alternatives: string };
}

/**
 * CHG-039: the story told so far at step 8 (all its cards): which of the four parts it covers,
 * judged by the model or set by the PM (the PM's choice wins), and a follow-up for each missing part.
 */
export interface StoryCheck {
  parts: Record<"happened" | "steps" | "frictions" | "alternatives", { covered: boolean; by: "model" | "pm" }>;
  /** The model's follow-up question for each part it judged missing. */
  followUps: Partial<Record<"happened" | "steps" | "frictions" | "alternatives", string>>;
}

/** CHG-020: the four parts of the Rationale (step 3), and the thesis built from them. */
export type OptionPart = "people" | "now" | "gap" | "us" | "thesis";
export const RATIONALE_PARTS: readonly OptionPart[] = ["people", "now", "gap", "us"];

/** CHG-007: the type of an opportunity, or a user idea (a wish that names a solution). */
export type CardTag = "pain" | "need" | "desire" | "idea";
export const CARD_TAGS: readonly CardTag[] = ["pain", "need", "desire", "idea"];

/** What a provider returns for one step: three questions and an optional hypothesis. */
export interface GuideSuggestions {
  questions: string[];
  hypothesis: string | null;
}

export interface StepError {
  code: ProviderErrorCode;
  message: string;
}

export interface StepState {
  step: number;
  status: StepStatus;
  /** CHG-006a: the paragraph the PM reads out loud (Block A); null for Block B and older steps. */
  say: string | null;
  /** null until generated for this step. Generated once, then fixed (R2). */
  suggestions: Suggestion[] | null;
  error: StepError | null;
}

/** CHG-006a: what the PM said: a question, or a proposal (a statement to confirm). */
export type CardKind = "question" | "proposal";

export interface Card {
  id: string;
  step: number;
  asked: string;
  /** CHG-032: always the person's answer; a card is never added without one. */
  answer: string;
  source: "suggestion" | "own";
  kind: CardKind;
  createdAt: string;
  /** Set when the PM edited the card. */
  editedAt: string | null;
  /** "check: earlier answer changed" (CHG-003). */
  flagged: boolean;
  /** CHG-004: "pending" while the spelling check runs; "fixed" when a correction was applied. */
  spelling: "pending" | "fixed" | null;
  /** The text exactly as typed, when a spelling fix was applied. */
  original: { asked: string; answer: string } | null;
  /** CHG-027: grammar suggestions for the question and the answer the PM typed (only in a session view). */
  grammar?: { asked: GrammarSuggestion | null; answer: GrammarSuggestion | null };
  /** CHG-007: the card's tag (steps 10 and 12), the user's exact words, and the cards they come from. */
  tag: CardTag | null;
  quote: string | null;
  sourceCardIds: string[];
  /**
   * CHG-018: on a card made from a fallback (steps 0 and 1), the question of its group, shown
   * above it. Never something a person said.
   */
  question: string | null;
  /** CHG-020: the Rationale part of the option the card came from ("thesis" for the thesis). */
  part: OptionPart | null;
  /** CHG-025: a step 0–5 card copied into a new round from this card; shown read-only, never merged again. */
  copiedFrom?: string | null;
  /** CHG-029: the option's structured part, kept and editable on the card. */
  meta?: OptionMeta | null;
}

export type Notice = "entered-block-b" | "suggestions-recalculated" | null;

export interface SessionView {
  session: SessionSummary;
  /** A step id, or FINISHED (the number of steps) when the session is finished. */
  currentStep: number;
  steps: StepState[];
  cards: Card[];
  notice?: Notice;
  /** CHG-006a: how many cards hold an answer. */
  counts: { answered: number };
  /**
   * CHG-006b: the story so far, one line written from the Block A cards only. `updating` while
   * a newer line is being written; `failed` when the last attempt failed (the old line stays).
   */
  story: { text: string | null; updating: boolean; failed: boolean };
  /** CHG-006b: the Block A closing paragraph, written once when the PM leaves the last Block A step (step 6 since CHG-026). */
  summary: { text: string; stale: boolean } | null;
  /** CHG-006b: the summary is being written. */
  summaryPending: boolean;
  /** CHG-006b: why the last summary attempt failed, until the next attempt. */
  summaryError: string | null;
  /** CHG-020: the thesis is being written; why the last attempt failed, until the next one. */
  thesisPending: boolean;
  thesisError: string | null;
  /** CHG-039: the story interview's four parts and follow-ups; null before any step 8 card. */
  storyCheck: (StoryCheck & { pending: boolean; error: string | null }) | null;
  /** CHG-048: the current step changed while later steps have answers; Next asks first. */
  laterChoiceDue: boolean;
  /** CHG-040a: the trio's interview board (steps 9 and 10 on screen), or null for sessions without one. */
  board: import("./board.ts").BoardView | null;
  /** CHG-025: the round this session belongs to, and the product's user types explored so far. */
  round: RoundInfo | null;
  /** CHG-026: the user type being worked on, shown next to the step title; null when none. */
  userType: string | null;
  /** CHG-026: the stakeholder's note of this round; only on the round's own session, null otherwise or before one is written. */
  note: StakeholderNote | null;
}

/**
 * CHG-026: what the stakeholder believes hurts the round's user type, and the solution they have
 * in mind. A note, never evidence: it never reaches the tree, a merge or any model.
 */
export interface StakeholderNote {
  roundSessionId: string;
  /** The user type the note was written for. */
  groupText: string;
  /** CHG-028: one paragraph: what they think is going on for that group, and how they would solve it. */
  text: string;
  updatedAt: string;
}

/** CHG-026: a note with content, as the product tree, Prioritization and Ideation show it. */
export interface ProductNote {
  roundSessionId: string;
  /** The round's user type now (or the one the note was written for). */
  userType: string;
  /** The user_type node the round's group became once merged; null until then. */
  nodeId: string | null;
  text: string;
}

/** CHG-025: a user type explored in a round, with how many user interviews it has (information only). */
export interface ExploredGroup {
  text: string;
  interviews: number;
}

/** CHG-025: what the end of Block B and step 6 of a new round show. */
export interface RoundInfo {
  roundSessionId: string;
  /** The user type chosen at step 6 of the round; null until one is chosen. */
  group: string | null;
  /** Every user type chosen in a round of this product. */
  explored: ExploredGroup[];
  /** User types offered at step 6 of a round and never chosen. */
  pending: { text: string; why: string | null }[];
}

/** CHG-006a: what a provider returns for one Block A step. CHG-006b adds `story`. */
export interface GuideStep {
  /** One short paragraph read out loud by the PM: one or two sentences in Block A, a short playback in step 12. */
  say: string;
  /** Three to six. A proposal carries its reason in `why`; a question has none. */
  options: GuideOption[];
}

export interface GuideOption {
  kind: "proposal" | "question";
  text: string;
  why: string | null;
  /** CHG-007, step 12 only: the proposal's tag, its exact quote, and its source cards (1-based positions in the input). */
  tag?: CardTag;
  /** CHG-020, step 3 only: which Rationale part the option covers. */
  part?: OptionPart;
  quote?: string;
  sources?: number[];
  /** CHG-029: the structured part of the option (steps 9, 10 and 15 to 18). */
  meta?: OptionMeta;
}

/** Everything a provider receives. Built from the current session only (R4). */
export interface ProviderInput {
  trigger: string;
  block: Block;
  step: { id: number; name: string; purpose: string };
  previous: { step: number; stepName: string; asked: string; answer: string; kind: CardKind; meta?: OptionMeta | null }[];
  language: "en";
  /** CHG-044: 2 when Clarify's second round is asked for (one or two pairs, built on the step 0 cards). */
  clarifyRound?: 2;
}

/** CHG-007: "nothing-to-build" = a step with nothing to build from yet (CHG-029: no player, stages or pains); no provider was called. */
export type ProviderErrorCode = "unavailable" | "timeout" | "invalid-output" | "not-configured" | "nothing-to-build";

export type SimulatedMode = "normal" | "fail" | "timeout";

export interface ProviderInfo {
  id: string;
  label: string;
  models: string[];
}

export interface SettingsView {
  provider: string;
  model: string;
  simulatedMode: SimulatedMode;
  /** Masked, never the full key (R7). null when no key is stored. */
  apiKeyMasked: string | null;
  providers: ProviderInfo[];
}

export interface SettingsUpdate {
  provider?: string;
  model?: string;
  simulatedMode?: SimulatedMode;
  /** A string stores a new key, null clears it, undefined leaves it unchanged. */
  apiKey?: string | null;
}

/** CHG-022: the team-written texts that are spelling-checked when saved (besides session cards). */
export type SpellingKey =
  | "session.trigger"
  | "idea.text"
  | "solution.how"
  | "step.text"
  | "assumption.text"
  | "decision.reason"
  | "test.plan"
  | "test.criterion"
  | "test.learning"
  | "test.questions"
  | "intent.section"
  | "note.text";

/** CHG-027: a text that can get a grammar suggestion: the CHG-022 texts, and a card's question or answer. */
export type GrammarKey = SpellingKey | "card.asked" | "card.answer";

/** CHG-027: a grammar suggestion for one text: open (Use it / Keep mine), or used (Undo). */
export interface GrammarSuggestion {
  key: GrammarKey;
  id: string;
  /** The text as it was when checked (after any spelling fix). */
  typed: string;
  suggestion: string;
  state: "open" | "used";
  /** CHG-038: "translation" when the suggestion is the text in English (it replaces grammar then). */
  kind: "grammar" | "translation";
}

/** CHG-022: a spelling fix in place: what was typed, and what is stored now. */
export interface SpellingFix {
  key: SpellingKey;
  id: string;
  original: string;
  fixed: string;
}
