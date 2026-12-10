import type { DraftIntentMdInput, IntentExperiment, IntentMdPage, IntentMdProse } from "../../shared/intent.ts";
import type { MvpItem } from "../../shared/types.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import { type IdeationEngine, experimentsOf, guardrailsOf } from "./ideation-engine.ts";
import type { MergeEngine } from "./merge-engine.ts";
import type { PrioritizationEngine } from "./prioritization-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";
import type { TestingEngine } from "./testing-engine.ts";

export interface IntentMdEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

/** Block A's steps whose answers are context nodes: the request (0) and the ecosystem player (9). */
const REQUEST_STEP = 0;
const PLAYER_STEP = 9;
const MAX_QUOTES = 4;
const TO_WRITE = "_to write_";

/** CHG-046: everything the document says, gathered in code from stored data. */
export interface IntentMdFacts {
  solution: string;
  mission: string[];
  businessGoal: string[];
  productGoal: string[];
  rationale: string[];
  request: string | null;
  player: string | null;
  segment: string | null;
  opportunity: string;
  quotes: { text: string; person: string | null }[];
  usersHeard: number | null;
  steps: string[];
  features: string[];
  exclusions: string[];
  risks: { risk: string; mitigation: string | null }[];
  others: string[];
  experiments: IntentExperiment[];
  untested: { text: string; where: string }[];
  guardrails: string[];
  trail: string[];
}

/**
 * CHG-046: C5, the intent.md. The document is assembled in code from stored data; the model writes
 * two paragraphs only (checked); the text is then the PM's: saved as typed, never changed by the
 * app, replaced only by "Draft again" (the earlier text kept as a version). It marks nothing about
 * who wrote what.
 */
