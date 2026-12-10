import { type MergeBoardLane, type MergeBoardStage, type MergeBoardView, type MergedOpp, type MomentSummary, type OppKind, type TargetRow, normaliseForMatch } from "../../shared/board.ts";
import type { Card, MergeItem, ProductTree, SessionSummary } from "../../shared/types.ts";
import { JOURNEY_STEP, PAINS_STEP, PRIORITIZE_STEP, PRODUCT_GOAL_STEP, isGuardrail } from "../../shared/steps.ts";
import type { Store } from "../storage/store.ts";
import { topPainOf } from "./merge-engine.ts";
import { groupOf, roundOf } from "./rounds.ts";

/**
 * CHG-040b: the merge board, read from stored data only (no model): the segment's interviews with
 * a finished board (the merged ones and the one being merged), the tree as it is, and the Scribe's
 * proposals for the session being merged. Keys: a tree node's id, or "card:<id>" for a card of
 * the session being merged that will become a new node.
 */

type Placed = Pick<MergeItem, "cardId" | "proposal" | "targetNodeId" | "decision" | "moved">;

export interface MergeBoardData {
  view: Omit<MergeBoardView, "moment" | "target">;
  /** For the pick calls: the merged opportunities in order. */
  opps: MergedOpp[];
  /** CHG-041: round 2's rows, by stage key. */
  rows: Record<string, TargetRow[]>;
}

const SEVERITY_RANK: Record<string, number> = { High: 3, Medium: 2, Low: 1 };

const personOf = (s: SessionSummary) => s.userPerson ?? s.person;

/** The sessions with a lane: same round, a finished interview board, merged or being merged now. */
export function laneSessions(store: Store, session: SessionSummary): SessionSummary[] {
  const round = roundOf(session);
  const others = round ? store.listSessions(session.productId).filter((x) => x.id !== session.id && roundOf(x) === round && x.mergeState === "merged" && store.getBoard(x.id)?.finished) : [];
  return [...others.sort((a, b) => a.createdAt.localeCompare(b.createdAt)), session];
}

/** CHG-040b: the round's product goal, as said, or null. */
export function productGoalOf(store: Store, session: SessionSummary): string | null {
  const from = roundOf(session) ?? session.id;
  if (!store.getSession(from)) return null;
  const goal = store.listCards(from).filter((c) => c.step === PRODUCT_GOAL_STEP && (c.kind === "proposal" || c.answer.trim()));
  const text = goal.map((c) => (c.kind === "proposal" && !c.answer.trim() ? c.asked : c.answer || c.asked)).join(" ").trim();
  return text || null;
}

