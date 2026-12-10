import type { SpellingStore } from "./spelling-store.ts";
import { randomUUID } from "node:crypto";
import { INTENT_SECTIONS, type IntentFact, type IntentSectionKey } from "../../shared/intent.ts";
import type { Db } from "./db.ts";

export interface StoredIntentDocument {
  id: string;
  productId: string;
  decisionId: string;
  facts: IntentFact[];
  createdAt: string;
  updatedAt: string;
}

export interface StoredIntentSection {
  key: IntentSectionKey;
  text: string;
  facts: IntentFact[];
  suggested: boolean;
  editedAt: string | null;
}

type DocRow = { id: string; product_id: string; decision_id: string; facts: string; created_at: string; updated_at: string };

const toDoc = (r: DocRow): StoredIntentDocument => ({
  id: r.id,
  productId: r.product_id,
  decisionId: r.decision_id,
  facts: JSON.parse(r.facts) as IntentFact[],
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** CHG-046: one text of a decision's intent.md. */
export interface StoredIntentMd {
  id: string;
  productId: string;
  decisionId: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  supersededAt: string | null;
}

type MdRow = { id: string; product_id: string; decision_id: string; text: string; created_at: string; updated_at: string; superseded_at: string | null };

const toMd = (r: MdRow): StoredIntentMd => ({ id: r.id, productId: r.product_id, decisionId: r.decision_id, text: r.text, createdAt: r.created_at, updatedAt: r.updated_at, supersededAt: r.superseded_at });

/** CHG-014: SQL for intent documents and their sections. Call writes inside Store.tx(). */
export class IntentStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
    /** CHG-022: told when the team saves a text, so its spelling is checked. */
    private readonly spelling: SpellingStore | null = null,
  ) {}

  /** A product's documents, newest first. */
  list(productId: string): StoredIntentDocument[] {
    const rows = this.db
      .prepare("SELECT id, product_id, decision_id, facts, created_at, updated_at FROM intent_documents WHERE product_id = ? ORDER BY created_at DESC, rowid DESC")
      .all(productId) as DocRow[];
    return rows.map(toDoc);
  }

  get(id: string): StoredIntentDocument | null {
    const r = this.db.prepare("SELECT id, product_id, decision_id, facts, created_at, updated_at FROM intent_documents WHERE id = ?").get(id) as DocRow | undefined;
    return r ? toDoc(r) : null;
  }

  byDecision(decisionId: string): StoredIntentDocument | null {
    const r = this.db.prepare("SELECT id, product_id, decision_id, facts, created_at, updated_at FROM intent_documents WHERE decision_id = ?").get(decisionId) as DocRow | undefined;
    return r ? toDoc(r) : null;
  }

  create(productId: string, decisionId: string, facts: IntentFact[]): string {
    const id = randomUUID();
    const at = this.now();
    this.db
      .prepare("INSERT INTO intent_documents (id, product_id, decision_id, facts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, productId, decisionId, JSON.stringify(facts), at, at);
    return id;
  }

  setFacts(id: string, facts: IntentFact[]): void {
    this.db.prepare("UPDATE intent_documents SET facts = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(facts), this.now(), id);
  }

  sections(documentId: string): StoredIntentSection[] {
    const rows = this.db.prepare("SELECT key, text, facts, suggested, edited_at FROM intent_sections WHERE document_id = ? ORDER BY position").all(documentId) as {
      key: IntentSectionKey;
      text: string;
      facts: string;
      suggested: number;
      edited_at: string | null;
    }[];
    return rows.map((r) => ({ key: r.key, text: r.text, facts: JSON.parse(r.facts) as IntentFact[], suggested: r.suggested === 1, editedAt: r.edited_at }));
  }

  /** Writes a suggested section (the Guide's or the facts' wording); an edited one is never passed here. */
  putSuggested(documentId: string, key: IntentSectionKey, text: string, facts: IntentFact[]): void {
    this.db
      .prepare("INSERT OR REPLACE INTO intent_sections (document_id, key, position, text, facts, suggested, edited_at) VALUES (?, ?, ?, ?, ?, 1, NULL)")
      .run(documentId, key, INTENT_SECTIONS.indexOf(key), text, JSON.stringify(facts));
    this.touch(documentId);
  }

  /** The PM's edit: no longer suggested, never overwritten by a new draft. */
  edit(documentId: string, key: IntentSectionKey, text: string): void {
    this.db.prepare("UPDATE intent_sections SET text = ?, suggested = 0, edited_at = ? WHERE document_id = ? AND key = ?").run(text, this.now(), documentId, key);
    this.spelling?.saved("intent.section", `${documentId}|${key}`, text);
    this.touch(documentId);
  }

  /** The text of the solution a decision chose (null for "None of them"). */
  solutionTitle(decisionId: string): string | null {
    const row = this.db.prepare("SELECT i.text FROM decisions d JOIN solutions s ON s.id = d.solution_id JOIN ideas i ON i.id = s.idea_id WHERE d.id = ?").get(decisionId) as
      | { text: string }
      | undefined;
    return row?.text ?? null;
  }

  /** CHG-046: the current intent.md of a decision (not superseded). */
  currentMd(decisionId: string): StoredIntentMd | null {
    const r = this.db.prepare("SELECT * FROM intent_md WHERE decision_id = ? AND superseded_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").get(decisionId) as MdRow | undefined;
    return r ? toMd(r) : null;
  }

  /** CHG-046: the earlier texts of a decision, newest first. */
  versionsMd(decisionId: string): StoredIntentMd[] {
    const rows = this.db.prepare("SELECT * FROM intent_md WHERE decision_id = ? AND superseded_at IS NOT NULL ORDER BY superseded_at DESC, rowid DESC").all(decisionId) as MdRow[];
    return rows.map(toMd);
  }

  /** CHG-050: Go back: the decision's current text becomes a version, with no new one. */
  supersedeMd(decisionId: string): void {
    this.db.prepare("UPDATE intent_md SET superseded_at = ? WHERE decision_id = ? AND superseded_at IS NULL").run(this.now(), decisionId);
  }

  /** CHG-046: a new draft; the current text, if any, becomes a version. */
  putMd(productId: string, decisionId: string, text: string): string {
    const at = this.now();
    this.db.prepare("UPDATE intent_md SET superseded_at = ? WHERE decision_id = ? AND superseded_at IS NULL").run(at, decisionId);
    const id = randomUUID();
    this.db.prepare("INSERT INTO intent_md (id, product_id, decision_id, text, created_at, updated_at, superseded_at) VALUES (?, ?, ?, ?, ?, ?, NULL)").run(id, productId, decisionId, text, at, at);
    return id;
  }

  /** The intent.md number of a decision in its product (1 for the first decision drafted, and so on). */
  numberMd(productId: string, decisionId: string): number {
    const rows = this.db.prepare("SELECT decision_id FROM intent_md WHERE product_id = ? GROUP BY decision_id ORDER BY MIN(created_at), MIN(rowid)").all(productId) as { decision_id: string }[];
    const i = rows.findIndex((r) => r.decision_id === decisionId);
    return i >= 0 ? i + 1 : rows.length + 1;
  }

  /** CHG-046: the PM's text, as typed. */
  saveMd(id: string, text: string): void {
    this.db.prepare("UPDATE intent_md SET text = ?, updated_at = ? WHERE id = ?").run(text, this.now(), id);
  }

  getMd(id: string): StoredIntentMd | null {
    const r = this.db.prepare("SELECT * FROM intent_md WHERE id = ?").get(id) as MdRow | undefined;
    return r ? toMd(r) : null;
  }

  deleteProduct(productId: string): void {
    this.db.prepare("DELETE FROM intent_md WHERE product_id = ?").run(productId);
    this.db.prepare("DELETE FROM intent_sections WHERE document_id IN (SELECT id FROM intent_documents WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM intent_documents WHERE product_id = ?").run(productId);
  }

  private touch(id: string): void {
    this.db.prepare("UPDATE intent_documents SET updated_at = ? WHERE id = ?").run(this.now(), id);
  }
}