export class IntentMdEngine {
  private readonly errors = new Map<string, string>();
  private readonly timeoutMs: number;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly merge: MergeEngine,
    private readonly priorities: PrioritizationEngine,
    private readonly ideation: IdeationEngine,
    private readonly testing: TestingEngine,
    private readonly options: IntentMdEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 120_000;
  }

  page(productId: string): IntentMdPage {
    const product = this.store.getProduct(productId);
    if (!product) throw new EngineError(404, "Product not found");
    const decision = this.decision(productId);
    if (!decision) return { productId, blocked: "Choose the solution that goes forward in C4 first.", warning: null, document: null, versions: [], draftError: null };
    const doc = this.store.intent.currentMd(decision.id);
    const experiments = experimentsOf(this.store, productId, decision.solutionId);
    const notRun = experiments.filter((e) => !e.ran).length;
    const notMet = experiments.filter((e) => e.ran && e.met === "no").length;
    return {
      productId,
      blocked: null,
      warning: experiments.length === 0 || notRun > 0 || notMet > 0 ? { notRun, notMet, total: experiments.length } : null,
      document: doc ? { id: doc.id, text: doc.text, filename: filenameOf(product.name), updatedAt: doc.updatedAt } : null,
      versions: this.store.intent.versionsMd(decision.id).map((v) => ({ id: v.id, text: v.text, createdAt: v.createdAt, supersededAt: v.supersededAt! })),
      draftError: this.errors.get(decision.id) ?? null,
    };
  }

  /** The first draft, made once when C5 opens. */
  async prepare(productId: string): Promise<IntentMdPage> {
    const decision = this.requireDecision(productId);
    if (!this.store.intent.currentMd(decision.id)) await this.draft(productId, decision);
    return this.page(productId);
  }

  /** "Draft again" (the PM's action, confirmed on screen): a new draft; the current text becomes a version. */
  async draftAgain(productId: string): Promise<IntentMdPage> {
    const decision = this.requireDecision(productId);
    const mvp = this.ideation.board(productId).mvp;
    if (mvp && mvp.solutionId === decision.solutionId) await this.ideation.draftMvpAgain(mvp.id);
    await this.draft(productId, decision);
    return this.page(productId);
  }

  /** The PM's text, as typed. Only the current text of the current decision can change. */
  save(productId: string, documentId: string, text: string): IntentMdPage {
    const decision = this.requireDecision(productId);
    const doc = this.store.intent.getMd(documentId);
    if (!doc || doc.productId !== productId) throw new EngineError(404, "Intent document not found");
    if (doc.decisionId !== decision.id || doc.supersededAt) throw new EngineError(409, "This text is an earlier version and is read-only");
    this.store.tx(() => this.store.intent.saveMd(documentId, text));
    return this.page(productId);
  }

  /** AC-04 (spec "Where it comes from"): the document's facts, from stored data only. */
  gather(productId: string, solutionId: string): IntentMdFacts {
    const tree = this.merge.tree(productId);
    const board = this.ideation.board(productId);
    const idea = board.ideas.find((i) => i.solutionId === solutionId);
    const solution = idea?.text ?? this.store.ideation.getIdea(this.store.ideation.getSolution(solutionId)?.ideaId ?? "")?.text ?? "";
    const active = tree.nodes.filter((n) => n.status === "active");
    const texts = (kind: string) => active.filter((n) => n.kind === kind).map((n) => n.text);
    const guardrails = guardrailsOf(tree);
    const stepOf = (n: (typeof active)[number]) => n.evidence.map((e) => this.store.getCard(e.sessionId, e.cardId)?.step).find((s) => s !== undefined);
    const contextAt = (step: number) => active.find((n) => n.kind === "context" && stepOf(n) === step)?.text ?? null;
    const target = board.target ? tree.nodes.find((n) => n.id === board.target!.nodeId) : undefined;
    const mvp = board.mvp && board.mvp.solutionId === solutionId ? board.mvp : null;
    const items = (kind: MvpItem["kind"]) => (mvp?.items ?? []).filter((i) => i.kind === kind);
    const experiments = experimentsOf(this.store, productId, solutionId);
    const positions = this.store.assumptions.positions(productId);
    const tested = new Set(experiments.filter((e) => e.ran).map((e) => e.assumption));
    const untested = this.store.assumptions
      .list(productId)
      .filter((a) => a.solutionIds.includes(solutionId) && !tested.has(a.text))
      .map((a) => {
        const p = positions.get(a.id);
        const where = p?.importance && p.evidence ? `${p.importance === "high" ? "important" : "less important"}, ${p.evidence} evidence` : "not placed";
        return { text: a.text, where: `${where}, not run yet` };
      });
    const log = this.priorities.log(productId);
    const decision = this.decision(productId);
    const others = board.ideas.filter((i) => i.chosen && i.solutionId && i.solutionId !== solutionId).map((i) => i.text);
    const trail = [
      ...(log.target ? [`${log.target.createdAt.slice(0, 10)}, target: “${log.target.nodeText}”, because: ${log.target.reason}`] : []),
      ...(decision ? [`${decision.createdAt.slice(0, 10)}, solution going forward: “${solution}”, because: ${decision.reason}`] : []),
      ...(others.length ? [`Also compared: ${others.join("; ")}`] : []),
    ];
    return {
      solution,
      mission: texts("mission"),
      businessGoal: texts("goal"),
      productGoal: texts("outcome"),
      rationale: active.filter((n) => n.kind === "rationale" && !guardrails.includes(n.text)).map((n) => n.text),
      request: contextAt(REQUEST_STEP),
      player: contextAt(PLAYER_STEP),
      segment: mvp?.segment ?? null,
      opportunity: board.target?.text ?? "",
      quotes: (target?.evidence ?? []).filter((e) => e.role === "user").slice(0, MAX_QUOTES).map((e) => ({ text: e.quote, person: e.person })),
      usersHeard: board.target?.counter?.users ?? null,
      steps: this.store.ideation.listSteps(solutionId).map((s) => s.text),
      features: items("feature").map((i) => i.text),
      exclusions: items("exclusion").map((i) => i.text),
      risks: items("risk").map((i) => ({ risk: i.text, mitigation: i.mitigation })),
      others,
      experiments,
      untested,
      guardrails,
      trail,
    };
  }

  /** AC-03: what draftIntentMd receives: Block A's answers, the target, the solution and its own experiments. */
  input(f: IntentMdFacts): DraftIntentMdInput {
    const context = [
      ...(f.request ? [{ label: "Request", text: f.request }] : []),
      ...f.mission.map((text) => ({ label: "Mission", text })),
      ...f.businessGoal.map((text) => ({ label: "Business goal", text })),
      ...f.rationale.map((text) => ({ label: "Rationale", text })),
      ...f.productGoal.map((text) => ({ label: "Product goal", text })),
      ...(f.player ? [{ label: "Ecosystem player chosen", text: f.player }] : []),
      ...(f.segment ? [{ label: "Target segment", text: f.segment }] : []),
    ];
    return { context, opportunity: f.opportunity, quotes: f.quotes.map((q) => q.text), solution: f.solution, steps: f.steps, experiments: f.experiments };
  }

  private async draft(productId: string, decision: { id: string; solutionId: string }): Promise<void> {
    const facts = this.gather(productId, decision.solutionId);
    let prose: IntentMdProse | null = null;
    const provider = this.registry.get(this.settings.providerId());
    if (provider.draftIntentMd) {
      const input = this.input(facts);
      const started = Date.now();
      let outcome: ProviderCallLog["outcome"] = "ok";
      try {
        const once = () => withTimeout(provider.draftIntentMd!(input, this.settings.callOptions()), this.timeoutMs);
        try {
          prose = await once();
        } catch (err) {
          if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
          prose = await once();
        }
        this.errors.delete(decision.id);
      } catch (err) {
        const e = err instanceof ProviderError ? err : new ProviderError("unavailable", "The model could not write the paragraphs.");
        outcome = e.code;
        this.errors.set(decision.id, e.message);
      } finally {
        this.options.onProviderCall?.({ provider: this.settings.providerId(), model: this.settings.callOptions().model, step: -1, purpose: "intent-md", durationMs: Date.now() - started, outcome });
      }
    }
    const text = buildIntentMd(facts, prose, { id: intentId(this.store.intent.numberMd(productId, decision.id)) });
    this.store.tx(() => this.store.intent.putMd(productId, decision.id, text));
  }

  /** CHG-046: the one decision (C4's Go forward records it), when it chose a solution. */
  /** CHG-049: the current decision has its intent.md (C5 done, for the product bar). */
  drafted(productId: string): boolean {
    const d = this.decision(productId);
    return !!d && this.store.intent.currentMd(d.id) !== null;
  }

  private decision(productId: string): { id: string; solutionId: string; reason: string; createdAt: string } | null {
    const current = this.testing.page(productId, null).current;
    return current?.solutionId ? { id: current.id, solutionId: current.solutionId, reason: current.reason, createdAt: current.createdAt } : null;
  }

  private requireDecision(productId: string) {
    if (!this.store.getProduct(productId)) throw new EngineError(404, "Product not found");
    const d = this.decision(productId);
    if (!d) throw new EngineError(409, "Choose the solution that goes forward in C4 first.");
    return d;
  }
}