export function buildMergeBoard(store: Store, tree: ProductTree, session: SessionSummary, items: readonly Placed[]): MergeBoardData {
  const sessions = laneSessions(store, session);
  const nodeOfCard = new Map<string, string>();
  for (const n of tree.nodes) for (const e of n.evidence) nodeOfCard.set(e.cardId, n.id);
  const nodeText = new Map(tree.nodes.map((n) => [n.id, n.text]));
  const itemOf = new Map(items.map((i) => [i.cardId, i]));

  /** Where a card goes: the node it is (merged), or the node the Scribe says it is the same as. */
  const keyOf = (s: SessionSummary, card: Card): string => {
    if (s.id !== session.id) return nodeOfCard.get(card.id) ?? `card:${card.id}`;
    const item = itemOf.get(card.id);
    const place = item?.decision === "moved" && item.moved ? item.moved : item;
    return place?.proposal === "same" && place.targetNodeId && nodeText.has(place.targetNodeId) ? place.targetNodeId : `card:${card.id}`;
  };

  const cardsOf = new Map(sessions.map((s) => [s.id, store.listCards(s.id)]));
  const stageCards = (s: SessionSummary) => cardsOf.get(s.id)!.filter((c) => c.step === JOURNEY_STEP && c.kind === "proposal" && c.meta?.board);
  const stageKeyOf = (s: SessionSummary, stageName: string | undefined): string | null => {
    const card = stageCards(s).find((c) => c.asked === stageName);
    return card ? keyOf(s, card) : null;
  };

  // Unified stages, ordered by their average place in the interviews' journeys.
  const places = new Map<string, { text: string; at: number[]; sessions: Set<string> }>();
  for (const s of sessions) {
    const cards = stageCards(s);
    cards.forEach((c, i) => {
      const key = keyOf(s, c);
      const p = places.get(key) ?? { text: nodeText.get(key) ?? c.asked, at: [], sessions: new Set<string>() };
      p.at.push(cards.length > 1 ? i / (cards.length - 1) : 0);
      p.sessions.add(s.id);
      places.set(key, p);
    });
  }
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const stages: MergeBoardStage[] = [...places.entries()]
    .sort((a, b) => avg(a[1].at) - avg(b[1].at))
    .map(([key, p]) => ({ key, text: p.text, isNew: key.startsWith("card:") && sessions.length > 1 }));

  // Left-out opportunities of every lane, grouped by their words.
  const leftOutCount = new Map<string, number>();
  const leftOutOf = (s: SessionSummary) => {
    const board = store.getBoard(s.id);
    if (!board) return [];
    const stageName = new Map(board.stages.map((st) => [st.id, st.name]));
    return board.opps.filter((o) => !o.ticked && o.kind !== "solution").map((o) => ({ text: o.text, stageKey: stageKeyOf(s, stageName.get(o.stageId)) }));
  };
  const leftOutBySession = new Map(sessions.map((s) => [s.id, leftOutOf(s)]));
  for (const list of leftOutBySession.values()) for (const k of new Set(list.map((l) => normaliseForMatch(l.text)))) leftOutCount.set(k, (leftOutCount.get(k) ?? 0) + 1);

  const lanes: MergeBoardLane[] = [];
  const factGroups = new Map<string, { stageKey: string; text: string; people: Set<string> }>();
  const oppGroups = new Map<string, { opp: MergedOpp; sessions: Set<string>; tops: Set<string>; freq: string[]; sev: string[]; perUser: { sessionId: string; person: string; severity: string | null }[] }>();
  for (const s of sessions) {
    const cards = cardsOf.get(s.id)!;
    const top = topPainOf(cards);
    const lane: MergeBoardLane = { sessionId: s.id, person: personOf(s), merging: s.id === session.id, facts: {}, opps: {}, leftOut: {} };
    for (const c of cards.filter((x) => x.step === JOURNEY_STEP && x.meta?.fact)) {
      const stageKey = stageKeyOf(s, c.meta!.stage);
      if (!stageKey) continue;
      (lane.facts[stageKey] ??= []).push(c.answer);
      const key = keyOf(s, c);
      const g = factGroups.get(key) ?? { stageKey, text: nodeText.get(key) ?? c.answer, people: new Set<string>() };
      g.people.add(personOf(s));
      factGroups.set(key, g);
    }
    for (const c of cards.filter((x) => x.step === PAINS_STEP && x.kind === "proposal" && x.meta?.board)) {
      const stageKey = stageKeyOf(s, c.meta!.stage);
      if (!stageKey) continue;
      const row = [...cards].reverse().find((r) => r.step === PRIORITIZE_STEP && !r.meta?.top && r.meta?.letter === c.meta!.letter && r.meta?.frequency);
      const isTop = top?.top.id === c.id;
      const kind = (c.tag === "idea" ? null : c.tag) as OppKind | null;
      (lane.opps[stageKey] ??= []).push({ text: c.asked, kind, top: isTop, frequency: row?.meta?.frequency ?? null, severity: row?.meta?.severity ?? null });
      const key = keyOf(s, c);
      const g = oppGroups.get(key) ?? { opp: { key, stageKey, text: nodeText.get(key) ?? c.asked, kind, users: 0, topFor: 0, frequency: null, severity: null }, sessions: new Set<string>(), tops: new Set<string>(), freq: [], sev: [], perUser: [] };
      g.sessions.add(s.id);
      if (isTop) g.tops.add(s.id);
      if (row?.meta?.frequency) g.freq.push(row.meta.frequency);
      if (row?.meta?.severity) g.sev.push(row.meta.severity);
      g.perUser.push({ sessionId: s.id, person: personOf(s), severity: row?.meta?.severity ?? null });
      oppGroups.set(key, g);
    }
    for (const l of leftOutBySession.get(s.id)!) {
      if (!l.stageKey) continue;
      (lane.leftOut[l.stageKey] ??= []).push({ text: l.text, repeated: leftOutCount.get(normaliseForMatch(l.text)) ?? 1 });
    }
    lanes.push(lane);
  }

  const mostCommon = (xs: string[]) => (xs.length === 0 ? null : [...new Set(xs)].sort((a, b) => xs.filter((x) => x === b).length - xs.filter((x) => x === a).length)[0]!);
  const order = new Map(stages.map((st, i) => [st.key, i]));
  const opps = [...oppGroups.values()]
    .map((g) => ({ ...g.opp, users: g.sessions.size, topFor: g.tops.size, frequency: mostCommon(g.freq), severity: mostCommon(g.sev) }))
    .sort((a, b) => (order.get(a.stageKey) ?? 0) - (order.get(b.stageKey) ?? 0));
  const leftOut = new Map<string, { stageKey: string; text: string; count: number }>();
  for (const list of leftOutBySession.values()) {
    for (const l of list) {
      const k = normaliseForMatch(l.text);
      if (l.stageKey && !leftOut.has(k)) leftOut.set(k, { stageKey: l.stageKey, text: l.text, count: leftOutCount.get(k) ?? 1 });
    }
  }

  // What the merge changed, for the session being merged.
  const changes: string[] = [];
  const who = personOf(session);
  const current = cardsOf.get(session.id)!;
  for (const c of current.filter((x) => x.step === JOURNEY_STEP || x.step === PAINS_STEP)) {
    const item = itemOf.get(c.id);
    const place = item?.decision === "moved" && item.moved ? item.moved : item;
    const isStage = c.step === JOURNEY_STEP && c.kind === "proposal";
    const what = isStage ? "Stage" : c.meta?.fact ? "Said" : "Opportunity";
    const text = c.kind === "proposal" ? c.asked : c.answer;
    const target = place?.targetNodeId ? nodeText.get(place.targetNodeId) : undefined;
    if (place?.proposal === "same" && target) changes.push(normaliseForMatch(target) === normaliseForMatch(text) ? `${what} · ${who}'s “${text}” is the same as the one already on the board` : `${what} · ${who}'s “${text}” joins “${target}”`);
    else if (place?.proposal === "conflict" && target) changes.push(`${what} · ${who}'s “${text}” contradicts “${target}”: both are kept, as a pair`);
    else if (isStage && sessions.length > 1) changes.push(`Stage · ${who}'s “${text}” is a new stage (nobody else had it)`);
  }
  for (const l of leftOutBySession.get(session.id)!) {
    const n = leftOutCount.get(normaliseForMatch(l.text)) ?? 1;
    if (n > 1) changes.push(`Left out · ${who}'s “${l.text}” was also left out in ${n - 1} other ${n - 1 === 1 ? "interview" : "interviews"}`);
  }

  // CHG-041: round 1, one summary per stage; round 2, the rows of each stage on the four factors.
  const groups = [...oppGroups.values()];
  const moments: MomentSummary[] = stages.map((st) => {
    const here = groups.filter((g) => g.opp.stageKey === st.key);
    const inStage = opps.filter((o) => o.stageKey === st.key);
    const worst = inStage.map((o) => o.severity).filter((v): v is string => !!v).sort((a, b) => (SEVERITY_RANK[b] ?? 0) - (SEVERITY_RANK[a] ?? 0))[0] ?? null;
    return { stageKey: st.key, text: st.text, opps: here.length, users: new Set(here.flatMap((g) => [...g.sessions])).size, topFor: new Set(here.flatMap((g) => [...g.tops])).size, worstSeverity: worst };
  });
  const lanesBySession = new Map(lanes.map((l) => [l.sessionId, l]));
  const company = [
    ...tree.nodes.filter((n) => n.kind === "outcome").map((n) => `Product goal: ${n.text}`),
    ...tree.nodes.filter((n) => n.kind === "goal" && isGuardrail(n.text)).map((n) => n.text),
    ...tree.nodes.filter((n) => n.kind === "rationale").slice(0, 1).map((n) => `Why us: ${n.text}`),
  ].slice(0, 3);
  const rows: Record<string, TargetRow[]> = {};
  for (const st of stages) {
    rows[st.key] = opps
      .filter((o) => o.stageKey === st.key)
      .map((o) => {
        const g = oppGroups.get(o.key)!;
        const tellers = new Set(g.perUser.map((u) => u.sessionId));
        const evidence = g.perUser.flatMap((u) => (lanesBySession.get(u.sessionId)?.facts[st.key] ?? []).map((text) => ({ text, person: u.person })));
        const market = tree.nodes.filter((n) => n.kind === "alternative" && n.evidence.some((e) => tellers.has(e.sessionId))).slice(0, 3).map((n) => n.text);
        const size = [`${o.users} of ${sessions.length} users`, ...(o.topFor > 0 ? [`top for ${o.topFor}`] : []), ...(o.frequency ? [o.frequency.toLowerCase()] : [])].join(" · ");
        return {
          key: o.key,
          text: o.text,
          kind: o.kind,
          size,
          customer: { severities: g.perUser.filter((u) => u.severity).map((u) => ({ person: u.person, severity: u.severity! })), said: evidence[0] ?? null },
          market,
          company,
          evidence,
        };
      });
  }

  const outcome = productGoalOf(store, session);
  return {
    view: {
      group: groupOf(store, roundOf(session)),
      outcome,
      people: sessions.map(personOf),
      stages,
      lanes,
      merged: { facts: [...factGroups.values()].map((g) => ({ stageKey: g.stageKey, text: g.text, people: [...g.people] })), opps, leftOut: [...leftOut.values()], of: sessions.length },
      changes,
      moments,
    },
    opps,
    rows,
  };
}
