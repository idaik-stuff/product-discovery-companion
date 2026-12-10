import type { SpellingStore } from "./spelling-store.ts";
import { randomUUID } from "node:crypto";
import type { Idea, IdeaAnswer, IdeaCritique, IdeaOrigin, IdeaType, Lens, Lever, MvpItem, MvpItemKind, SolutionRating, StoryStep } from "../../shared/types.ts";
import type { Db } from "./db.ts";

interface IdeaRow {
  id: string;
  text: string;
  type: IdeaType | null;
  origin: IdeaOrigin;
  author: string | null;
  lens: Lens | null;
  source_node_id: string | null;
  chosen: number;
  lever: Lever | null;
  answer: string | null;
  mechanism: string | null;
  differs: string | null;
  riskiest: string | null;
  critic: string | null;
  solution_id: string | null;
  dropped_at: string | null;
}

/** CHG-042a */
export interface IdeationMeta {
  hmw: { text: string; by: "model" | "team" } | null;
  explored: boolean;
  pick: { ideaIds: string[]; why: string; wrongIf: string } | null;
  /** CHG-042b: the wall changed since the critic last ran. */
  criticStale: boolean;
}

export interface StoredSolution {
  id: string;
  ideaId: string;
  howItSolves: string;
  howSuggested: boolean;
  guardrailWarning: string | null;
  /** CHG-030 */
  impact: SolutionRating | null;
  effort: SolutionRating | null;
}

/** CHG-030: an MVP row. */
export interface StoredMvp {
  id: string;
  productId: string;
  opportunityId: string;
  solutionId: string;
  reason: string;
  segment: string | null;
  closingLine: string;
  closingEdited: boolean;
  createdAt: string;
  supersededAt: string | null;
}

function ratingOf(json: string | null): SolutionRating | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as SolutionRating;
    return v && typeof v.level === "string" ? v : null;
  } catch {
    return null;
  }
}

type MvpRow = {
  id: string;
  product_id: string;
  opportunity_id: string;
  solution_id: string;
  reason: string;
  segment: string | null;
  closing_line: string;
  closing_edited: number;
  created_at: string;
  superseded_at: string | null;
};

function toMvp(r: MvpRow): StoredMvp {
  return {
    id: r.id,
    productId: r.product_id,
    opportunityId: r.opportunity_id,
    solutionId: r.solution_id,
    reason: r.reason,
    segment: r.segment,
    closingLine: r.closing_line,
    closingEdited: r.closing_edited === 1,
    createdAt: r.created_at,
    supersededAt: r.superseded_at,
  };
}