/** A result as the document says it, in the team's words. */
function resultOf(e: IntentExperiment): string {
  if (!e.ran) return "Not run yet.";
  const met = e.met === "yes" ? "Met" : e.met === "no" ? "Not met" : e.met === "unclear" ? "Unclear" : "Run";
  return `${met}${e.outcome ? `: ${e.outcome}` : "."}`;
}

/**
 * CHG-046: the intent.md text, built in code. The model's two paragraphs go where they belong;
 * without them the document still holds every fact. Nothing says who wrote what.
 */
export function buildIntentMd(f: IntentMdFacts, prose: IntentMdProse | null, meta: { id: string }): string {
  const out: string[] = [...frontMatter(meta.id, f.solution), "", `# Intent: ${f.solution}`, ""];
  const list = (items: string[], empty = TO_WRITE) => (items.length ? items.map((i) => `- ${i}`) : [`- ${empty}`]);

  out.push("## 0. Context", "");
  for (const m of f.mission) out.push(`- **Mission:** ${m}`);
  for (const g of f.businessGoal) out.push(`- **Business goal:** ${g}`);
  for (const g of f.productGoal) out.push(`- **Product goal:** ${g}`);
  if (!f.mission.length && !f.businessGoal.length && !f.productGoal.length) out.push(`- ${TO_WRITE}`);
  out.push("");
  if (prose) out.push(`**How we got here.** ${prose.howWeGotHere}`, "");
  else {
    const parts = [f.request && `Request: ${f.request}`, ...f.rationale.map((r) => `Rationale: ${r}`), f.player && `Ecosystem player: ${f.player}`, f.segment && `Target segment: ${f.segment}`].filter(Boolean) as string[];
    out.push("**How we got here.**", "", ...list(parts), "");
  }

  out.push("## 1. Value proposition and goal", "", `**Problem.** ${f.opportunity || TO_WRITE}`, "");
  for (const q of f.quotes) out.push(`> “${q.text}”${q.person ? ` (${q.person}, user)` : ""}`, "");
  out.push(`**Main hypothesis.** ${prose?.hypothesis ?? TO_WRITE}`, "");
  if (f.experiments.length) out.push(...f.experiments.map((e) => `- ${e.assumption} ${resultOf(e)}`), "");
  out.push(`**Early adopters.** ${f.segment ?? TO_WRITE}${f.usersHeard ? ` (${f.usersHeard} ${f.usersHeard === 1 ? "user" : "users"} heard from)` : ""}`, "");

  out.push('## 2. Core features (the "yes")', "");
  const features = f.features.length ? f.features : f.steps;
  out.push(...(features.length ? features.map((x, i) => `${i + 1}. ${x}`) : [`- ${TO_WRITE}`]), "");
  if (f.features.length && f.steps.some((s) => !f.features.includes(s))) out.push("Main flow (story map):", "", ...f.steps.map((s, i) => `${i + 1}. ${s}`), "");

  out.push('## 3. Explicit exclusions (the "no")', "", ...list([...f.exclusions, ...(f.others.length ? [`Kept, not now: ${f.others.join("; ")}`] : [])]), "");

  out.push("## 4. Success metrics", "");
  out.push(...f.experiments.map((e) => `- ${e.criterion || TO_WRITE}${e.originalCriterion ? ` (agreed before: ${e.originalCriterion})` : ""}. Result: ${resultOf(e)}`));
  for (const g of f.productGoal) out.push(`- Product goal: ${g}`);
  out.push(`- Decision threshold (pivot / iterate / scale): ${TO_WRITE}`, "");

  out.push("## 5. Risks and assumptions", "");
  const risks = [
    ...f.untested.map((a) => `${a.text} (${a.where})`),
    ...f.risks.map((r) => `${r.risk}${r.mitigation ? ` Mitigation: ${r.mitigation}` : ""}`),
    ...f.guardrails.map((g) => `Guardrail: ${g}`),
  ];
  out.push(...list(risks), "");

  out.push("## 6. Timebox and resources", "", `- Deadline: ${TO_WRITE}`, `- Team and tools: ${TO_WRITE}`, `- Budget: ${TO_WRITE}`, "");

  out.push("## Decision trail", "", ...list(f.trail), "");
  return out.join("\n");
}

/** "INTENT-001": the document's id, numbered per product. */
export function intentId(n: number): string {
  return `INTENT-${String(n).padStart(3, "0")}`;
}

/**
 * The owner's header: id, title, status and owner. Status starts as draft (the PM sets approved);
 * the owner is left for the PM to write, since the app does not know who it is.
 */
function frontMatter(id: string, title: string): string[] {
  return ["---", `id: ${id}`, `title: ${JSON.stringify(title)}`, "status: draft # draft | approved", 'owner: "" # name or role of the person responsible', "---"];
}

function filenameOf(productName: string): string {
  const slug = productName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug ? `intent-${slug}.md` : "intent.md";
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
