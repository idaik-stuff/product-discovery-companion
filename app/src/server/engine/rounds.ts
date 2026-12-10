import type { Card, ExploredGroup, RoundInfo, SessionSummary } from "../../shared/types.ts";
import { TARGET_STEP, USER_TYPES_STEP, chosenGroupCard, gridShape, groupText, normaliseGroup, stepDef, userTypesShape } from "../../shared/steps.ts";
import type { Store } from "../storage/store.ts";

/**
 * CHG-025: rounds. A round is step 6 (steps 6 to 8 before CHG-026) plus Block B for one user type. Everything here is
 * read from stored data (sessions, their step 6 options and cards); nothing is generated.
 */

/**
 * The round a session belongs to: its stored link, or, for a stakeholder session with no link
 * (entry A, created as today), the session itself. Null for a Block B session with no round.
 */
export function roundOf(s: Pick<SessionSummary, "id" | "entryBlock" | "source" | "roundSessionId">): string | null {
  if (s.roundSessionId) return s.roundSessionId;
  return s.entryBlock === "A" && s.source === "interview" ? s.id : null;
}

/** A session is a new round when it points to itself: its steps 0 to 5 are copies. */
export function isNewRound(s: Pick<SessionSummary, "id" | "roundSessionId">): boolean {
  return s.roundSessionId === s.id;
}

/** The step 6 card that chose the round's user type, or null (none chosen, or the round is gone). */
export function groupCardOf(store: Store, roundSessionId: string): Card | null {
  if (!store.getSession(roundSessionId)) return null;
  return chosenGroupCard(store.listCards(roundSessionId));
}

/** The text of the round's user type, or null. */
export function groupOf(store: Store, roundSessionId: string | null): string | null {
  if (!roundSessionId) return null;
  const card = groupCardOf(store, roundSessionId);
  return card ? groupText(card) : null;
}

/** A user interview: a session of the round with at least one Block B card of its own. */
function isInterview(store: Store, s: SessionSummary): boolean {
  return s.source === "interview" && store.listCards(s.id).some((c) => stepDef(c.step).block === "B" && !c.copiedFrom);
}

/**
 * Every user type chosen in a round of this product, once per group, with its user interviews.
 * `exceptRound` leaves one round out (to find what other rounds explored).
 */
export function exploredGroups(store: Store, productId: string, exceptRound: string | null = null): ExploredGroup[] {
  const sessions = store.listSessions(productId);
  const byText = new Map<string, ExploredGroup>();
  for (const round of sessions.filter((s) => roundOf(s) === s.id && s.id !== exceptRound)) {
    const text = groupOf(store, round.id);
    if (!text) continue;
    const interviews = sessions.filter((s) => roundOf(s) === round.id && isInterview(store, s)).length;
    const key = normaliseGroup(text);
    const known = byText.get(key);
    if (known) known.interviews += interviews;
    else byText.set(key, { text, interviews });
  }
  return [...byText.values()];
}

/**
 * The groups offered at step 6 of this product's rounds and never chosen in any round, once
 * each, in the order they were offered. `except` leaves out one session's own options.
 */
export function pendingGroups(store: Store, productId: string, except: string | null = null): { text: string; why: string | null }[] {
  const explored = new Set(exploredGroups(store, productId).map((g) => normaliseGroup(g.text)));
  const seen = new Set<string>();
  const pending: { text: string; why: string | null }[] = [];
  for (const s of store.listSessions(productId)) {
    if (s.id === except || roundOf(s) !== s.id) continue;
    // CHG-029: the cells of the grid at Segments and target; rounds from before offered groups at step 6.
    const legacy = store.getSuggestions(s.id, USER_TYPES_STEP);
    const grid = gridShape(store.getSuggestions(s.id, TARGET_STEP), "hypothesis");
    const offered = [...legacy.filter((o) => o.earlier), ...(userTypesShape(legacy, "hypothesis")?.groups ?? []), ...(grid?.cells.flat() ?? [])];
    for (const o of offered) {
      const key = normaliseGroup(o.text);
      if (explored.has(key) || seen.has(key)) continue;
      seen.add(key);
      pending.push({ text: o.text, why: o.why });
    }
  }
  return pending;
}

/** What the end of Block B and step 6 show for a session; null when it has no round. */
export function roundInfo(store: Store, session: SessionSummary): RoundInfo | null {
  const round = roundOf(session);
  if (!round) return null;
  return {
    roundSessionId: round,
    group: groupOf(store, round),
    explored: exploredGroups(store, session.productId),
    pending: pendingGroups(store, session.productId),
  };
}
