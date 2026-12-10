import type { C4Board } from "../../shared/types.ts";
import { type InterviewBoard, type MergeChoiceState, emptyMergeChoice } from "../../shared/board.ts";
import { randomUUID } from "node:crypto";
import { SpellingStore } from "./spelling-store.ts";
import type {
  Block,
  Card,
  CardKind,
  CardTag,
  GuideOption,
  MergeState,
  OptionMeta,
  OptionPart,
  StoryCheck,
  Product,
  ProviderErrorCode,
  SessionSummary,
  StakeholderNote,
  StepError,
  StepState,
  StepStatus,
  Suggestion,
  SuggestionKind,
  SuggestionState,
} from "../../shared/types.ts";
import { STEPS } from "../../shared/steps.ts";
import { type Db, transaction } from "./db.ts";
import { AssumptionsStore } from "./assumptions-store.ts";
import { TestingStore } from "./testing-store.ts";
import { IntentStore } from "./intent-store.ts";
import { IdeationStore } from "./ideation-store.ts";
import { PrioritizationStore } from "./prioritization-store.ts";
import { TreeStore } from "./tree-store.ts";

interface SessionRow {
  id: string;
  product_id: string;
  person: string;
  trigger_text: string;
  entry_block: Block;
  current_step: number;
  created_at: string;
  closed_at: string | null;
  merge_state: MergeState;
  user_type_node_id: string | null;
  source: "interview" | "test";
  test_id: string | null;
  round_session_id: string | null;
  user_person: string | null;
}

export interface StoredSuggestion extends Suggestion {
  tickOrder: number | null;
  /** CHG-007: the cards a step 12 option quotes. */
  sourceCardIds: string[];
}

/** CHG-007: what a card carries besides the question and answer. */
export interface CardExtras {
  tag?: CardTag | null;
  quote?: string | null;
  sourceCardIds?: string[];
  /** CHG-018: the question of the group, when the card's option is a fallback. */
  question?: string | null;
  /** CHG-019: the index of the suggested option the card was made from. */
  suggestionIndex?: number | null;
  /** CHG-020: the Rationale part of that option. */
  part?: OptionPart | null;
  /** CHG-029: the option's structured part (rating, cell, stage, letter, frequency, severity, top). */
  meta?: OptionMeta | null;
}

type SuggestionRow = {
  idx: number;
  kind: SuggestionKind;
  text: string;
  state: SuggestionState;
  tick_order: number | null;
  why: string | null;
  tag: CardTag | null;
  quote: string | null;
  source_card_ids: string | null;
  part: OptionPart | null;
  stale: number;
  earlier: number;
  meta: string | null;
};

const SUGGESTION_COLUMNS = "idx, kind, text, state, tick_order, why, tag, quote, source_card_ids, part, stale, earlier, meta";

/** CHG-029: the structured part of an option or a card, stored as JSON; null when absent or unreadable. */
function metaOf(json: string | null): OptionMeta | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as OptionMeta) : null;
  } catch {
    return null;
  }
}

function metaJson(meta: OptionMeta | null | undefined): string | null {
  return meta && Object.keys(meta).length > 0 ? JSON.stringify(meta) : null;
}

