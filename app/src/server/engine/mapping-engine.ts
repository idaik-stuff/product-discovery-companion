import type { AssumptionMap, EvidenceHint, EvidenceLevel, EvidenceRelation, FindEvidenceInput, Importance, ProductTree } from "../../shared/types.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { PositionRow } from "../storage/assumptions-store.ts";
import type { Store } from "../storage/store.ts";
import type { IdeationEngine } from "./ideation-engine.ts";
import type { MergeEngine } from "./merge-engine.ts";
import { EngineError, type ProviderCallLog } from "./session-engine.ts";

export interface MappingEngineOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

type Row = { evidenceId: string; quote: string; person: string; role: "stakeholder" | "user"; nodeId: string; nodeText: string };

/**
 * CHG-012: the importance x evidence map. Process in code: one position per assumption (shared
 * ones placed once), test first only in the top-left quadrant, the evidence hint built from stored
 * rows with its suggested side, generated once; importance is never suggested.
 */
export class MappingEngine {
  private readonly errors = new Map<string, string>();
  private readonly timeoutMs: number;
  /** CHG-032: whether an evidence row is the step 4 "no data" card, never evidence. */
  private readonly noData: (e: { sessionId: string; cardId: string }) => boolean;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly merge: MergeEngine,
    private readonly ideation: IdeationEngine,
    private readonly options: MappingEngineOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.noData = (e) => this.store.getCard(e.sessionId, e.cardId)?.meta?.noData === true;
  }

  map(productId: string, solutionId: string | null): AssumptionMap {
    const solutions = this.chosen(productId);
    if (solutionId && !solutions.some((s) => s.id === solutionId)) throw new EngineError(404, "That solution is not chosen in this product");
    const chosenIds = new Set(solutions.map((s) => s.id));
    const positions = this.store.assumptions.positions(productId);
    const rows = new Map(evidenceRows(this.merge.tree(productId), this.noData).map((r) => [r.evidenceId, r]));
    const all = this.store.assumptions.list(productId).filter((a) => a.solutionIds.some((id) => chosenIds.has(id)));
    const verdicts = this.store.testing.latestVerdicts(productId);
    const items = all
      .filter((a) => !solutionId || a.solutionIds.includes(solutionId))
      .map((a) => {
        const p = positions.get(a.id);
        return {
          assumption: { ...a, solutionIds: a.solutionIds.filter((id) => chosenIds.has(id)) },
          importance: p?.importance ?? null,
          evidence: p?.evidence ?? null,
          testFirst: p?.testFirst ?? false,
          hint: p?.hint ? renderHint(p.hint, rows) : null,
          hintError: this.errors.get(a.id) ?? null,
          verdict: verdicts.get(a.id) ?? null,
        };
      });
    const testFirst = solutions.map((s) => ({ solutionId: s.id, assumptions: all.filter((a) => a.solutionIds.includes(s.id) && positions.get(a.id)?.testFirst).map((a) => ({ id: a.id, text: a.text })) }));
    return { productId, solutions, solutionId, items, testFirst };
  }

  /** AC-02, AC-05: one position per assumption; both null takes it back to the unplaced list. */
  place(id: string, importance: Importance | null, evidence: EvidenceLevel | null, solutionId: string | null): AssumptionMap {
    const a = this.requireAssumption(id);
    if ((importance === null) !== (evidence === null)) throw new EngineError(400, "Place it on both axes, or take it off the map");
    this.store.tx(() => this.store.assumptions.place(id, importance, evidence));
    return this.map(a.product_id, solutionId);
  }

  /** AC-08: only an assumption in the top-left quadrant (important, little evidence) is tested first. */
  testFirst(id: string, testFirst: boolean, solutionId: string | null): AssumptionMap {
    const a = this.requireAssumption(id);
    const p = this.store.assumptions.positions(a.product_id).get(id);
    if (testFirst && !(p?.importance === "high" && p.evidence === "little")) throw new EngineError(400, "Only important assumptions with little evidence can be tested first");
    this.store.tx(() => this.store.assumptions.setTestFirst(id, testFirst));
    return this.map(a.product_id, solutionId);
  }

  /** AC-03, AC-06, AC-09: builds the evidence hint once; a stored hint is shown as it is. */
  async hint(id: string, solutionId: string | null): Promise<AssumptionMap> {
    const a = this.requireAssumption(id);
    const stored = this.store.assumptions.positions(a.product_id).get(id);
    if (stored?.hint) return this.map(a.product_id, solutionId);
    const { input, rows } = this.findInput(id);
    try {
      const picked = input.rows.length === 0 ? [] : await this.callModel(() => this.provider().findEvidence(input, this.settings.callOptions()));
      const hint = picked.map((p) => ({ evidenceId: rows[p.position - 1]!.evidenceId, relation: p.relation }));
      // A Block A assumption's own node: its rows (from people, not the PM's guess) always count.
      if (a.source_node_id) {
        for (const r of rows) if (r.nodeId === a.source_node_id && !hint.some((h) => h.evidenceId === r.evidenceId)) hint.push({ evidenceId: r.evidenceId, relation: "supports" });
      }
      const suggested = suggestedSide(hint.map((h) => rows.find((r) => r.evidenceId === h.evidenceId)!));
      this.store.tx(() => this.store.assumptions.setHint(id, hint, suggested));
      this.errors.delete(id);
    } catch (err) {
      this.errors.set(id, err instanceof ProviderError ? err.message : "The Guide could not answer.");
    }
    return this.map(a.product_id, solutionId);
  }

  /** AC-04: this assumption and this product's evidence rows only. */
  findInput(id: string): { input: FindEvidenceInput; rows: Row[] } {
    const a = this.requireAssumption(id);
    const rows = evidenceRows(this.merge.tree(a.product_id), this.noData);
    return { input: { assumption: { text: a.text, category: a.category }, rows: rows.map((r) => ({ quote: r.quote, role: r.role, node: r.nodeText })) }, rows };
  }

  private chosen(productId: string): { id: string; text: string }[] {
    return this.ideation
      .board(productId)
      .ideas.filter((i) => i.chosen && i.solutionId)
      .map((i) => ({ id: i.solutionId!, text: i.text }));
  }

  private requireAssumption(id: string) {
    const a = this.store.assumptions.get(id);
    if (!a || a.merged_into) throw new EngineError(404, "Assumption not found");
    return a;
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
      this.options.onProviderCall?.({ provider: this.settings.providerId(), model: this.settings.callOptions().model, step: -1, purpose: "find-evidence", durationMs: Date.now() - started, outcome });
    }
  }
}

