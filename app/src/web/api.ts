import type { LaterChoice } from "../shared/regenerate.ts";
import type { IntentMdPage } from "../shared/intent.ts";
import type { BoardOp, Factor, FactorLevel } from "../shared/board.ts";
import type { StoryPart } from "../shared/steps.ts";
import type {
  Lever,
  C4Board,
  Met,
  OptionMeta,
  AssumptionCategory,
  AssumptionMap,
  EvidenceLevel,
  Importance,
  AssumptionsBoard,
  Block,
  CardTag,
  Criterion,
  DecisionLog,
  IdeaType,
  IdeationBoard,
  BlockCProgress,
  ProductProgress,
  Level,
  MvpItemKind,
  WallView,
  MergePlacement,
  PrioritizationLevel,
  RatingValue,
  MergeReview,
  Product,
  ProductNote,
  OstView,
  ProductTree,
  SessionSummary,
  SessionView,
  SettingsUpdate,
  Solution,
  SettingsView,
  TestingPage,
  TestType,
  Verdict,
  LearningDecision,
} from "../shared/types.ts";
import type { GoBackPhase, GoBackPreview, UndoMergePreview, GrammarKey, GrammarSuggestion, SpellingFix, SpellingKey } from "../shared/types.ts";
import type { IntentPage, IntentSectionKey } from "../shared/intent.ts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** CHG-013b: a test card as sent; N or M may be missing so the server can name it (AC-02). */
export interface TestCard {
  type: TestType;
  plan: string;
  participants: string;
  criterion: { text: string; n: number | null; m: number | null };
}