function ids(json: string | null): string[] {
  if (!json) return [];
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** All SQL lives here; the engine works through these functions only. */
export class Store {
  /** CHG-008a: the product tree and merge review. */
  readonly tree: TreeStore;
  /** CHG-009: ratings and the decision log. */
  readonly priorities: PrioritizationStore;
  /** CHG-010: idea boards, solutions and story maps. */
  readonly ideation: IdeationStore;
  /** CHG-011: assumptions. */
  readonly assumptions: AssumptionsStore;
  /** CHG-013b: tests, test ideas and solution decisions. */
  readonly testing: TestingStore;
  /** CHG-014: intent documents. */
  readonly intent: IntentStore;
  /** CHG-022: spelling fixes of team-written texts. */
  readonly spelling: SpellingStore;

  constructor(
    readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {
    this.tree = new TreeStore(db, now);
    this.spelling = new SpellingStore(db);
    this.priorities = new PrioritizationStore(db, now, this.spelling);
    this.ideation = new IdeationStore(db, now, this.spelling);
    this.assumptions = new AssumptionsStore(db, now, this.spelling);
    this.testing = new TestingStore(db, now, this.spelling);
    this.intent = new IntentStore(db, now, this.spelling);
  }

  tx<T>(fn: () => T): T {
    return transaction(this.db, fn);
  }

  // Products

  createProduct(name: string): Product {
    const product: Product = { id: randomUUID(), name, createdAt: this.now() };
    this.db.prepare("INSERT INTO products (id, name, created_at) VALUES (?, ?, ?)").run(product.id, product.name, product.createdAt);
    return product;
  }

  listProducts(): Product[] {
    const rows = this.db.prepare("SELECT id, name, created_at FROM products ORDER BY created_at, rowid").all() as {
      id: string;
      name: string;
      created_at: string;
    }[];
    return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at }));
  }

  getProduct(id: string): Product | null {
    const r = this.db.prepare("SELECT id, name, created_at FROM products WHERE id = ?").get(id) as
      | { id: string; name: string; created_at: string }
      | undefined;
    return r ? { id: r.id, name: r.name, createdAt: r.created_at } : null;
  }

  /** Permanently deletes a product and everything in its sessions. Call inside tx(). */
  deleteProduct(productId: string): { sessions: number } {
    const sessions = this.listSessions(productId);
    for (const s of sessions) this.deleteSession(s.id);
    this.intent.deleteProduct(productId);
    this.testing.deleteProduct(productId);
    this.assumptions.deleteProduct(productId);
    this.ideation.deleteProduct(productId);
    this.priorities.deleteProduct(productId);
    this.tree.deleteProductTree(productId);
    this.db.prepare("DELETE FROM c4_meta WHERE product_id = ?").run(productId);
    this.db.prepare("DELETE FROM products WHERE id = ?").run(productId);
    return { sessions: sessions.length };
  }

  // Sessions

  /**
   * Permanently deletes a session with its steps, suggestions and cards. Call inside tx().
   * CHG-008a: its evidence and merge review go too; nodes left without evidence are flagged.
   */
  deleteSession(sessionId: string): void {
    this.tree.removeSessionEvidence(sessionId);
    this.db.prepare("DELETE FROM stakeholder_notes WHERE round_session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM story_checks WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM interview_boards WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM merge_choices WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM grammar_suggestions WHERE key IN ('card.asked', 'card.answer') AND id IN (SELECT id FROM cards WHERE session_id = ?)").run(sessionId);
    for (const table of ["suggestions", "cards", "step_states"]) {
      this.db.prepare(`DELETE FROM ${table} WHERE session_id = ?`).run(sessionId);
    }
    this.db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
  }

  // CHG-026: the stakeholder's note, one per round

  getNote(roundSessionId: string): StakeholderNote | null {
    const r = this.db.prepare("SELECT round_session_id, group_text, text, updated_at FROM stakeholder_notes WHERE round_session_id = ?").get(roundSessionId) as
      | { round_session_id: string; group_text: string; text: string; updated_at: string }
      | undefined;
    return r ? { roundSessionId: r.round_session_id, groupText: r.group_text, text: r.text, updatedAt: r.updated_at } : null;
  }

  /** Writes the round's note; a changed text is checked for spelling in the background (CHG-022). */
  saveNote(roundSessionId: string, note: { groupText: string; text: string }): void {
    const before = this.getNote(roundSessionId);
    this.db
      .prepare(
        `INSERT INTO stakeholder_notes (round_session_id, group_text, text, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (round_session_id) DO UPDATE SET group_text = excluded.group_text, text = excluded.text, updated_at = excluded.updated_at`,
      )
      .run(roundSessionId, note.groupText, note.text, this.now());
    this.spelling.savedIfChanged("note.text", roundSessionId, before?.text ?? "", note.text);
  }

  /** CHG-025: `round` = the session's round; "self" for a new round (it points to itself). */
  createSession(productId: string, person: string, trigger: string, entryBlock: Block, firstStep: number, round: string | "self" | null = null): SessionSummary {
    const id = randomUUID();
    const createdAt = this.now();
    const roundSessionId = round === "self" ? id : round;
    this.db
      .prepare(
        "INSERT INTO sessions (id, product_id, person, trigger_text, entry_block, current_step, created_at, round_session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, productId, person, trigger, entryBlock, firstStep, createdAt, roundSessionId);
    this.spelling.saved("session.trigger", id, trigger);
    const insertStep = this.db.prepare("INSERT INTO step_states (session_id, step, status, reached) VALUES (?, ?, ?, ?)");
    for (const s of STEPS) {
      const status: StepStatus = s.id < firstStep ? "skipped" : s.id === firstStep ? "current" : "pending";
      insertStep.run(id, s.id, status, s.id === firstStep ? 1 : 0);
    }
    return { id, productId, person, trigger, entryBlock, createdAt, mergeState: "open", closedAt: null, userTypeNodeId: null, source: "interview", testId: null, roundSessionId, userPerson: null };
  }

  /**
   * CHG-025: copies cards into a new round as they are now (no spelling job, no flag, no
   * edit mark), each remembering the card it came from. Call inside tx().
   */
  copyCards(sessionId: string, cards: readonly Card[]): void {
    const insert = this.db.prepare(
      "INSERT INTO cards (id, session_id, step, asked, answer, source, created_at, kind, tag, quote, question, part, copied_from, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const c of cards) {
      insert.run(randomUUID(), sessionId, c.step, c.asked, c.answer, c.source, this.now(), c.kind, c.tag, c.quote, c.question, c.part, c.copiedFrom ?? c.id, metaJson(c.meta));
    }
  }

  /** CHG-025: adds step 6 options carried from earlier rounds, after this round's own options. */
  addEarlierGroups(sessionId: string, step: number, groups: readonly { text: string; why: string | null }[]): void {
    const r = this.db.prepare("SELECT COALESCE(MAX(idx), -1) + 1 AS next FROM suggestions WHERE session_id = ? AND step = ?").get(sessionId, step) as { next: number };
    const insert = this.db.prepare(
      "INSERT INTO suggestions (session_id, step, idx, kind, text, state, tick_order, why, earlier) VALUES (?, ?, ?, 'hypothesis', ?, 'idle', NULL, ?, 1)",
    );
    groups.forEach((g, i) => insert.run(sessionId, step, r.next + i, g.text, g.why));
  }

  /** CHG-034: who the PM talks to in Block B of a session that started in Block A. */
  setUserPerson(sessionId: string, person: string): void {
    this.db.prepare("UPDATE sessions SET user_person = ? WHERE id = ?").run(person, sessionId);
  }

  /** CHG-015b: marks a session as made from a test. */
  setTestSource(sessionId: string, testId: string): void {
    this.db.prepare("UPDATE sessions SET source = 'test', test_id = ? WHERE id = ?").run(testId, sessionId);
  }

  listSessions(productId: string): SessionSummary[] {
    const rows = this.db
      .prepare("SELECT * FROM sessions WHERE product_id = ? ORDER BY created_at, rowid")
      .all(productId) as unknown as SessionRow[];
    return rows.map(toSummary);
  }

  getSession(id: string): (SessionSummary & { currentStep: number }) | null {
    const r = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
    return r ? { ...toSummary(r), currentStep: r.current_step } : null;
  }

  /** CHG-008a: open → pending (closed, waiting for its review) → merged; pending can go back to open. */
  setMergeState(sessionId: string, state: MergeState): void {
    this.db
      .prepare("UPDATE sessions SET merge_state = ?, closed_at = CASE WHEN ? = 'open' THEN NULL ELSE COALESCE(closed_at, ?) END WHERE id = ?")
      .run(state, state, this.now(), sessionId);
  }

  /** CHG-008b: the user type a session was held with (a user_type node of its product), or none. */
  setUserType(sessionId: string, nodeId: string | null): void {
    this.db.prepare("UPDATE sessions SET user_type_node_id = ? WHERE id = ?").run(nodeId, sessionId);
  }

  setCurrentStep(sessionId: string, step: number): void {
    this.db.prepare("UPDATE sessions SET current_step = ? WHERE id = ?").run(step, sessionId);
  }

  // CHG-006b: story line and Block A summary

  getStory(sessionId: string): string | null {
    const r = this.db.prepare("SELECT story FROM sessions WHERE id = ?").get(sessionId) as { story: string | null } | undefined;
    return r?.story ?? null;
  }

  /** CHG-019: no Block A card left, so no story line. */
  clearStory(sessionId: string): void {
    this.db.prepare("UPDATE sessions SET story = NULL WHERE id = ?").run(sessionId);
  }

  setStory(sessionId: string, story: string): void {
    this.db.prepare("UPDATE sessions SET story = ? WHERE id = ?").run(story, sessionId);
  }

  getSummary(sessionId: string): { text: string; stale: boolean } | null {
    const r = this.db.prepare("SELECT summary, summary_stale FROM sessions WHERE id = ?").get(sessionId) as
      | { summary: string | null; summary_stale: number }
      | undefined;
    return r?.summary ? { text: r.summary, stale: r.summary_stale === 1 } : null;
  }

  /** A new summary is never stale. */
  setSummary(sessionId: string, summary: string): void {
    this.db.prepare("UPDATE sessions SET summary = ?, summary_stale = 0 WHERE id = ?").run(summary, sessionId);
  }

  /** Flags an existing summary after a Block A card changed; does nothing without one. */
  markSummaryStale(sessionId: string): void {
    this.db.prepare("UPDATE sessions SET summary_stale = 1 WHERE id = ? AND summary IS NOT NULL").run(sessionId);
  }

  // Steps

  getStepStatus(sessionId: string, step: number): StepStatus {
    const r = this.db.prepare("SELECT status FROM step_states WHERE session_id = ? AND step = ?").get(sessionId, step) as
      | { status: StepStatus }
      | undefined;
    if (!r) throw new Error(`No step ${step} in session ${sessionId}`);
    return r.status;
  }

  setStepStatus(sessionId: string, step: number, status: StepStatus): void {
    this.db.prepare("UPDATE step_states SET status = ? WHERE session_id = ? AND step = ?").run(status, sessionId, step);
  }

  /** A reached step's suggestions are fixed; an unreached one has none (CHG-021) or, from before, a dropped preview. */
  markReached(sessionId: string, step: number): void {
    this.db.prepare("UPDATE step_states SET reached = 1 WHERE session_id = ? AND step = ?").run(sessionId, step);
  }

  isReached(sessionId: string, step: number): boolean {
    const r = this.db.prepare("SELECT reached FROM step_states WHERE session_id = ? AND step = ?").get(sessionId, step) as
      | { reached: number }
      | undefined;
    return r?.reached === 1;
  }

  getStepError(sessionId: string, step: number): StepError | null {
    const r = this.db.prepare("SELECT error_code, error_message FROM step_states WHERE session_id = ? AND step = ?").get(sessionId, step) as
      | { error_code: string | null; error_message: string | null }
      | undefined;
    return r?.error_code ? { code: r.error_code as ProviderErrorCode, message: r.error_message ?? "" } : null;
  }

  setStepError(sessionId: string, step: number, error: StepError | null): void {
    this.db
      .prepare("UPDATE step_states SET error_code = ?, error_message = ? WHERE session_id = ? AND step = ?")
      .run(error?.code ?? null, error?.message ?? null, sessionId, step);
  }

  listStepStates(sessionId: string): StepState[] {
    const rows = this.db
      .prepare("SELECT step, status, say, error_code, error_message FROM step_states WHERE session_id = ? ORDER BY step")
      .all(sessionId) as { step: number; status: StepStatus; say: string | null; error_code: string | null; error_message: string | null }[];
    const suggestions = this.listAllSuggestions(sessionId);
    return rows.map((r) => {
      const own = suggestions.filter((s) => s.step === r.step).map(({ index, kind, text, state, why, tag, quote, part, stale, earlier, meta }) => ({ index, kind, text, state, why, tag, quote, part, stale, ...(earlier ? { earlier } : {}), ...(meta ? { meta } : {}) }));
      return {
        step: r.step,
        status: r.status,
        say: r.say,
        suggestions: own.length > 0 ? own : null,
        error: r.error_code ? { code: r.error_code as ProviderErrorCode, message: r.error_message ?? "" } : null,
      };
    });
  }

  // Suggestions

  /**
   * The three questions get indexes 0–2; a hypothesis, when there is one, comes last (CHG-005).
   * CHG-007: `tags` tags the questions by position (step 10: pain, need, desire).
   */
  saveSuggestions(sessionId: string, step: number, questions: string[], hypothesis: string | null = null, tags: readonly (CardTag | null)[] = []): void {
    const insert = this.db.prepare(
      "INSERT INTO suggestions (session_id, step, idx, kind, text, state, tick_order, tag) VALUES (?, ?, ?, ?, ?, 'idle', NULL, ?)",
    );
    questions.forEach((text, idx) => insert.run(sessionId, step, idx, "question", text, tags[idx] ?? null));
    if (hypothesis) insert.run(sessionId, step, questions.length, "hypothesis", hypothesis, null);
  }

  /**
   * CHG-006a: a Block A draft. Options keep their order; a proposal is stored with kind
   * "hypothesis" and its reason. The paragraph is kept on the step.
   */
  saveGuideStep(sessionId: string, step: number, say: string, options: (GuideOption & { sourceCardIds?: string[] })[]): void {
    const insert = this.db.prepare(
      "INSERT INTO suggestions (session_id, step, idx, kind, text, state, tick_order, why, tag, quote, source_card_ids, part, meta) VALUES (?, ?, ?, ?, ?, 'idle', NULL, ?, ?, ?, ?, ?, ?)",
    );
    options.forEach((o, idx) =>
      insert.run(
        sessionId,
        step,
        idx,
        o.kind === "proposal" ? "hypothesis" : "question",
        o.text,
        o.why,
        o.tag ?? null,
        o.quote ?? null,
        o.sourceCardIds?.length ? JSON.stringify(o.sourceCardIds) : null,
        o.part ?? null,
        metaJson(o.meta),
      ),
    );
    this.setSay(sessionId, step, say);
  }

  /** CHG-044: more options after the ones a step has (Clarify's second round); the paragraph stays. */
  appendGuideOptions(sessionId: string, step: number, options: GuideOption[]): void {
    const r = this.db.prepare("SELECT COALESCE(MAX(idx), -1) + 1 AS next FROM suggestions WHERE session_id = ? AND step = ?").get(sessionId, step) as { next: number };
    const insert = this.db.prepare("INSERT INTO suggestions (session_id, step, idx, kind, text, state, tick_order, why, meta) VALUES (?, ?, ?, ?, ?, 'idle', NULL, ?, ?)");
    options.forEach((o, i) => insert.run(sessionId, step, r.next + i, o.kind === "proposal" ? "hypothesis" : "question", o.text, o.why, metaJson(o.meta)));
  }

  /** CHG-044: removes some options of a step (Clarify's second round, before it is written again). */
  deleteSuggestionsWhere(sessionId: string, step: number, indices: number[]): void {
    const del = this.db.prepare("DELETE FROM suggestions WHERE session_id = ? AND step = ? AND idx = ?");
    for (const idx of indices) del.run(sessionId, step, idx);
  }

  /** CHG-039: the story interview's check of a session, or null before the first judgment. */
  getStoryCheck(sessionId: string): StoryCheck | null {
    const r = this.db.prepare("SELECT parts, follow_ups FROM story_checks WHERE session_id = ?").get(sessionId) as { parts: string; follow_ups: string } | undefined;
    return r ? { parts: JSON.parse(r.parts) as StoryCheck["parts"], followUps: JSON.parse(r.follow_ups) as StoryCheck["followUps"] } : null;
  }

  saveStoryCheck(sessionId: string, check: StoryCheck): void {
    this.db.prepare("INSERT OR REPLACE INTO story_checks (session_id, parts, follow_ups) VALUES (?, ?, ?)").run(sessionId, JSON.stringify(check.parts), JSON.stringify(check.followUps));
  }

  deleteStoryCheck(sessionId: string): void {
    this.db.prepare("DELETE FROM story_checks WHERE session_id = ?").run(sessionId);
  }

  // CHG-043: the model's pick of critical assumptions in C4, per product.

  getC4Pick(productId: string): C4Board["pick"] {
    const r = this.db.prepare("SELECT pick FROM c4_meta WHERE product_id = ?").get(productId) as { pick: string | null } | undefined;
    return r?.pick ? (JSON.parse(r.pick) as C4Board["pick"]) : null;
  }

  saveC4Pick(productId: string, pick: C4Board["pick"]): void {
    this.db.prepare("INSERT OR REPLACE INTO c4_meta (product_id, pick) VALUES (?, ?)").run(productId, pick ? JSON.stringify(pick) : null);
  }

  // CHG-040a: the trio's interview board, one JSON document per session.

  getBoard(sessionId: string): InterviewBoard | null {
    const r = this.db.prepare("SELECT data FROM interview_boards WHERE session_id = ?").get(sessionId) as { data: string } | undefined;
    return r ? (JSON.parse(r.data) as InterviewBoard) : null;
  }

  saveBoard(sessionId: string, board: InterviewBoard): void {
    this.db.prepare("INSERT OR REPLACE INTO interview_boards (session_id, data) VALUES (?, ?)").run(sessionId, JSON.stringify(board));
  }

  // CHG-040b: the merge board's pick (the model's) and choice (the opportunity the segment keeps).

  getMergeChoice(sessionId: string): MergeChoiceState {
    const r = this.db.prepare("SELECT pick, choice FROM merge_choices WHERE session_id = ?").get(sessionId) as { pick: string | null; choice: string | null } | undefined;
    const empty = emptyMergeChoice();
    const picks = r?.pick ? JSON.parse(r.pick) : null;
    const choice = r?.choice ? JSON.parse(r.choice) : null;
    // CHG-041: a row in CHG-040b's shape (a single pick and choice) is read as empty.
    return {
      picks: picks && "opps" in picks ? picks : empty.picks,
      choice: choice && "target" in choice ? choice : empty.choice,
    };
  }

  saveMergeChoice(sessionId: string, value: MergeChoiceState): void {
    this.db.prepare("INSERT OR REPLACE INTO merge_choices (session_id, pick, choice) VALUES (?, ?, ?)").run(sessionId, JSON.stringify(value.picks), JSON.stringify(value.choice));
  }

  deleteMergeChoice(sessionId: string): void {
    this.db.prepare("DELETE FROM merge_choices WHERE session_id = ?").run(sessionId);
  }

  /** CHG-029: the paragraph to say of a step, or null. */
  getSay(sessionId: string, step: number): string | null {
    const r = this.db.prepare("SELECT say FROM step_states WHERE session_id = ? AND step = ?").get(sessionId, step) as { say: string | null } | undefined;
    return r?.say ?? null;
  }

  /**
   * CHG-020: the thesis option of a step. A new one is added after the other options; a rewrite
   * replaces its text and makes it tickable again (a card already made from it stays).
   */
  saveThesis(sessionId: string, step: number, text: string, why: string): void {
    const existing = this.getSuggestions(sessionId, step).find((s) => s.part === "thesis");
    if (existing) {
      this.db
        .prepare("UPDATE suggestions SET text = ?, why = ?, state = 'idle', tick_order = NULL, stale = 0 WHERE session_id = ? AND step = ? AND idx = ?")
        .run(text, why, sessionId, step, existing.index);
      return;
    }
    const r = this.db.prepare("SELECT COALESCE(MAX(idx), -1) + 1 AS next FROM suggestions WHERE session_id = ? AND step = ?").get(sessionId, step) as { next: number };
    this.db
      .prepare("INSERT INTO suggestions (session_id, step, idx, kind, text, state, tick_order, why, part) VALUES (?, ?, ?, 'hypothesis', ?, 'idle', NULL, ?, 'thesis')")
      .run(sessionId, step, r.next, text, why);
  }

  /** CHG-020: the parts changed since the thesis was written. */
  markThesisStale(sessionId: string, step: number): void {
    this.db.prepare("UPDATE suggestions SET stale = 1 WHERE session_id = ? AND step = ? AND part = 'thesis'").run(sessionId, step);
  }

  setSay(sessionId: string, step: number, say: string | null): void {
    this.db.prepare("UPDATE step_states SET say = ? WHERE session_id = ? AND step = ?").run(say, sessionId, step);
  }

  hasSuggestions(sessionId: string, step: number): boolean {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM suggestions WHERE session_id = ? AND step = ?").get(sessionId, step) as {
      n: number;
    };
    return r.n > 0;
  }

  getSuggestions(sessionId: string, step: number): StoredSuggestion[] {
    const rows = this.db
      .prepare(`SELECT ${SUGGESTION_COLUMNS} FROM suggestions WHERE session_id = ? AND step = ? ORDER BY idx`)
      .all(sessionId, step) as unknown as SuggestionRow[];
    return rows.map((r) => ({
      index: r.idx,
      kind: r.kind,
      text: r.text,
      state: r.state,
      tickOrder: r.tick_order,
      why: r.why,
      tag: r.tag,
      quote: r.quote,
      sourceCardIds: ids(r.source_card_ids),
      part: r.part,
      stale: r.stale === 1,
      ...(r.earlier === 1 ? { earlier: true } : {}),
      meta: metaOf(r.meta),
    }));
  }

  /** Removes a step's options and its paragraph (they are generated again together). */
  deleteSuggestions(sessionId: string, step: number): void {
    this.db.prepare("DELETE FROM suggestions WHERE session_id = ? AND step = ?").run(sessionId, step);
    this.setSay(sessionId, step, null);
  }

  setSuggestionState(sessionId: string, step: number, index: number, state: SuggestionState, tickOrder: number | null): void {
    this.db
      .prepare("UPDATE suggestions SET state = ?, tick_order = ? WHERE session_id = ? AND step = ? AND idx = ?")
      .run(state, tickOrder, sessionId, step, index);
  }

  private listAllSuggestions(sessionId: string): (Suggestion & { step: number })[] {
    const rows = this.db
      .prepare(`SELECT step, ${SUGGESTION_COLUMNS} FROM suggestions WHERE session_id = ? ORDER BY step, idx`)
      .all(sessionId) as unknown as (SuggestionRow & { step: number })[];
    return rows.map((r) => ({ step: r.step, index: r.idx, kind: r.kind, text: r.text, state: r.state, why: r.why, tag: r.tag, quote: r.quote, part: r.part, stale: r.stale === 1, ...(r.earlier === 1 ? { earlier: true } : {}), meta: metaOf(r.meta) }));
  }

  // Cards

  addCard(
    sessionId: string,
    step: number,
    asked: string,
    answer: string,
    source: Card["source"],
    spellingPending = false,
    kind: CardKind = "question",
    extras: CardExtras = {},
  ): Card {
    const card: Card = {
      id: randomUUID(),
      step,
      asked,
      answer,
      source,
      kind,
      createdAt: this.now(),
      editedAt: null,
      flagged: false,
      spelling: spellingPending ? "pending" : null,
      original: null,
      tag: extras.tag ?? null,
      quote: extras.quote ?? null,
      sourceCardIds: extras.sourceCardIds ?? [],
      question: extras.question ?? null,
      part: extras.part ?? null,
      meta: extras.meta ?? null,
    };
    this.db
      .prepare(
        "INSERT INTO cards (id, session_id, step, asked, answer, source, created_at, spelling, kind, tag, quote, source_card_ids, question, suggestion_idx, part, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        card.id,
        sessionId,
        step,
        asked,
        answer,
        source,
        card.createdAt,
        card.spelling,
        kind,
        card.tag,
        card.quote,
        card.sourceCardIds.length ? JSON.stringify(card.sourceCardIds) : null,
        card.question,
        extras.suggestionIndex ?? null,
        card.part,
        metaJson(card.meta),
      );
    return card;
  }

  listCards(sessionId: string): Card[] {
    const rows = this.db
      .prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE session_id = ? ORDER BY seq`)
      .all(sessionId) as unknown as CardRow[];
    return rows.map(toCard);
  }

  getCard(sessionId: string, cardId: string): Card | null {
    const r = this.db
      .prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE session_id = ? AND id = ?`)
      .get(sessionId, cardId) as CardRow | undefined;
    return r ? toCard(r) : null;
  }

  /** Saves an edit; the edited card's own flag and any earlier spelling fix are cleared. */
  updateCard(sessionId: string, cardId: string, asked: string, answer: string, spellingPending = false): void {
    // CHG-027: a grammar suggestion is for the text it was made for.
    const before = this.getCard(sessionId, cardId);
    if (before && before.asked !== asked) this.spelling.dropGrammar("card.asked", cardId);
    if (before && before.answer !== answer) this.spelling.dropGrammar("card.answer", cardId);
    this.db
      .prepare(
        "UPDATE cards SET asked = ?, answer = ?, edited_at = ?, flagged = 0, spelling = ?, original_asked = NULL, original_answer = NULL WHERE session_id = ? AND id = ?",
      )
      .run(asked, answer, this.now(), spellingPending ? "pending" : null, sessionId, cardId);
  }

  /** CHG-004: applies a spelling fix and keeps the typed text. */
  applySpellingFix(sessionId: string, cardId: string, asked: string, answer: string, typed: { asked: string; answer: string }): void {
    this.db
      .prepare("UPDATE cards SET asked = ?, answer = ?, spelling = 'fixed', original_asked = ?, original_answer = ? WHERE session_id = ? AND id = ?")
      .run(asked, answer, typed.asked, typed.answer, sessionId, cardId);
  }

  setSpelling(sessionId: string, cardId: string, spelling: "pending" | "undone" | null): void {
    this.db.prepare("UPDATE cards SET spelling = ? WHERE session_id = ? AND id = ?").run(spelling, sessionId, cardId);
  }

  /** CHG-004: puts back exactly what was typed. */
  undoSpellingFix(sessionId: string, cardId: string): void {
    // CHG-027: a grammar suggestion was made for the corrected text.
    this.spelling.dropGrammar("card.asked", cardId);
    this.spelling.dropGrammar("card.answer", cardId);
    this.db
      .prepare(
        "UPDATE cards SET asked = original_asked, answer = original_answer, spelling = 'undone', original_asked = NULL, original_answer = NULL WHERE session_id = ? AND id = ? AND spelling = 'fixed'",
      )
      .run(sessionId, cardId);
  }

  /**
   * CHG-019: the card made from a suggested option (its index; a card from before migration 19
   * is matched by its text). Null when there is none.
   */
  findCardOfSuggestion(sessionId: string, step: number, index: number, text: string): Card | null {
    const r = this.db
      .prepare(
        `SELECT ${CARD_COLUMNS} FROM cards WHERE session_id = ? AND step = ? AND source = 'suggestion' AND (suggestion_idx = ? OR (suggestion_idx IS NULL AND asked = ?)) ORDER BY seq DESC LIMIT 1`,
      )
      .get(sessionId, step, index, text) as CardRow | undefined;
    return r ? toCard(r) : null;
  }

  /** CHG-019: true when another card of the session was built from this one (step 12 sources). */
  isCardSource(sessionId: string, cardId: string): boolean {
    return this.listCards(sessionId).some((c) => c.sourceCardIds.includes(cardId));
  }

  /** CHG-019: removes one card (Change my pick). */
  deleteCard(sessionId: string, cardId: string): void {
    this.spelling.dropGrammar("card.asked", cardId);
    this.spelling.dropGrammar("card.answer", cardId);
    this.db.prepare("DELETE FROM cards WHERE session_id = ? AND id = ?").run(sessionId, cardId);
  }

  flagCardsAfter(sessionId: string, step: number): void {
    this.db.prepare("UPDATE cards SET flagged = 1 WHERE session_id = ? AND step > ?").run(sessionId, step);
  }

  /** CHG-029: the PM changed a card's structured part (rating, frequency, severity, top pain). */
  setCardMeta(sessionId: string, cardId: string, meta: OptionMeta | null): void {
    this.db.prepare("UPDATE cards SET meta = ?, edited_at = ? WHERE session_id = ? AND id = ?").run(metaJson(meta), this.now(), sessionId, cardId);
  }

  /** CHG-007: the PM changed a card's tag (steps 10 and 12). */
  setCardTag(sessionId: string, cardId: string, tag: CardTag | null): void {
    this.db.prepare("UPDATE cards SET tag = ?, edited_at = ? WHERE session_id = ? AND id = ?").run(tag, this.now(), sessionId, cardId);
  }

  clearFlag(sessionId: string, cardId: string): void {
    this.db.prepare("UPDATE cards SET flagged = 0 WHERE session_id = ? AND id = ?").run(sessionId, cardId);
  }

  // Settings (plain key/value; the API key is only reached through secrets/key-store.ts)

  getSetting(key: string): string | null {
    const r = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    return r ? r.value : null;
  }

  setSetting(key: string, value: string | null): void {
    if (value === null) this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
    else this.db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
}

