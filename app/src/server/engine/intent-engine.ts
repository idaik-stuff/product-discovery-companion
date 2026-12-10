import { INTENT_SECTIONS, INTENT_SECTION_LABEL, factLine, type DraftIntentInput, type IntentDocument, type IntentFact, type IntentPage, type IntentSectionKey } from "../../shared/intent.ts";
import { TEST_TYPE_LABEL, VERDICT_LABEL, criterionMet } from "../../shared/testing.ts";
import type { TreeNode } from "../../shared/types.ts";
import { factsAsSections } from "../providers/intent.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { StoredIntentDocument } from "../storage/intent-store.ts";
import type { Store } from "../storage/store.ts";
import { guardrailsOf } from "./ideation-engine.ts";
import type { MergeEngine } from "./merge-engine.ts";
import type { PrioritizationEngine } from "./prioritization-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";
import type { TestingEngine } from "./testing-engine.ts";

export interface IntentEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

const WHY_KINDS: readonly TreeNode["kind"][] = ["mission", "goal", "rationale", "outcome"];
const WHY_LABEL: Partial<Record<TreeNode["kind"], string>> = { mission: "Mission", goal: "Business goal", rationale: "Rationale", outcome: "Product outcome" };
const MAX_QUOTES = 6;

/**
 * CHG-014: the intent document. Process in code: the facts per section are gathered from stored
 * data; the Guide only words them (checked), once per document; the PM's edits are never
 * overwritten; a new solution decision starts a new document; export is Markdown.
 */
