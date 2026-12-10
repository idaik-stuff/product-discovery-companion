import type { Card, ProductTree, TreeNode, WallPain, WallView } from "../../shared/types.ts";
import { PRIORITIZE_STEP } from "../../shared/steps.ts";
import type { Store } from "../storage/store.ts";
import { topPainOf } from "./merge-engine.ts";
import { groupOf, roundOf } from "./rounds.ts";

/**
 * CHG-030: C1, the wall. The product tree down to the pain points, read from stored data only:
 * a pain's evidence links to its cards, and a card to its session's Prioritize cards (letter,
 * frequency, severity, top pain). Nothing here calls a model or changes the tree.
 */

const MAX_QUOTES = 5;

/** What the users behind a pain said about it: how many, how many chose it first, their ratings and quotes. */
export function painFacts(store: Store, node: TreeNode, cache = new Map<string, Card[]>()): Omit<WallPain, "nodeId" | "text" | "children"> {
  const cardsOf = (sessionId: string) => {
    let cards = cache.get(sessionId);
    if (!cards) {
      cards = store.listCards(sessionId);
      cache.set(sessionId, cards);
    }
    return cards;
  };
  const users = node.evidence.filter((e) => e.role === "user" && !e.fromTest);
  let topFor = 0;
  const ratings: WallPain["ratings"] = [];
  for (const e of users) {
    const cards = cardsOf(e.sessionId);
    if (topPainOf(cards)?.top.id === e.cardId) topFor++;
    const letter = cards.find((c) => c.id === e.cardId)?.meta?.letter;
    if (!letter) continue;
    const row = [...cards].reverse().find((c) => c.step === PRIORITIZE_STEP && !c.meta?.top && c.meta?.letter === letter && c.meta.frequency);
    if (row) ratings.push({ person: e.person, frequency: row.meta!.frequency!, severity: row.meta!.severity ?? "" });
  }
  return { users: node.heardFrom, topFor, ratings, quotes: users.slice(0, MAX_QUOTES).map((e) => `${e.quote} — ${e.person}`) };
}

/** The user types of the user sessions behind a node (a session's set type, or its round's segment). */
export function segmentsBehind(store: Store, tree: ProductTree, node: TreeNode): string[] {
  const out: string[] = [];
  for (const sessionId of new Set(node.evidence.filter((e) => e.role === "user" && !e.fromTest).map((e) => e.sessionId))) {
    const s = store.getSession(sessionId);
    if (!s) continue;
    const typed = s.userTypeNodeId ? tree.nodes.find((n) => n.id === s.userTypeNodeId)?.text : null;
    const text = typed ?? groupOf(store, roundOf(s));
    if (text && !out.some((o) => o.trim().toLowerCase() === text.trim().toLowerCase())) out.push(text);
  }
  return out;
}

export function buildWall(store: Store, tree: ProductTree, targetText: string | null): WallView {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const cache = new Map<string, Card[]>();
  const pains = tree.nodes.filter((n) => n.kind === "opportunity" && n.status === "active");
  const stageOf = (n: TreeNode): TreeNode | null => {
    const seen = new Set<string>();
    let p = n.parentId ? byId.get(n.parentId) : undefined;
    while (p && !seen.has(p.id)) {
      if (p.kind === "moment") return p;
      seen.add(p.id);
      p = p.parentId ? byId.get(p.parentId) : undefined;
    }
    return null;
  };
  const post = (n: TreeNode): WallPain => ({
    nodeId: n.id,
    text: n.text,
    ...painFacts(store, n, cache),
    children: pains.filter((c) => c.parentId === n.id).map(post),
  });
  // A pain under another pain is shown on that pain's post-it, not again in its stage.
  const top = pains.filter((n) => !(n.parentId && byId.get(n.parentId)?.kind === "opportunity"));
  const moments = tree.nodes.filter((n) => n.kind === "moment" && n.status === "active");
  const stages: WallView["stages"] = moments.map((m) => ({ nodeId: m.id, text: m.text, pains: top.filter((p) => stageOf(p)?.id === m.id).map(post) }));
  const loose = top.filter((p) => !stageOf(p));
  if (loose.length > 0) stages.push({ nodeId: null, text: "Not tied to a stage", pains: loose.map(post) });
  return {
    productId: tree.productId,
    outcomes: tree.nodes.filter((n) => n.kind === "outcome").map((n) => n.text),
    segments: tree.coverage.types.map((t) => ({ nodeId: t.nodeId, text: t.text, sessions: t.sessions })),
    stages: stages.filter((s) => s.pains.length > 0 || s.nodeId !== null),
    target: targetText,
  };
}