const CARD_COLUMNS =
  "id, step, asked, answer, source, kind, created_at, edited_at, flagged, spelling, original_asked, original_answer, tag, quote, source_card_ids, question, part, copied_from, meta";

interface CardRow {
  id: string;
  step: number;
  asked: string;
  answer: string;
  source: Card["source"];
  kind: CardKind;
  created_at: string;
  edited_at: string | null;
  flagged: number;
  spelling: "pending" | "fixed" | "undone" | null;
  original_asked: string | null;
  original_answer: string | null;
  tag: CardTag | null;
  quote: string | null;
  source_card_ids: string | null;
  question: string | null;
  part: OptionPart | null;
  copied_from: string | null;
  meta: string | null;
}

function toCard(r: CardRow): Card {
  return {
    id: r.id,
    step: r.step,
    asked: r.asked,
    answer: r.answer,
    source: r.source,
    kind: r.kind,
    createdAt: r.created_at,
    editedAt: r.edited_at,
    flagged: r.flagged === 1,
    spelling: r.spelling === "pending" || r.spelling === "fixed" ? r.spelling : null,
    original: r.spelling === "fixed" && r.original_asked !== null && r.original_answer !== null ? { asked: r.original_asked, answer: r.original_answer } : null,
    tag: r.tag,
    quote: r.quote,
    sourceCardIds: ids(r.source_card_ids),
    question: r.question,
    part: r.part,
    ...(r.copied_from ? { copiedFrom: r.copied_from } : {}),
    meta: metaOf(r.meta),
  };
}

function toSummary(r: SessionRow): SessionSummary {
  return {
    id: r.id,
    productId: r.product_id,
    person: r.person,
    trigger: r.trigger_text,
    entryBlock: r.entry_block,
    createdAt: r.created_at,
    mergeState: r.merge_state,
    closedAt: r.closed_at,
    userTypeNodeId: r.user_type_node_id,
    source: r.source,
    testId: r.test_id,
    roundSessionId: r.round_session_id,
    userPerson: r.user_person,
  };
}