/** CHG-010: SQL for idea boards, solutions and story maps. Call writes inside Store.tx(). */
export class IdeationStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
    /** CHG-022: told when the team saves a text, so its spelling is checked. */
    private readonly spelling: SpellingStore | null = null,
  ) {}

  listIdeas(opportunityId: string): Idea[] {
    const rows = this.db
      .prepare(
        "SELECT i.id, i.text, i.type, i.origin, i.author, i.lens, i.source_node_id, i.chosen, i.lever, i.answer, i.mechanism, i.differs, i.riskiest, i.critic, s.id AS solution_id, s.dropped_at FROM ideas i LEFT JOIN solutions s ON s.idea_id = i.id WHERE i.opportunity_id = ? ORDER BY i.created_at, i.rowid",
      )
      .all(opportunityId) as unknown as IdeaRow[];
    return rows.map(toIdea);
  }

  /** CHG-013b: every idea of a product, whatever its opportunity (earlier targets included). */
  listIdeasOfProduct(productId: string): Idea[] {
    const rows = this.db
      .prepare(
        "SELECT i.id, i.text, i.type, i.origin, i.author, i.lens, i.source_node_id, i.chosen, i.lever, i.answer, i.mechanism, i.differs, i.riskiest, i.critic, s.id AS solution_id, s.dropped_at FROM ideas i LEFT JOIN solutions s ON s.idea_id = i.id WHERE i.product_id = ? ORDER BY i.created_at, i.rowid",
      )
      .all(productId) as unknown as IdeaRow[];
    return rows.map(toIdea);
  }

  getIdea(ideaId: string): (Idea & { productId: string; opportunityId: string }) | null {
    const r = this.db
      .prepare(
        "SELECT i.id, i.text, i.type, i.origin, i.author, i.lens, i.source_node_id, i.chosen, i.lever, i.answer, i.mechanism, i.differs, i.riskiest, i.critic, i.product_id, i.opportunity_id, s.id AS solution_id, s.dropped_at FROM ideas i LEFT JOIN solutions s ON s.idea_id = i.id WHERE i.id = ?",
      )
      .get(ideaId) as (IdeaRow & { product_id: string; opportunity_id: string }) | undefined;
    return r ? { ...toIdea(r), productId: r.product_id, opportunityId: r.opportunity_id } : null;
  }

  /** CHG-042a: per target, the How-might-we line, whether the Explorer ran, and the model's pick. */
  getMeta(opportunityId: string): IdeationMeta {
    const r = this.db.prepare("SELECT hmw, hmw_by, explored, pick, critic_stale FROM ideation_meta WHERE opportunity_id = ?").get(opportunityId) as { hmw: string | null; hmw_by: string | null; explored: number; pick: string | null; critic_stale: number } | undefined;
    return {
      hmw: r?.hmw ? { text: r.hmw, by: (r.hmw_by as "model" | "team") ?? "model" } : null,
      explored: !!r?.explored,
      pick: r?.pick ? JSON.parse(r.pick) : null,
      criticStale: r ? !!r.critic_stale : true,
    };
  }

  saveMeta(opportunityId: string, meta: IdeationMeta): void {
    this.db
      .prepare("INSERT OR REPLACE INTO ideation_meta (opportunity_id, hmw, hmw_by, explored, pick, critic_stale) VALUES (?, ?, ?, ?, ?, ?)")
      .run(opportunityId, meta.hmw?.text ?? null, meta.hmw?.by ?? null, meta.explored ? 1 : 0, meta.pick ? JSON.stringify(meta.pick) : null, meta.criticStale ? 1 : 0);
  }

  /** CHG-042b: the critic's check on one idea (null clears it). */
  setCritic(ideaId: string, critique: IdeaCritique | null): void {
    this.db.prepare("UPDATE ideas SET critic = ? WHERE id = ?").run(critique ? JSON.stringify(critique) : null, ideaId);
  }

  addIdea(
    productId: string,
    opportunityId: string,
    idea: { text: string; type: IdeaType | null; origin: IdeaOrigin; author?: string | null; lens?: Lens | null; sourceNodeId?: string | null; lever?: Lever | null; answer?: IdeaAnswer | null; mechanism?: string | null; differs?: string | null; riskiest?: string | null },
  ): string {
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO ideas (id, product_id, opportunity_id, text, type, origin, author, lens, source_node_id, chosen, created_at, lever, answer, mechanism, differs, riskiest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)")
      .run(id, productId, opportunityId, idea.text, idea.type, idea.origin, idea.author ?? null, idea.lens ?? null, idea.sourceNodeId ?? null, this.now(), idea.lever ?? null, idea.answer ? JSON.stringify(idea.answer) : null, idea.mechanism ?? null, idea.differs ?? null, idea.riskiest ?? null);
    // CHG-022: only the team's own ideas; the others are quoted or drafted.
    if (idea.origin === "team") this.spelling?.saved("idea.text", id, idea.text);
    return id;
  }

  updateIdea(ideaId: string, fields: { text?: string; type?: IdeaType | null; author?: string | null; chosen?: boolean; lever?: Lever | null; answer?: IdeaAnswer | null }): void {
    const current = this.getIdea(ideaId);
    if (!current) return;
    const answer = fields.answer !== undefined ? fields.answer : current.answer;
    this.db
      .prepare("UPDATE ideas SET text = ?, type = ?, author = ?, chosen = ?, lever = ?, answer = ? WHERE id = ?")
      .run(
        fields.text ?? current.text,
        fields.type !== undefined ? fields.type : current.type,
        fields.author !== undefined ? fields.author : current.author,
        (fields.chosen ?? current.chosen) ? 1 : 0,
        fields.lever !== undefined ? fields.lever : current.lever,
        answer ? JSON.stringify(answer) : null,
        ideaId,
      );
    if (fields.text !== undefined) this.spelling?.savedIfChanged("idea.text", ideaId, current.text, fields.text);
  }

  /** Deletes an idea and, if it was chosen, its solution and story map. */
  deleteIdea(ideaId: string): void {
    const solution = this.db.prepare("SELECT id FROM solutions WHERE idea_id = ?").get(ideaId) as { id: string } | undefined;
    if (solution) this.deleteSolution(solution.id);
    this.db.prepare("DELETE FROM ideas WHERE id = ?").run(ideaId);
  }

  // Solutions and story maps

  createSolution(ideaId: string): string {
    const id = randomUUID();
    this.db.prepare("INSERT INTO solutions (id, idea_id, created_at) VALUES (?, ?, ?)").run(id, ideaId, this.now());
    return id;
  }

  getSolution(solutionId: string): StoredSolution | null {
    const r = this.db.prepare("SELECT id, idea_id, how_it_solves, how_suggested, guardrail_warning, impact, effort FROM solutions WHERE id = ?").get(solutionId) as
      | { id: string; idea_id: string; how_it_solves: string; how_suggested: number; guardrail_warning: string | null; impact: string | null; effort: string | null }
      | undefined;
    return r
      ? { id: r.id, ideaId: r.idea_id, howItSolves: r.how_it_solves, howSuggested: r.how_suggested === 1, guardrailWarning: r.guardrail_warning, impact: ratingOf(r.impact), effort: ratingOf(r.effort) }
      : null;
  }

  /** CHG-030: user impact or effort of a solution. */
  setRating(solutionId: string, field: "impact" | "effort", rating: SolutionRating | null): void {
    const sql = field === "impact" ? "UPDATE solutions SET impact = ? WHERE id = ?" : "UPDATE solutions SET effort = ? WHERE id = ?";
    this.db.prepare(sql).run(rating ? JSON.stringify(rating) : null, solutionId);
  }

  // CHG-030: MVPs

  currentMvp(opportunityId: string): StoredMvp | null {
    const r = this.db.prepare("SELECT * FROM mvps WHERE opportunity_id = ? AND superseded_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").get(opportunityId) as MvpRow | undefined;
    return r ? toMvp(r) : null;
  }

  getMvp(mvpId: string): StoredMvp | null {
    const r = this.db.prepare("SELECT * FROM mvps WHERE id = ?").get(mvpId) as MvpRow | undefined;
    return r ? toMvp(r) : null;
  }

  /** Earlier MVPs of a target, newest first. */
  supersededMvps(opportunityId: string): StoredMvp[] {
    const rows = this.db.prepare("SELECT * FROM mvps WHERE opportunity_id = ? AND superseded_at IS NOT NULL ORDER BY superseded_at DESC, rowid DESC").all(opportunityId) as unknown as MvpRow[];
    return rows.map(toMvp);
  }

  /** CHG-050: Go back: the target's current MVP is superseded with no new one in its place. */
  supersedeMvp(opportunityId: string): void {
    this.db.prepare("UPDATE mvps SET superseded_at = ? WHERE opportunity_id = ? AND superseded_at IS NULL").run(this.now(), opportunityId);
  }

  /** A new MVP supersedes the current one of the same target. */
  addMvp(m: { productId: string; opportunityId: string; solutionId: string; reason: string; segment: string | null; closingLine: string }): string {
    this.db.prepare("UPDATE mvps SET superseded_at = ? WHERE opportunity_id = ? AND superseded_at IS NULL").run(this.now(), m.opportunityId);
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO mvps (id, product_id, opportunity_id, solution_id, reason, segment, closing_line, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, m.productId, m.opportunityId, m.solutionId, m.reason, m.segment, m.closingLine, this.now());
    return id;
  }

  setMvpSegment(mvpId: string, segment: string | null): void {
    this.db.prepare("UPDATE mvps SET segment = ? WHERE id = ?").run(segment, mvpId);
  }

  setClosingLine(mvpId: string, text: string, edited: boolean): void {
    this.db.prepare("UPDATE mvps SET closing_line = ?, closing_edited = ? WHERE id = ?").run(text, edited ? 1 : 0, mvpId);
  }

  listMvpItems(mvpId: string): MvpItem[] {
    const rows = this.db.prepare("SELECT id, kind, text, mitigation, suggested, assumption_id FROM mvp_items WHERE mvp_id = ? ORDER BY position, rowid").all(mvpId) as {
      id: string;
      kind: MvpItemKind;
      text: string;
      mitigation: string | null;
      suggested: number;
      assumption_id: string | null;
    }[];
    return rows.map((r) => ({ id: r.id, kind: r.kind, text: r.text, mitigation: r.mitigation, suggested: r.suggested === 1, assumptionId: r.assumption_id }));
  }

  /** Replaces the suggested items with a new draft, keeping the PM's own items after them. */
  replaceSuggestedMvpItems(mvpId: string, items: { kind: MvpItemKind; text: string; mitigation: string | null }[]): void {
    const kept = this.listMvpItems(mvpId).filter((i) => !i.suggested);
    this.db.prepare("DELETE FROM mvp_items WHERE mvp_id = ?").run(mvpId);
    const insert = this.db.prepare("INSERT INTO mvp_items (id, mvp_id, kind, text, mitigation, position, suggested, assumption_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    items.forEach((i, n) => insert.run(randomUUID(), mvpId, i.kind, i.text, i.mitigation, n, 1, null));
    kept.forEach((i, n) => insert.run(i.id, mvpId, i.kind, i.text, i.mitigation, items.length + n, 0, i.assumptionId));
  }

  addMvpItem(mvpId: string, item: { kind: MvpItemKind; text: string; mitigation: string | null }): void {
    const n = this.listMvpItems(mvpId).length;
    this.db.prepare("INSERT INTO mvp_items (id, mvp_id, kind, text, mitigation, position, suggested) VALUES (?, ?, ?, ?, ?, ?, 0)").run(randomUUID(), mvpId, item.kind, item.text, item.mitigation, n);
  }

  getMvpItem(itemId: string): (MvpItem & { mvpId: string }) | null {
    const r = this.db.prepare("SELECT mvp_id FROM mvp_items WHERE id = ?").get(itemId) as { mvp_id: string } | undefined;
    if (!r) return null;
    const item = this.listMvpItems(r.mvp_id).find((i) => i.id === itemId);
    return item ? { ...item, mvpId: r.mvp_id } : null;
  }

  editMvpItem(itemId: string, text: string, mitigation: string | null): void {
    this.db.prepare("UPDATE mvp_items SET text = ?, mitigation = ?, suggested = 0 WHERE id = ?").run(text, mitigation, itemId);
  }

  setItemAssumption(itemId: string, assumptionId: string): void {
    this.db.prepare("UPDATE mvp_items SET assumption_id = ? WHERE id = ?").run(assumptionId, itemId);
  }

  deleteMvpItem(itemId: string): void {
    this.db.prepare("DELETE FROM mvp_items WHERE id = ?").run(itemId);
  }

  /** CHG-015a: dropped after a learning card (null restores it). */
  setDropped(solutionId: string, dropped: boolean): void {
    this.db.prepare("UPDATE solutions SET dropped_at = ? WHERE id = ?").run(dropped ? this.now() : null, solutionId);
  }

  isDropped(solutionId: string): boolean {
    const r = this.db.prepare("SELECT dropped_at FROM solutions WHERE id = ?").get(solutionId) as { dropped_at: string | null } | undefined;
    return !!r?.dropped_at;
  }

  setHow(solutionId: string, text: string, suggested: boolean): void {
    this.db.prepare("UPDATE solutions SET how_it_solves = ?, how_suggested = ? WHERE id = ?").run(text, suggested ? 1 : 0, solutionId);
    if (!suggested) this.spelling?.saved("solution.how", solutionId, text);
  }

  setGuardrailWarning(solutionId: string, warning: string | null): void {
    this.db.prepare("UPDATE solutions SET guardrail_warning = ? WHERE id = ?").run(warning, solutionId);
  }

  listSteps(solutionId: string): StoryStep[] {
    const rows = this.db.prepare("SELECT id, position, text, suggested FROM story_steps WHERE solution_id = ? ORDER BY position, rowid").all(solutionId) as {
      id: string;
      position: number;
      text: string;
      suggested: number;
    }[];
    return rows.map((r) => ({ id: r.id, position: r.position, text: r.text, suggested: r.suggested === 1 }));
  }

  /** Replaces the suggested steps with a new draft, keeping the PM's own steps after them. */
  replaceSuggestedSteps(solutionId: string, texts: string[]): void {
    const kept = this.listSteps(solutionId).filter((s) => !s.suggested);
    this.db.prepare("DELETE FROM story_steps WHERE solution_id = ?").run(solutionId);
    const insert = this.db.prepare("INSERT INTO story_steps (id, solution_id, position, text, suggested) VALUES (?, ?, ?, ?, ?)");
    texts.forEach((t, i) => insert.run(randomUUID(), solutionId, i, t, 1));
    kept.forEach((s, i) => insert.run(s.id, solutionId, texts.length + i, s.text, 0));
  }

  addStep(solutionId: string, text: string): void {
    const n = this.listSteps(solutionId).length;
    const id = randomUUID();
    this.db.prepare("INSERT INTO story_steps (id, solution_id, position, text, suggested) VALUES (?, ?, ?, ?, 0)").run(id, solutionId, n, text);
    this.spelling?.saved("step.text", id, text);
  }

  stepSolution(stepId: string): string | null {
    const r = this.db.prepare("SELECT solution_id FROM story_steps WHERE id = ?").get(stepId) as { solution_id: string } | undefined;
    return r?.solution_id ?? null;
  }

  editStep(stepId: string, text: string): void {
    this.db.prepare("UPDATE story_steps SET text = ?, suggested = 0 WHERE id = ?").run(text, stepId);
    this.spelling?.saved("step.text", stepId, text);
  }

  deleteStep(stepId: string): void {
    this.db.prepare("DELETE FROM story_steps WHERE id = ?").run(stepId);
  }

  /** Sets the order of a solution's steps to `ids`, in order. */
  reorderSteps(solutionId: string, ids: string[]): void {
    const set = this.db.prepare("UPDATE story_steps SET position = ? WHERE id = ? AND solution_id = ?");
    ids.forEach((id, i) => set.run(i, id, solutionId));
  }

  private deleteSolution(solutionId: string): void {
    // CHG-030: its MVPs (current and earlier) go with it.
    this.db.prepare("DELETE FROM mvp_items WHERE mvp_id IN (SELECT id FROM mvps WHERE solution_id = ?)").run(solutionId);
    this.db.prepare("DELETE FROM mvps WHERE solution_id = ?").run(solutionId);
    // CHG-011: assumptions linked to it stay (they may serve other solutions); the link goes.
    this.db.prepare("DELETE FROM assumption_solutions WHERE solution_id = ?").run(solutionId);
    this.db.prepare("DELETE FROM story_steps WHERE solution_id = ?").run(solutionId);
    this.db.prepare("DELETE FROM solutions WHERE id = ?").run(solutionId);
  }

  /** Deleting a product deletes its boards. */
  deleteProduct(productId: string): void {
    this.db.prepare("DELETE FROM mvp_items WHERE mvp_id IN (SELECT id FROM mvps WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM mvps WHERE product_id = ?").run(productId);
    this.db.prepare("DELETE FROM story_steps WHERE solution_id IN (SELECT s.id FROM solutions s JOIN ideas i ON i.id = s.idea_id WHERE i.product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM solutions WHERE idea_id IN (SELECT id FROM ideas WHERE product_id = ?)").run(productId);
    this.db.prepare("DELETE FROM ideas WHERE product_id = ?").run(productId);
  }
}

function toIdea(r: IdeaRow): Idea {
  return {
    id: r.id,
    text: r.text,
    type: r.type,
    origin: r.origin,
    author: r.author,
    lens: r.lens,
    sourceNodeId: r.source_node_id,
    lever: r.lever ?? null,
    answer: r.answer ? (JSON.parse(r.answer) as IdeaAnswer) : null,
    mechanism: r.mechanism ?? null,
    differs: r.differs ?? null,
    riskiest: r.riskiest ?? null,
    critic: r.critic ? (JSON.parse(r.critic) as IdeaCritique) : null,
    chosen: r.chosen === 1,
    solutionId: r.solution_id,
    dropped: r.dropped_at !== null,
  };
}