/**
 * Evidence rows of a product's tree: what people said. CHG-032: the step 4 "no data" card says
 * there is nothing behind a belief, so it is never evidence (`noData` tells it apart).
 */
export function evidenceRows(tree: ProductTree, noData: (e: { sessionId: string; cardId: string }) => boolean = () => false): Row[] {
  return tree.nodes
    .filter((n) => n.status === "active")
    .flatMap((n) => n.evidence.filter((e) => !noData(e)).map((e) => ({ evidenceId: e.id, quote: e.quote, person: e.person, role: e.role, nodeId: n.id, nodeText: n.text })));
}

/** In code: no row → little; only stakeholders → little; at least one user row → some. */
export function suggestedSide(rows: { role: "stakeholder" | "user" }[]): EvidenceLevel {
  return rows.some((r) => r.role === "user") ? "some" : "little";
}

function renderHint(stored: NonNullable<PositionRow["hint"]>, rows: Map<string, Row>): EvidenceHint {
  const shown = stored.flatMap((h) => {
    const r = rows.get(h.evidenceId);
    return r ? [{ evidenceId: r.evidenceId, quote: r.quote, person: r.person, role: r.role, nodeText: r.nodeText, relation: h.relation as EvidenceRelation }] : [];
  });
  const suggested = suggestedSide(shown);
  const note = shown.length === 0 ? "No evidence found" : suggested === "little" ? "Only stakeholders said it" : null;
  return { rows: shown, suggested, note };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError("timeout", `No answer after ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