export class IntentEngine {
  private readonly errors = new Map<string, string>();
  private readonly timeoutMs: number;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly merge: MergeEngine,
    private readonly priorities: PrioritizationEngine,
    private readonly testing: TestingEngine,
    private readonly options: IntentEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 180_000;
  }

  /** The current document (or why there is none), the evidence changes, and earlier documents. No model call. */
  page(productId: string, documentId: string | null = null): IntentPage {
    if (!this.store.getProduct(productId)) throw new EngineError(404, "Product not found");
    const current = this.currentDecision(productId);
    const docs = this.store.intent.list(productId);
    const shown = documentId ? docs.find((d) => d.id === documentId) : current ? docs.find((d) => d.decisionId === current.id) : undefined;
    if (documentId && !shown) throw new EngineError(404, "Intent document not found");
    const blocked = current ? null : "Choose the solution that goes forward on the testing page first.";
    const document = shown ? this.view(shown, current?.id ?? null) : null;
    const changes = document && document.current && document.sections.length > 0 ? this.changes(shown!) : [];
    return {
      productId,
      blocked: documentId ? null : blocked,
      document,
      changes,
      draftError: shown ? (this.errors.get(shown.id) ?? null) : null,
      earlier: docs.filter((d) => d.id !== shown?.id).map((d) => ({ id: d.id, title: this.titleOf(d.decisionId), createdAt: d.createdAt })),
    };
  }

  /** AC-01, AC-08, AC-10: Ready to build: the document of the current decision, drafted once. */
  async ready(productId: string): Promise<IntentPage> {
    const decision = this.currentDecision(productId);
    if (!decision) throw new EngineError(409, "Choose the solution that goes forward on the testing page first.");
    let doc = this.store.intent.byDecision(decision.id);
    if (!doc) {
      const facts = this.gather(productId, decision.solutionId);
      const id = this.store.tx(() => this.store.intent.create(productId, decision.id, facts));
      doc = this.store.intent.get(id)!;
    }
    if (this.store.intent.sections(doc.id).length === 0) await this.draft(doc);
    return this.page(productId);
  }

  /** Retry after a failed draft. */
  async retry(documentId: string): Promise<IntentPage> {
    const doc = this.requireCurrent(documentId);
    await this.draft(doc);
    return this.page(doc.productId);
  }

  /** AC-05: Start from the facts: each section filled with its own facts, in code. Edited sections stay. */
  fromFacts(documentId: string): IntentPage {
    const doc = this.requireCurrent(documentId);
    this.write(doc, factsAsSections(this.input(doc)));
    this.errors.delete(doc.id);
    return this.page(doc.productId);
  }

  /** AC-09: the facts are gathered again and the sections not edited are drafted again. */
  async draftAgain(documentId: string): Promise<IntentPage> {
    const doc = this.requireCurrent(documentId);
    const facts = this.gather(doc.productId, this.solutionOf(doc));
    this.store.tx(() => this.store.intent.setFacts(doc.id, facts));
    await this.draft(this.store.intent.get(doc.id)!);
    return this.page(doc.productId);
  }

  /** AC-07: the PM's edit. */
  edit(documentId: string, key: IntentSectionKey, text: string): IntentPage {
    const doc = this.requireCurrent(documentId);
    if (!INTENT_SECTIONS.includes(key)) throw new EngineError(404, "No such section");
    if (!this.store.intent.sections(doc.id).some((s) => s.key === key)) throw new EngineError(409, "Draft the document first");
    this.store.tx(() => this.store.intent.edit(doc.id, key, text.trim()));
    return this.page(doc.productId);
  }

  /** AC-11: the document as Markdown, with the cited facts as Sources. */
  markdown(documentId: string): { filename: string; markdown: string } {
    const doc = this.store.intent.get(documentId);
    if (!doc) throw new EngineError(404, "Intent document not found");
    const sections = this.store.intent.sections(doc.id);
    const title = this.titleOf(doc.decisionId);
    const cited = new Map<string, IntentFact>();
    for (const s of sections) for (const f of s.facts) cited.set(factLine(f), f);
    const lines = [`# ${title}`, "", "_Intent document: what and why, not how._", ""];
    for (const s of sections) lines.push(`## ${INTENT_SECTION_LABEL[s.key]}`, "", s.text, "");
    if (cited.size > 0) {
      lines.push("## Sources", "");
      [...cited.keys()].forEach((line, i) => lines.push(`${i + 1}. ${line}`));
      lines.push("");
    }
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "intent";
    return { filename: `intent-${slug}.md`, markdown: lines.join("\n") };
  }

  /** AC-03: what draftIntent receives: the solution and this document's numbered facts only. */
  input(doc: StoredIntentDocument): DraftIntentInput {
    return { solution: this.titleOf(doc.decisionId), facts: doc.facts.map((f) => ({ n: f.n, section: f.section, line: factLine(f) })) };
  }

  /** AC-04: the facts of each section, from stored data only (design document, "The intent document"). */
  gather(productId: string, solutionId: string): IntentFact[] {
    const facts: Omit<IntentFact, "n">[] = [];
    const add = (section: IntentSectionKey, text: string, quote: IntentFact["quote"] = null) => {
      if (text.trim()) facts.push({ section, text: text.trim(), quote });
    };
    const tree = this.merge.tree(productId);
    const byId = new Map(tree.nodes.map((n) => [n.id, n]));
    const solution = this.store.ideation.getSolution(solutionId);
    const idea = solution ? this.store.ideation.getIdea(solution.ideaId) : null;
    if (!solution || !idea) throw new EngineError(404, "The solution going forward is gone");
    const target = byId.get(idea.opportunityId);

    // Problem: the opportunity, how many users back it, and their exact words.
    if (target) {
      add("problem", `Target opportunity: ${target.text}`);
      if (target.counter) add("problem", `Heard from ${target.counter.users} of ${target.counter.of} users interviewed`);
      for (const e of target.evidence.filter((x) => x.role === "user").slice(0, MAX_QUOTES)) add("problem", e.quote, { person: e.person, role: e.role });
    }
    // For whom: the user types, and the journey moment above the target.
    for (const n of tree.nodes.filter((x) => x.kind === "user_type" && x.status === "active")) add("for_whom", `User type: ${n.text}`);
    for (let p = target?.parentId ? byId.get(target.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (p.kind === "moment") {
        add("for_whom", `Journey moment: ${p.text}`);
        break;
      }
    }
    // Why it matters: the Block A strategy (guardrails go to their own section).
    const guardrails = guardrailsOf(tree);
    for (const n of tree.nodes.filter((x) => WHY_KINDS.includes(x.kind) && x.status === "active" && !guardrails.includes(x.text))) {
      add("why", `${WHY_LABEL[n.kind]}: ${n.text}`);
    }
    // Validated direction: the solution, how it solves, its story map.
    add("direction", `Solution: ${idea.text}`);
    if (solution.howItSolves.trim()) add("direction", `How it solves the problem: ${solution.howItSolves}`);
    this.store.ideation.listSteps(solutionId).forEach((s, i) => add("direction", `Story map step ${i + 1}: ${s.text}`));

    // Evidence, success metrics and open risks: the solution's assumptions and their tests.
    const positions = this.store.assumptions.positions(productId);
    const tests = this.store.testing.list(productId);
    const assumptions = this.store.assumptions.list(productId).filter((a) => a.solutionIds.includes(solutionId));
    for (const a of assumptions) {
      const own = tests.filter((t) => t.assumptionId === a.id);
      for (const t of own) {
        const head = `Test of “${a.text}” (${TEST_TYPE_LABEL[t.type].toLowerCase()}): criterion “${t.criterion.text}” (at least ${t.criterion.n} of ${t.criterion.m})`;
        if (t.state === "learned" && t.resultN !== null && t.resultM !== null) {
          const met = criterionMet(t.criterion, t.resultN, t.resultM).met;
          add("evidence", `${head}; result ${t.resultN} of ${t.resultM}, criterion ${met ? "met" : "not met"}; verdict ${VERDICT_LABEL[t.verdict!].toLowerCase()}; learned: ${t.learning}`);
          if (t.verdict === "supported") add("metrics", `Proven in testing: ${t.criterion.text} (result ${t.resultN} of ${t.resultM})`);
        } else add("evidence", `${head}; ${t.state === "running" ? "still running" : "planned, not run yet"}`);
      }
      const verdict = own.filter((t) => t.state === "learned").at(-1)?.verdict ?? null;
      if (verdict !== "supported") {
        const p = positions.get(a.id);
        const state = verdict === "refuted" ? "refuted by a test" : verdict === "inconclusive" ? "tested, inconclusive" : p?.testFirst ? "not tested yet" : "not chosen for testing";
        const where = p?.importance && p.evidence ? `${p.importance === "high" ? "important" : "less important"}, ${p.evidence} evidence` : "not mapped";
        add("risks", `Assumption “${a.text}” (${a.category}): ${state}; ${where}`);
      }
    }
    for (const n of tree.nodes.filter((x) => x.kind === "outcome" && x.status === "active")) add("metrics", `Product outcome: ${n.text}`);
    for (const g of guardrails) add("guardrails", `Guardrail: ${g}`);

    // Decision trail: the target and the solution decisions, and the other solutions compared.
    const log = this.priorities.log(productId);
    if (log.target) add("trail", `Target chosen on ${log.target.createdAt.slice(0, 10)}: “${log.target.nodeText}”, because: ${log.target.reason}`);
    const page = this.testing.page(productId, null);
    if (page.current) add("trail", `Solution chosen to go forward on ${page.current.createdAt.slice(0, 10)}: “${idea.text}”, because: ${page.current.reason}`);
    for (const c of page.compare.filter((x) => x.solutionId !== solutionId)) {
      add("trail", `Also compared: “${c.text}” (supported ${c.supported}, refuted ${c.refuted}, open ${c.open})`);
    }
    // Numbered in section order, so the list reads like the document.
    return INTENT_SECTIONS.flatMap((s) => facts.filter((f) => f.section === s)).map((f, i) => ({ ...f, n: i + 1 }));
  }

  private async draft(doc: StoredIntentDocument): Promise<void> {
    const input = this.input(doc);
    try {
      const result = await this.callModel(() => this.provider().draftIntent(input, this.settings.callOptions()));
      this.write(doc, result);
      this.errors.delete(doc.id);
    } catch (err) {
      this.errors.set(doc.id, err instanceof ProviderError ? err.message : "The Guide could not answer.");
    }
  }

  /** Writes the suggested sections; a section the PM edited is never overwritten. */
  private write(doc: StoredIntentDocument, result: { key: IntentSectionKey; text: string; facts: number[] }[]): void {
    const edited = new Set(this.store.intent.sections(doc.id).filter((s) => !s.suggested).map((s) => s.key));
    const byN = new Map(doc.facts.map((f) => [f.n, f]));
    this.store.tx(() => {
      for (const s of result) {
        if (edited.has(s.key)) continue;
        this.store.intent.putSuggested(doc.id, s.key, s.text, s.facts.map((n) => byN.get(n)!).filter(Boolean));
      }
    });
  }

  /** AC-09: facts added or gone since the draft, compared by their wording. */
  private changes(doc: StoredIntentDocument): string[] {
    let now: IntentFact[];
    try {
      now = this.gather(doc.productId, this.solutionOf(doc));
    } catch {
      return ["The solution going forward is gone."];
    }
    const before = new Set(doc.facts.map(factLine));
    const after = new Set(now.map(factLine));
    return [...[...after].filter((l) => !before.has(l)).map((l) => `New: ${l}`), ...[...before].filter((l) => !after.has(l)).map((l) => `No longer true: ${l}`)];
  }

  private view(doc: StoredIntentDocument, currentDecisionId: string | null): IntentDocument {
    return {
      id: doc.id,
      decisionId: doc.decisionId,
      solutionId: this.solutionOf(doc),
      title: this.titleOf(doc.decisionId),
      current: doc.decisionId === currentDecisionId,
      sections: this.store.intent.sections(doc.id),
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  /** The current decision with a solution going forward (not "None of them"). */
  private currentDecision(productId: string): { id: string; solutionId: string } | null {
    const d = this.store.testing.listSolutionDecisions(productId).find((x) => !x.supersededBy);
    return d?.solutionId ? { id: d.id, solutionId: d.solutionId } : null;
  }

  private solutionOf(doc: StoredIntentDocument): string {
    const d = this.store.testing.listSolutionDecisions(doc.productId).find((x) => x.id === doc.decisionId);
    return d?.solutionId ?? "";
  }

  private titleOf(decisionId: string): string {
    return this.store.intent.solutionTitle(decisionId) ?? "Intent document";
  }

  private requireCurrent(documentId: string): StoredIntentDocument {
    const doc = this.store.intent.get(documentId);
    if (!doc) throw new EngineError(404, "Intent document not found");
    if (this.currentDecision(doc.productId)?.id !== doc.decisionId) throw new EngineError(409, "This document belongs to an earlier decision and is read-only");
    return doc;
  }

  private provider() {
    return this.registry.get(this.settings.providerId());
  }

  private async callModel<T>(call: () => Promise<T>): Promise<T> {
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      try {
        return await withTimeout(call(), this.timeoutMs);
      } catch (err) {
        if (!(err instanceof ProviderError && err.code === "invalid-output")) throw err;
        return await withTimeout(call(), this.timeoutMs);
      }
    } catch (err) {
      outcome = err instanceof ProviderError ? err.code : "unavailable";
      throw err;
    } finally {
      this.options.onProviderCall?.({ provider: this.settings.providerId(), model: this.settings.callOptions().model, step: -1, purpose: "draft-intent", durationMs: Date.now() - started, outcome });
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
