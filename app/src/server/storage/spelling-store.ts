import type { Db } from "./db.ts";
import type { GrammarKey, GrammarSuggestion, SpellingFix, SpellingKey } from "../../shared/types.ts";

/**
 * CHG-022: where each kind of team-written text lives. The id of an intent section is
 * "documentId|key". Cards keep their own CHG-004 fields and are handled apart (see SpellingService).
 */
const TARGETS: Record<SpellingKey, { table: string; column: string; where: string; params(id: string): string[] }> = {
  "session.trigger": { table: "sessions", column: "trigger_text", where: "id = ?", params: (id) => [id] },
  "idea.text": { table: "ideas", column: "text", where: "id = ?", params: (id) => [id] },
  "solution.how": { table: "solutions", column: "how_it_solves", where: "id = ?", params: (id) => [id] },
  "step.text": { table: "story_steps", column: "text", where: "id = ?", params: (id) => [id] },
  "assumption.text": { table: "assumptions", column: "text", where: "id = ?", params: (id) => [id] },
  "decision.reason": { table: "decisions", column: "reason", where: "id = ?", params: (id) => [id] },
  "test.plan": { table: "tests", column: "plan", where: "id = ?", params: (id) => [id] },
  "test.criterion": { table: "tests", column: "criterion_text", where: "id = ?", params: (id) => [id] },
  "test.learning": { table: "tests", column: "learning", where: "id = ?", params: (id) => [id] },
  "test.questions": { table: "tests", column: "questions_reason", where: "id = ?", params: (id) => [id] },
  "intent.section": { table: "intent_sections", column: "text", where: "document_id = ? AND key = ?", params: (id) => id.split("|") },
  // CHG-026: the stakeholder's note; its id is the round's session id.
  "note.text": { table: "stakeholder_notes", column: "text", where: "round_session_id = ?", params: (id) => [id] },
};

export const SPELLING_KEYS = Object.keys(TARGETS) as SpellingKey[];

/** CHG-027: grammar suggestions also reach a card's question and answer. */
const GRAMMAR_TARGETS: Record<GrammarKey, (typeof TARGETS)[SpellingKey]> = {
  ...TARGETS,
  "card.asked": { table: "cards", column: "asked", where: "id = ?", params: (id) => [id] },
  "card.answer": { table: "cards", column: "answer", where: "id = ?", params: (id) => [id] },
};

export const GRAMMAR_KEYS = Object.keys(GRAMMAR_TARGETS) as GrammarKey[];

/** What a listener is told when the team saved a text (a card, or one of the TARGETS). */
export type SavedText = { kind: "text"; key: SpellingKey; id: string; text: string } | { kind: "card"; sessionId: string; cardId: string };

/**
 * CHG-022: the originals of spelling fixes made to team-written texts, and the hook that tells
 * the spelling service a text was saved. Writes are compare-and-set: a fix or an undo only lands
 * if the text is still what it was checked against.
 */
export class SpellingStore {
  /** Set by the SpellingService; absent in stores used without one (tests). */
  listener: ((saved: SavedText) => void) | null = null;

  constructor(private readonly db: Db) {}

  /** The team saved a text: an earlier fix of it no longer applies, and the new text is checked. */
  saved(key: SpellingKey, id: string, text: string | null): void {
    this.db.prepare("DELETE FROM spelling_fixes WHERE key = ? AND id = ?").run(key, id);
    this.dropGrammar(key, id); // CHG-027: a suggestion is for the text it was made for
    if (text && text.trim()) this.listener?.({ kind: "text", key, id, text });
  }

  /** Like `saved`, only when the text changed (an update that rewrites every field). */
  savedIfChanged(key: SpellingKey, id: string, before: string | null, after: string | null): void {
    if ((before ?? "") !== (after ?? "")) this.saved(key, id, after);
  }

