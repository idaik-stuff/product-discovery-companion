import type { GrammarKey, GrammarSuggestion, SpellingFix, SpellingKey } from "../../shared/types.ts";
import type { ProviderRegistry } from "../providers/registry.ts";
import { ProviderError, type WritingCheck, canCheckWriting, checkWritingWith } from "../providers/types.ts";
import type { SettingsService } from "../settings.ts";
import type { SavedText } from "../storage/spelling-store.ts";
import type { Store } from "../storage/store.ts";
import { EngineError, type ProviderCallLog, writingSuggestion } from "./session-engine.ts";
import { isSpellingOnlyChange } from "./spelling-guard.ts";

export interface SpellingServiceOptions {
  timeoutMs?: number;
  onProviderCall?: (log: ProviderCallLog) => void;
}

/**
 * CHG-022: spelling correction for everything the team writes outside a live session's cards
 * (those keep CHG-004's own flow). Every save is checked in the background with the same
 * provider call and code safety check; a fix lands only if the text is still what was checked,
 * and its original is kept so the PM can undo it. Nothing ever waits for it.
 */
export class SpellingService {
  private readonly timeoutMs: number;
  private readonly background = new Set<Promise<void>>();
  private closed = false;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
    private readonly settings: SettingsService,
    private readonly options: SpellingServiceOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 60_000;
    store.spelling.listener = (saved) => this.check(saved);
  }

  /** Every fix still in place, with what was typed. */
  list(): SpellingFix[] {
    return this.store.spelling.list();
  }

  /** Puts back what was typed. Refused when the text was changed since the fix. */
  undo(key: SpellingKey, id: string): SpellingFix[] {
    const fix = this.store.spelling.get(key, id);
    if (!fix) throw new EngineError(404, "This text has no spelling fix to undo");
    const done = this.store.tx(() => {
      const ok = this.store.spelling.replaceIfUnchanged(key, id, fix.fixed, fix.original);
      this.store.spelling.remove(key, id);
      return ok;
    });
    if (!done) throw new EngineError(409, "The text was changed since it was corrected");
    return this.list();
  }

  /** CHG-027: every grammar suggestion still open or used (Undo). */
  grammar(): GrammarSuggestion[] {
    return this.store.spelling.listGrammar();
  }

  /** CHG-027: Use it. Not an edit: nothing is flagged or prepared again. Refused when the text changed. */
  useGrammar(key: GrammarKey, id: string): GrammarSuggestion[] {
    const g = this.store.spelling.grammar(key, id);
    if (!g || g.state !== "open") throw new EngineError(404, "This text has no grammar suggestion to use");
    if (!this.store.tx(() => this.store.spelling.useGrammar(key, id))) throw new EngineError(409, "The text was changed since it was checked");
    return this.grammar();
  }

  /** CHG-027: Keep mine. The suggestion goes; it comes back only if the text is checked again. */
  keepGrammar(key: GrammarKey, id: string): GrammarSuggestion[] {
    const g = this.store.spelling.grammar(key, id);
    if (!g || g.state !== "open") throw new EngineError(404, "This text has no grammar suggestion");
    this.store.spelling.dropGrammar(key, id);
    return this.grammar();
  }

  /** CHG-027: Undo after Use it: puts back what was typed. */
  undoGrammar(key: GrammarKey, id: string): GrammarSuggestion[] {
    const g = this.store.spelling.grammar(key, id);
    if (!g || g.state !== "used") throw new EngineError(404, "This text has no grammar fix to undo");
    if (!this.store.tx(() => this.store.spelling.undoGrammar(key, id))) throw new EngineError(409, "The text was changed since it was corrected");
    return this.grammar();
  }

  /** Resolves when no check is running (tests, shutdown). */
  async settle(): Promise<void> {
    while (this.background.size > 0) await Promise.allSettled([...this.background]);
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.settle();
  }

  private available() {
    try {
      const provider = this.registry.get(this.settings.providerId());
      return canCheckWriting(provider) ? provider : null;
    } catch {
      return null;
    }
  }

  private check(saved: SavedText): void {
    if (this.closed || !this.available()) return;
    const job = (saved.kind === "card" ? this.checkCard(saved.sessionId, saved.cardId) : this.checkText(saved.key, saved.id, saved.text)).catch(() => undefined);
    this.background.add(job);
    void job.finally(() => this.background.delete(job));
  }

  private async checkText(key: SpellingKey, id: string, typed: string): Promise<void> {
    const [checked] = await this.call([typed]);
    const next = safe(typed, checked?.spelling);
    // CHG-027: a grammar suggestion for the text as it will be stored.
    const grammar = writingSuggestion(next, checked);
    if ((next === typed && !grammar) || this.closed) return;
    this.store.tx(() => {
      if (next !== typed) {
        if (!this.store.spelling.replaceIfUnchanged(key, id, typed, next)) return;
        this.store.spelling.record(key, id, typed, next);
      }
      if (grammar) this.store.spelling.suggestGrammar(key, id, next, grammar.suggestion, grammar.kind);
    });
  }

  /** A card saved outside a live session (a test's statement and quote): CHG-004's fields. */
  private async checkCard(sessionId: string, cardId: string): Promise<void> {
    const typed = this.store.getCard(sessionId, cardId);
    if (!typed) return;
    const texts = [typed.asked, typed.answer].filter((t) => t.trim());
    const checked = await this.call(texts);
    const asked = safe(typed.asked, checked[0]?.spelling);
    const answer = typed.answer.trim() ? safe(typed.answer, checked[1]?.spelling) : typed.answer;
    // CHG-027: grammar suggestions for both texts, as they will be stored.
    const grammar = { asked: writingSuggestion(asked, checked[0]), answer: typed.answer.trim() ? writingSuggestion(answer, checked[1]) : null };
    if ((asked === typed.asked && answer === typed.answer && !grammar.asked && !grammar.answer) || this.closed) return;
    this.store.tx(() => {
      const now = this.store.getCard(sessionId, cardId);
      if (!now || now.asked !== typed.asked || now.answer !== typed.answer) return;
      if (asked !== typed.asked || answer !== typed.answer) this.store.applySpellingFix(sessionId, cardId, asked, answer, { asked: typed.asked, answer: typed.answer });
      if (grammar.asked) this.store.spelling.suggestGrammar("card.asked", cardId, asked, grammar.asked.suggestion, grammar.asked.kind);
      if (grammar.answer) this.store.spelling.suggestGrammar("card.answer", cardId, answer, grammar.answer.suggestion, grammar.answer.kind);
    });
  }

  private async call(texts: string[]): Promise<WritingCheck[]> {
    const provider = this.available();
    if (!provider) return texts.map((spelling) => ({ spelling, grammar: null }));
    const providerId = this.settings.providerId();
    const callOptions = this.settings.callOptions();
    const started = Date.now();
    let outcome: ProviderCallLog["outcome"] = "ok";
    try {
      return await withTimeout(checkWritingWith(provider, texts, callOptions), this.timeoutMs);
    } catch (err) {
      outcome = err instanceof ProviderError ? err.code : "unavailable";
      return texts.map((spelling) => ({ spelling, grammar: null }));
    } finally {
      this.options.onProviderCall?.({ provider: providerId, model: callOptions.model, step: -1, purpose: "spelling", durationMs: Date.now() - started, outcome });
    }
  }
}

/** The model's text if it only fixes spelling; otherwise exactly what was typed. */
function safe(typed: string, candidate: string | undefined): string {
  const fixed = candidate?.trim();
  return fixed && fixed !== typed && isSpellingOnlyChange(typed, fixed) ? fixed : typed;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ProviderError("timeout", "The spelling check took too long.")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