const q = (solutionId: string | null) => (solutionId ? `?solution=${solutionId}` : "");

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  /** CHG-022: spelling fixes of team-written texts, and their undo. */
  spellingFixes: () => request<SpellingFix[]>("GET", "/api/spelling/fixes"),
  undoTextSpelling: (key: SpellingKey, id: string) => request<SpellingFix[]>("POST", "/api/spelling/undo", { key, id }),
  /** CHG-027: grammar suggestions: Use it, Keep mine, Undo. */
  grammar: () => request<GrammarSuggestion[]>("GET", "/api/grammar"),
  useGrammar: (key: GrammarKey, id: string) => request<GrammarSuggestion[]>("POST", "/api/grammar/use", { key, id }),
  keepGrammar: (key: GrammarKey, id: string) => request<GrammarSuggestion[]>("POST", "/api/grammar/keep", { key, id }),
  undoGrammar: (key: GrammarKey, id: string) => request<GrammarSuggestion[]>("POST", "/api/grammar/undo", { key, id }),
  listProducts: () => request<Product[]>("GET", "/api/products"),
  createProduct: (name: string) => request<Product>("POST", "/api/products", { name }),
  getProduct: (id: string) => request<{ product: Product; sessions: SessionSummary[] }>("GET", `/api/products/${id}`),
  createSession: (productId: string, person: string, trigger: string, entryBlock: Block, userTypeNodeId?: string | null) =>
    request<SessionView>("POST", `/api/products/${productId}/sessions`, userTypeNodeId ? { person, trigger, entryBlock, userTypeNodeId } : { person, trigger, entryBlock }),
  setUserType: (id: string, userTypeNodeId: string | null) => request<{ session: SessionSummary }>("PATCH", `/api/sessions/${id}`, { userTypeNodeId }),
  resolveConflict: (id: string) => request<ProductTree>("POST", `/api/conflicts/${id}/resolve`),
  reopenConflict: (id: string) => request<ProductTree>("POST", `/api/conflicts/${id}/reopen`),
  deleteProduct: (id: string) => request<{ deleted: { sessions: number } }>("DELETE", `/api/products/${id}`),
  deleteSession: (id: string) => request<unknown>("DELETE", `/api/sessions/${id}`),
  getSession: (id: string) => request<SessionView>("GET", `/api/sessions/${id}`),
  /** CHG-025: another user of the same type, or a new round for another user type. */
  nextInterview: (id: string, person: string, trigger: string) => request<SessionView>("POST", `/api/sessions/${id}/next-interview`, { person, trigger }),
  newRound: (id: string, person: string, trigger: string) => request<SessionView>("POST", `/api/sessions/${id}/new-round`, { person, trigger }),
  /** CHG-026: the stakeholder's note of a round, and a product's notes. */
  /** CHG-034: who the PM talks to in Block B of a session that started in Block A. */
  setUserPerson: (id: string, person: string) => request<SessionView>("PUT", `/api/sessions/${id}/user-person`, { person }),
  saveNote: (id: string, text: string) => request<SessionView>("PUT", `/api/sessions/${id}/note`, { text }),
  stakeholderNotes: (productId: string) => request<ProductNote[]>("GET", `/api/products/${productId}/stakeholder-notes`),
  suggestions: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/suggestions`),
  toggleTick: (id: string, index: number) => request<SessionView>("POST", `/api/sessions/${id}/ticks`, { index }),
  /** CHG-020: writes (or rewrites) the Rationale thesis. */
  writeThesis: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/thesis`),
  /** CHG-019: Change my pick. */
  unpick: (id: string, index: number) => request<SessionView>("POST", `/api/sessions/${id}/unpick`, { index }),
  /** CHG-039: the story interview's chips: the PM's mark, and Retry. */
  setStoryPart: (id: string, part: StoryPart, covered: boolean) => request<SessionView>("PUT", `/api/sessions/${id}/story-check/parts`, { part, covered }),
  judgeStory: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/story-check`),
  /** CHG-040a: one change on the trio's interview board, and Finish. */
  board: (id: string, op: BoardOp) => request<SessionView>("POST", `/api/sessions/${id}/board`, op),
  finishBoard: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/board/finish`),
  /** CHG-035: the bin on a card of the current step. */
  removeCard: (id: string, cardId: string) => request<SessionView>("DELETE", `/api/sessions/${id}/cards/${cardId}`),
  addAnswer: (id: string, answer: string, ownQuestion?: string) =>
    request<SessionView>("POST", `/api/sessions/${id}/answers`, ownQuestion ? { answer, ownQuestion } : { answer }),
  editCard: (id: string, cardId: string, asked: string, answer: string, tag?: CardTag | null, meta?: OptionMeta | null) =>
    request<SessionView>("PATCH", `/api/sessions/${id}/cards/${cardId}`, { asked, answer, ...(tag === undefined ? {} : { tag }), ...(meta === undefined ? {} : { meta }) }),
  undoSpelling: (id: string, cardId: string) => request<SessionView>("POST", `/api/sessions/${id}/cards/${cardId}/undo-spelling`),
  stillFine: (id: string, cardId: string) => request<SessionView>("POST", `/api/sessions/${id}/cards/${cardId}/still-fine`),
  refreshStory: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/story`),
  refreshSummary: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/summary`),
  closeSession: (id: string) => request<{ session: SessionSummary }>("POST", `/api/sessions/${id}/close`),
  reopenSession: (id: string) => request<{ session: SessionSummary }>("POST", `/api/sessions/${id}/reopen`),
  startMerge: (id: string) => request<MergeReview>("POST", `/api/sessions/${id}/merge`),
  /** CHG-049: the merge as it is, without starting it (View merge of a merged session). */
  getMerge: (id: string) => request<MergeReview>("GET", `/api/sessions/${id}/merge`),
  decideMerge: (id: string, cardId: string, decision: "accepted" | "moved" | "rejected", moved?: MergePlacement) =>
    request<MergeReview>("PATCH", `/api/sessions/${id}/merge/items/${cardId}`, moved ? { decision, moved } : { decision }),
  finishMerge: (id: string) => request<ProductTree>("POST", `/api/sessions/${id}/merge/finish`),
  /** CHG-040b: the merge board. */
  setMergeMoment: (id: string, key: string) => request<MergeReview>("PUT", `/api/sessions/${id}/merge/moment`, { key }),
  setMergeTarget: (id: string, key: string, reason?: string) => request<MergeReview>("PUT", `/api/sessions/${id}/merge/target`, reason === undefined ? { key } : { key, reason }),
  setMergeFactor: (id: string, key: string, factor: Factor, level: FactorLevel | null) => request<MergeReview>("PUT", `/api/sessions/${id}/merge/factor`, { key, factor, level }),
  retryMergePick: (id: string) => request<MergeReview>("POST", `/api/sessions/${id}/merge/pick`),
  finishMergeBoard: (id: string) => request<{ productId: string; nodeId: string }>("POST", `/api/sessions/${id}/merge/board-finish`),
  productTree: (id: string) => request<ProductTree>("GET", `/api/products/${id}/tree`),
  ost: (id: string) => request<OstView>("GET", `/api/products/${id}/ost`),
  prioritization: (productId: string, parentId: string | null) =>
    request<PrioritizationLevel>("GET", `/api/products/${productId}/prioritization?parent=${encodeURIComponent(parentId ?? "none")}`),
  rate: (nodeId: string, criterion: Criterion, value: RatingValue | null) => request<unknown>("PUT", `/api/nodes/${nodeId}/ratings/${criterion}`, { value }),
  choose: (productId: string, nodeId: string, reason: string) => request<DecisionLog>("POST", `/api/products/${productId}/decisions`, { nodeId, reason }),
  decisions: (productId: string) => request<DecisionLog>("GET", `/api/products/${productId}/decisions`),
  ideation: (productId: string) => request<IdeationBoard>("GET", `/api/products/${productId}/ideation`),
  addIdea: (productId: string, text: string, type: IdeaType | null, author?: string, lever?: Lever | null, answers?: number | null) =>
    request<IdeationBoard>("POST", `/api/products/${productId}/ideas`, { text, type, ...(author ? { author } : {}), ...(lever !== undefined ? { lever } : {}), ...(answers ? { answers } : {}) }),
  /** CHG-042a: the lever wall. */
  prepareIdeation: (productId: string) => request<IdeationBoard>("POST", `/api/products/${productId}/ideation/prepare`),
  setHmw: (productId: string, text: string) => request<IdeationBoard>("PUT", `/api/products/${productId}/ideation/hmw`, { text }),
  rewriteHmw: (productId: string) => request<IdeationBoard>("POST", `/api/products/${productId}/ideation/hmw`),
  pickIdeasAgain: (productId: string) => request<IdeationBoard>("POST", `/api/products/${productId}/ideation/pick`),
  recritique: (productId: string) => request<IdeationBoard>("POST", `/api/products/${productId}/ideation/critique`),
  placeIdea: (id: string, fields: { lever?: Lever | null; answers?: number | null }) => request<IdeationBoard>("PUT", `/api/ideas/${id}/place`, fields),
  updateIdea: (id: string, fields: { text?: string; type?: IdeaType | null; chosen?: boolean }) => request<IdeationBoard>("PATCH", `/api/ideas/${id}`, fields),
  deleteIdea: (id: string) => request<IdeationBoard>("DELETE", `/api/ideas/${id}`),
  explore: (productId: string) => request<IdeationBoard>("POST", `/api/products/${productId}/explore`),
  solution: (id: string) => request<Solution>("GET", `/api/solutions/${id}`),
  draftAgain: (id: string) => request<Solution>("POST", `/api/solutions/${id}/draft`),
  editHow: (id: string, text: string) => request<Solution>("PUT", `/api/solutions/${id}/how`, { text }),
  addStep: (id: string, text: string) => request<Solution>("POST", `/api/solutions/${id}/steps`, { text }),
  reorderSteps: (id: string, ids: string[]) => request<Solution>("PUT", `/api/solutions/${id}/steps/order`, { ids }),
  editStep: (id: string, text: string) => request<Solution>("PUT", `/api/steps/${id}`, { text }),
  deleteStep: (id: string) => request<Solution>("DELETE", `/api/steps/${id}`),
  // CHG-030: Block C.
  wall: (productId: string) => request<WallView>("GET", `/api/products/${productId}/wall`),
  blockC: (productId: string) => request<BlockCProgress>("GET", `/api/products/${productId}/block-c`),
  /** CHG-049: the product bar. */
  progress: (productId: string) => request<ProductProgress>("GET", `/api/products/${productId}/progress`),
  /** CHG-050: what going back to C2 or C4 will do, and doing it. */
  goBackPreview: (productId: string, phase: GoBackPhase) => request<GoBackPreview>("GET", `/api/products/${productId}/go-back/${phase}`),
  goBack: (productId: string, phase: GoBackPhase) => request<GoBackPreview>("POST", `/api/products/${productId}/go-back/${phase}`),
  /** CHG-050 part 3: going back to a step of a closed session (undoing its merge when merged). */
  undoMergePreview: (id: string, step: number) => request<UndoMergePreview>("GET", `/api/sessions/${id}/undo-merge?step=${step}`),
  undoMerge: (id: string, step: number) => request<SessionView>("POST", `/api/sessions/${id}/undo-merge`, { step }),
  rateSolution: (id: string, field: "impact" | "effort", level: Level, why: string) => request<Solution>("PUT", `/api/solutions/${id}/rating/${field}`, { level, why }),
  chooseMvp: (productId: string, solutionId: string, reason: string) => request<IdeationBoard>("POST", `/api/products/${productId}/mvp`, { solutionId, reason }),
  draftMvpAgain: (mvpId: string) => request<IdeationBoard>("POST", `/api/mvps/${mvpId}/draft`),
  setMvpSegment: (mvpId: string, segment: string) => request<IdeationBoard>("PUT", `/api/mvps/${mvpId}/segment`, { segment }),
  editClosingLine: (mvpId: string, text: string) => request<IdeationBoard>("PUT", `/api/mvps/${mvpId}/closing-line`, { text }),
  addMvpItem: (mvpId: string, kind: MvpItemKind, text: string, mitigation?: string | null) => request<IdeationBoard>("POST", `/api/mvps/${mvpId}/items`, { kind, text, ...(mitigation !== undefined ? { mitigation } : {}) }),
  editMvpItem: (id: string, text: string, mitigation?: string | null) => request<IdeationBoard>("PUT", `/api/mvp-items/${id}`, { text, ...(mitigation !== undefined ? { mitigation } : {}) }),
  deleteMvpItem: (id: string) => request<IdeationBoard>("DELETE", `/api/mvp-items/${id}`),
  riskToAssumption: (id: string, category: AssumptionCategory) => request<IdeationBoard>("POST", `/api/mvp-items/${id}/assumption`, { category }),
  assumptionsBoard: (productId: string, solutionId: string | null) =>
    request<AssumptionsBoard>("GET", `/api/products/${productId}/assumptions${solutionId ? `?solution=${solutionId}` : ""}`),
  addSolutionAssumption: (
    productId: string,
    body: { solutionId: string; text: string; category: AssumptionCategory; origin: "team" | "guide" | "devil"; exercise: "walk" | "premortem" | "check"; stepId?: string | null },
  ) => request<{ board: AssumptionsBoard; addedId: string }>("POST", `/api/products/${productId}/assumptions`, body),
  addStrategyAssumption: (productId: string, solutionId: string, nodeId: string) =>
    request<AssumptionsBoard>("POST", `/api/products/${productId}/assumptions/strategy`, { solutionId, nodeId }),
  updateAssumption: (id: string, solutionId: string, text: string, category: AssumptionCategory) =>
    request<AssumptionsBoard>("PUT", `/api/assumptions/${id}?solution=${solutionId}`, { text, category }),
  deleteAssumption: (id: string, solutionId: string, confirmed = false) =>
    request<AssumptionsBoard>("DELETE", `/api/assumptions/${id}?solution=${solutionId}${confirmed ? "&confirm=1" : ""}`),
  linkAssumption: (id: string, otherSolutionId: string, linked: boolean, solutionId: string) =>
    request<AssumptionsBoard>("PUT", `/api/assumptions/${id}/solutions/${otherSolutionId}?solution=${solutionId}`, { linked }),
  mergeAssumption: (id: string, into: string, solutionId: string) => request<AssumptionsBoard>("POST", `/api/assumptions/${id}/merge?solution=${solutionId}`, { into }),
  suggestAssumptions: (productId: string, solutionId: string) => request<AssumptionsBoard>("POST", `/api/products/${productId}/solutions/${solutionId}/suggest-assumptions`),
  preMortem: (productId: string, solutionId: string) => request<AssumptionsBoard>("POST", `/api/products/${productId}/solutions/${solutionId}/pre-mortem`),
  assumptionMap: (productId: string, solutionId: string | null) => request<AssumptionMap>("GET", `/api/products/${productId}/map${solutionId ? `?solution=${solutionId}` : ""}`),
  placeAssumption: (id: string, importance: Importance | null, evidence: EvidenceLevel | null, solutionId: string | null) =>
    request<AssumptionMap>("PUT", `/api/assumptions/${id}/position${solutionId ? `?solution=${solutionId}` : ""}`, { importance, evidence }),
  setTestFirst: (id: string, testFirst: boolean, solutionId: string | null) =>
    request<AssumptionMap>("PUT", `/api/assumptions/${id}/test-first${solutionId ? `?solution=${solutionId}` : ""}`, { testFirst }),
  testing: (productId: string, solutionId: string | null) => request<TestingPage>("GET", `/api/products/${productId}/tests${q(solutionId)}`),
  addTest: (assumptionId: string, card: TestCard, solutionId: string | null) => request<TestingPage>("POST", `/api/assumptions/${assumptionId}/tests${q(solutionId)}`, card),
  suggestTests: (assumptionId: string, solutionId: string | null) => request<TestingPage>("POST", `/api/assumptions/${assumptionId}/test-ideas${q(solutionId)}`),
  useTestIdea: (assumptionId: string, index: number, solutionId: string | null) =>
    request<TestingPage>("POST", `/api/assumptions/${assumptionId}/test-ideas/${index}/use${q(solutionId)}`),
  updateTest: (testId: string, card: TestCard, changeCriterion: boolean, solutionId: string | null) =>
    request<TestingPage>("PUT", `/api/tests/${testId}${q(solutionId)}`, { ...card, changeCriterion }),
  startTest: (testId: string, solutionId: string | null) => request<TestingPage>("POST", `/api/tests/${testId}/start${q(solutionId)}`),
  learnTest: (testId: string, result: { n: number; m: number; learning: string; verdict: Verdict; decision: LearningDecision | null; questionsReason: string | null }, solutionId: string | null) =>
    request<TestingPage>("POST", `/api/tests/${testId}/learn${q(solutionId)}`, result),
  setDecision: (testId: string, decision: LearningDecision, solutionId: string | null) => request<TestingPage>("PUT", `/api/tests/${testId}/decision${q(solutionId)}`, { decision }),
  setQuestions: (testId: string, reason: string | null, solutionId: string | null) => request<TestingPage>("PUT", `/api/tests/${testId}/questions${q(solutionId)}`, { reason }),
  moveToSomeEvidence: (testId: string, solutionId: string | null) => request<TestingPage>("POST", `/api/tests/${testId}/move-to-some-evidence${q(solutionId)}`),
  addTestToTree: (testId: string, person: string, statements: { statement: string; quote: string }[]) =>
    request<{ sessionId: string }>("POST", `/api/tests/${testId}/to-tree`, { person, statements }),
  restoreSolution: (productId: string, solutionId: string) => request<TestingPage>("POST", `/api/products/${productId}/solutions/${solutionId}/restore`),
  setVerdict: (testId: string, verdict: Verdict, solutionId: string | null) => request<TestingPage>("PUT", `/api/tests/${testId}/verdict${q(solutionId)}`, { verdict }),
  // CHG-043: C4.
  c4: (productId: string) => request<C4Board>("GET", `/api/products/${productId}/c4`),
  prepareC4: (productId: string) => request<C4Board>("POST", `/api/products/${productId}/c4/prepare`),
  pickCriticalAgain: (productId: string) => request<C4Board>("POST", `/api/products/${productId}/c4/pick`),
  addC4Assumption: (productId: string, solutionId: string, category: AssumptionCategory, text: string) => request<C4Board>("POST", `/api/products/${productId}/c4/assumptions`, { solutionId, category, text }),
  /** CHG-053: the table's suggestions. */
  suggestC4: (productId: string, solutionId?: string) => request<C4Board>("POST", `/api/products/${productId}/c4/suggest`, solutionId ? { solutionId } : {}),
  addC4Suggestion: (productId: string, solutionId: string, category: AssumptionCategory) => request<C4Board>("POST", `/api/products/${productId}/c4/suggestions`, { solutionId, category }),
  preMortemC4: (productId: string, solutionId: string, text: string, category: AssumptionCategory) => request<C4Board>("POST", `/api/products/${productId}/c4/premortem`, { solutionId, text, category }),
  placeC4: (productId: string, id: string, importance: Importance | null, evidence: EvidenceLevel | null) => request<C4Board>("PUT", `/api/products/${productId}/c4/assumptions/${id}/place`, { importance, evidence }),
  tickC4: (productId: string, id: string, ticked: boolean) => request<C4Board>("PUT", `/api/products/${productId}/c4/assumptions/${id}/tick`, { ticked }),
  setExperiment: (productId: string, testId: string, plan: string, criterion: { text: string; n: number; m: number }) => request<C4Board>("PUT", `/api/products/${productId}/c4/tests/${testId}`, { plan, criterion }),
  setOutcome: (productId: string, testId: string, outcome: string | null, met: Met | null) => request<C4Board>("PUT", `/api/products/${productId}/c4/tests/${testId}/outcome`, { outcome, met }),
  goForward: (productId: string, solutionId: string, reason: string) => request<C4Board>("POST", `/api/products/${productId}/c4/go-forward`, { solutionId, reason }),
  intent: (productId: string, documentId: string | null) =>
    request<IntentPage>("GET", `/api/products/${productId}/intent${documentId ? `?document=${documentId}` : ""}`),
  readyToBuild: (productId: string) => request<IntentPage>("POST", `/api/products/${productId}/intent`),
  retryIntent: (documentId: string) => request<IntentPage>("POST", `/api/intent/${documentId}/retry`),
  intentFromFacts: (documentId: string) => request<IntentPage>("POST", `/api/intent/${documentId}/from-facts`),
  draftIntentAgain: (documentId: string) => request<IntentPage>("POST", `/api/intent/${documentId}/draft-again`),
  editIntent: (documentId: string, key: IntentSectionKey, text: string) => request<IntentPage>("PUT", `/api/intent/${documentId}/sections/${key}`, { text }),
  // CHG-046: C5, the intent.md.
  intentMd: (productId: string) => request<IntentMdPage>("GET", `/api/products/${productId}/intent-md`),
  prepareIntentMd: (productId: string) => request<IntentMdPage>("POST", `/api/products/${productId}/intent-md/prepare`),
  draftIntentMdAgain: (productId: string) => request<IntentMdPage>("POST", `/api/products/${productId}/intent-md/draft-again`),
  saveIntentMd: (productId: string, docId: string, text: string) => request<IntentMdPage>("PUT", `/api/products/${productId}/intent-md/${docId}`, { text }),
  intentMarkdown: (documentId: string) => request<{ filename: string; markdown: string }>("GET", `/api/intent/${documentId}/markdown`),
  chooseSolution: (productId: string, solutionId: string | null, reason: string) =>
    request<TestingPage>("POST", `/api/products/${productId}/solution-decisions`, { solutionId, reason }),
  evidenceHint: (id: string, solutionId: string | null) => request<AssumptionMap>("POST", `/api/assumptions/${id}/hint${solutionId ? `?solution=${solutionId}` : ""}`),
  next: (id: string, later?: LaterChoice) => request<SessionView>("POST", `/api/sessions/${id}/next`, later ? { later } : undefined),
  skip: (id: string, later?: LaterChoice) => request<SessionView>("POST", `/api/sessions/${id}/skip`, later ? { later } : undefined),
  previous: (id: string) => request<SessionView>("POST", `/api/sessions/${id}/previous`),
  goTo: (id: string, step: number) => request<SessionView>("POST", `/api/sessions/${id}/go-to`, { step }),
  getSettings: () => request<SettingsView>("GET", "/api/settings"),
  updateSettings: (update: SettingsUpdate) => request<SettingsView>("PUT", "/api/settings", update),
};