  /** CHG-022: a card written by the team outside a live session (a test's quote and statement). */
  savedCard(sessionId: string, cardId: string): void {
    this.listener?.({ kind: "card", sessionId, cardId });
  }

  /** Writes `next` only if the stored text is still `expected`. True when it was written. */
  replaceIfUnchanged(key: SpellingKey, id: string, expected: string, next: string): boolean {
    const t = TARGETS[key];
    const r = this.db.prepare(`UPDATE ${t.table} SET ${t.column} = ? WHERE ${t.where} AND ${t.column} = ?`).run(next, ...t.params(id), expected);
    return Number(r.changes) === 1;
  }

  record(key: SpellingKey, id: string, original: string, fixed: string): void {
    this.db.prepare("INSERT OR REPLACE INTO spelling_fixes (key, id, original, fixed) VALUES (?, ?, ?, ?)").run(key, id, original, fixed);
  }

  get(key: SpellingKey, id: string): SpellingFix | null {
    const r = this.db.prepare("SELECT key, id, original, fixed FROM spelling_fixes WHERE key = ? AND id = ?").get(key, id) as SpellingFix | undefined;
    return r ?? null;
  }

  list(): SpellingFix[] {
    return this.db.prepare("SELECT key, id, original, fixed FROM spelling_fixes ORDER BY rowid").all() as unknown as SpellingFix[];
  }

  remove(key: SpellingKey, id: string): void {
    this.db.prepare("DELETE FROM spelling_fixes WHERE key = ? AND id = ?").run(key, id);
  }

  // CHG-027: grammar suggestions

  /** Keeps an open suggestion for the text as it is now (`typed`). */
  suggestGrammar(key: GrammarKey, id: string, typed: string, suggestion: string, kind: GrammarSuggestion["kind"] = "grammar"): void {
    this.db.prepare("INSERT OR REPLACE INTO grammar_suggestions (key, id, typed, suggestion, state, kind) VALUES (?, ?, ?, ?, 'open', ?)").run(key, id, typed, suggestion, kind);
  }

  grammar(key: GrammarKey, id: string): GrammarSuggestion | null {
    const r = this.db.prepare("SELECT key, id, typed, suggestion, state, kind FROM grammar_suggestions WHERE key = ? AND id = ?").get(key, id) as GrammarSuggestion | undefined;
    return r ?? null;
  }

  listGrammar(): GrammarSuggestion[] {
    return this.db.prepare("SELECT key, id, typed, suggestion, state, kind FROM grammar_suggestions ORDER BY rowid").all() as unknown as GrammarSuggestion[];
  }

  dropGrammar(key: GrammarKey, id: string): void {
    this.db.prepare("DELETE FROM grammar_suggestions WHERE key = ? AND id = ?").run(key, id);
  }

  /** Use it: writes the suggestion if the text is still what was checked. False otherwise. */
  useGrammar(key: GrammarKey, id: string): boolean {
    const g = this.grammar(key, id);
    if (!g || g.state !== "open" || !this.replaceGrammarText(key, id, g.typed, g.suggestion)) return false;
    this.db.prepare("UPDATE grammar_suggestions SET state = 'used' WHERE key = ? AND id = ?").run(key, id);
    return true;
  }

  /** Undo: puts back what was typed if the text is still the suggestion. False otherwise. */
  undoGrammar(key: GrammarKey, id: string): boolean {
    const g = this.grammar(key, id);
    if (!g || g.state !== "used" || !this.replaceGrammarText(key, id, g.suggestion, g.typed)) return false;
    this.dropGrammar(key, id);
    return true;
  }

  private replaceGrammarText(key: GrammarKey, id: string, expected: string, next: string): boolean {
    const t = GRAMMAR_TARGETS[key];
    const r = this.db.prepare(`UPDATE ${t.table} SET ${t.column} = ? WHERE ${t.where} AND ${t.column} = ?`).run(next, ...t.params(id), expected);
    return Number(r.changes) === 1;
  }
}
