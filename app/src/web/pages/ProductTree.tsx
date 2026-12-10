import { useEffect, useState } from "react";
import type { Conflict, DecisionLog, NodeKind, OstAssumption, OstBranch, OstView, ProductNote, ProductTree, TreeNode } from "../../shared/types.ts";
import { api } from "../api.ts";
import { KIND_LABEL } from "./MergeReview.tsx";
import { TEST_TYPE_LABEL, VERDICT_LABEL } from "../../shared/testing.ts";
import { NoteBox, useProductNotes } from "../stakeholder-notes.tsx";
import { BlockCBar } from "../block-c.tsx";

/** CHG-008a: Simple shows the main kinds; Full shows every kind with its evidence. */
const SIMPLE_KINDS: readonly NodeKind[] = ["mission", "goal", "user_type", "moment", "opportunity"];
const ORDER: readonly NodeKind[] = ["mission", "goal", "rationale", "outcome", "user_type", "suspected", "context", "moment", "opportunity", "alternative", "idea"];
const TAG_LABEL: Record<string, string> = { pain: "pain", need: "need", desire: "desire", idea: "user idea" };

/** CHG-008b: the state of a suspected pain. */
function SUSPECTED_LABEL(n: TreeNode): string {
  if (n.suspectedState === "contradicted") return "contradicted";
  if (n.suspectedState === "heard") return n.heardFrom === 1 ? "heard from 1 user" : `heard from ${n.heardFrom} users`;
  return "not heard yet";
}

export function ProductTreePage({ productId }: { productId: string }) {
  const [tree, setTree] = useState<ProductTree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"simple" | "full">("simple");
  const [log, setLog] = useState<DecisionLog | null>(null);
  const [ost, setOst] = useState<OstView | null>(null);
  // CHG-026: the stakeholder's notes, shown under their user type; never nodes.
  const notes = useProductNotes(productId);

  useEffect(() => {
    api.productTree(productId).then(setTree, (e: Error) => setError(e.message));
    api.decisions(productId).then(setLog, () => setLog(null));
    api.ost(productId).then(setOst, () => setOst(null));
  }, [productId]);

  if (!tree) return error ? <p className="error">{error}</p> : <p>Loading…</p>;

  // CHG-008b: in Simple, suspected pains (confirmed or not) have their own group.
  const visible = (n: TreeNode) => view === "full" || SIMPLE_KINDS.includes(n.kind) || n.wasSuspected;
  const suspected = tree.nodes.filter((n) => n.wasSuspected);
  const groupOf = (n: TreeNode): string => (view === "simple" && n.wasSuspected ? "suspected-group" : n.kind);
  const nodeText = new Map(tree.nodes.map((n) => [n.id, n]));
  const resolve = async (c: Conflict, resolved: boolean) => {
    try {
      setTree(await (resolved ? api.resolveConflict(c.id) : api.reopenConflict(c.id)));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const children = (id: string) => tree.nodes.filter((n) => n.parentId === id && visible(n));
  const ids = new Set(tree.nodes.filter(visible).map((n) => n.id));
  // A node whose parent is hidden in this view shows at the top of its kind.
  const roots = tree.nodes.filter((n) => visible(n) && (!n.parentId || !ids.has(n.parentId)));
  // CHG-013a: the OST below each opportunity that is or was the target.
  const branches = new Map((ost?.branches ?? []).map((b) => [b.opportunityId, b]));
  const ostCtx: OstCtx = { productId, full: view === "full", branchOf: (id) => branches.get(id), notesOf: (id) => notes.filter((n) => n.nodeId === id) };
  const unmergedNotes = notes.filter((n) => n.nodeId === null);
  const unanchored = (ost?.branches ?? []).filter((b) => !ids.has(b.opportunityId));

  return (
    <section className="page product-tree">
      <BlockCBar productId={productId} current="tree" />
      <p>
        <a href={`#/products/${productId}`}>← Sessions</a>
      </p>
      <div className="title-row">
        <h1>Product tree</h1>
        <div className="row" role="group" aria-label="View">
          <button type="button" className={view === "simple" ? "primary" : ""} aria-pressed={view === "simple"} onClick={() => setView("simple")}>
            Simple
          </button>
          <button type="button" className={view === "full" ? "primary" : ""} aria-pressed={view === "full"} onClick={() => setView("full")}>
            Full
          </button>
        </div>
      </div>
      <p>
        <a href={`#/products/${productId}/wall`}>The wall (Block C) →</a> · <a href={`#/products/${productId}/prioritize`}>Prioritize opportunities →</a>
        {log?.target && (
          <>
            {" · "}
            <a href={`#/products/${productId}/ideate`}>Ideate solutions →</a>
          </>
        )}
        {log?.target && <span className="hint"> · Target: “{log.target.nodeText}”</span>}
      </p>
      {log?.notice && (
        <div className="notice" role="status" aria-label="Review the decision">
          <strong>The evidence changed since this decision. Review it?</strong> “{log.notice.text}”: {log.notice.changes.join(" ")}{" "}
          <a href={`#/products/${productId}/prioritize`}>Review</a>
        </div>
      )}
      <p className="hint">
        {tree.userSessions === 1 ? "1 user session merged." : `${tree.userSessions} user sessions merged.`} Counters count distinct users, never stakeholders.
      </p>
      {tree.nodes.length === 0 && <p>Nothing merged yet. Close a session and merge it to start the tree.</p>}
      {view === "simple" && suspected.length > 0 && (
        <div className="tree-group" aria-label="What stakeholders suspected">
          <h2>What stakeholders suspected</h2>
          <ul className="node-list">
            {suspected.map((n) => (
              <NodeItem key={n.id} node={n} childrenOf={() => []} full={false} ost={ostCtx} />
            ))}
          </ul>
        </div>
      )}
      {ORDER.filter((k) => roots.some((n) => groupOf(n) === k)).map((kind) => (
        <div key={kind} className="tree-group">
          <h2>{KIND_LABEL[kind]}</h2>
          <ul className="node-list">
            {roots
              .filter((n) => groupOf(n) === kind)
              .map((n) => (
                <NodeItem key={n.id} node={n} childrenOf={children} full={view === "full"} ost={ostCtx} />
              ))}
          </ul>
        </div>
      ))}
      {unanchored.length > 0 && (
        <div className="tree-group" aria-label="Targets not in the tree">
          <h2>Targets not in the tree</h2>
          {unanchored.map((b) => (
            <div key={b.opportunityId}>
              <p className="node-text">
                {b.opportunityText || "An opportunity no longer in the tree"} <TargetTag branch={b} />
              </p>
              <OstBranchView branch={b} ctx={ostCtx} />
            </div>
          ))}
        </div>
      )}
      <section className="tree-group" aria-label="Contradictions">
        <h2>Contradictions</h2>
        {tree.conflicts.filter((c) => !c.resolved).length === 0 && <p className="hint">No open contradictions.</p>}
        {tree.conflicts
          .filter((c) => !c.resolved)
          .map((c) => (
            <div key={c.id} className="conflict-pair" aria-label="Contradiction">
              {[c.otherNodeId, c.nodeId].map((id) => {
                const n = nodeText.get(id);
                return (
                  <div key={id} className="conflict-side">
                    <p className="node-text">{n?.text}</p>
                    <ul className="evidence">
                      {n?.evidence.map((e) => (
                        <li key={e.id}>
                          {e.person} ({e.role})
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
              <button type="button" onClick={() => void resolve(c, true)}>
                Mark resolved
              </button>
            </div>
          ))}
        {tree.conflicts.some((c) => c.resolved) && (
          <ul className="resolved-list" aria-label="Resolved contradictions">
            {tree.conflicts
              .filter((c) => c.resolved)
              .map((c) => (
                <li key={c.id}>
                  “{nodeText.get(c.otherNodeId)?.text}” / “{nodeText.get(c.nodeId)?.text}” — resolved{" "}
                  <button type="button" className="link" onClick={() => void resolve(c, false)}>
                    Reopen
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>
      <section className="tree-group" aria-label="Coverage">
        <h2>Coverage</h2>
        {tree.coverage.types.length === 0 && <p className="hint">No user types in the tree yet.</p>}
        <ul className="node-list">
          {tree.coverage.types.map((t) => (
            <li key={t.nodeId}>
              {t.text}: {t.sessions === 0 ? "not interviewed yet" : t.sessions === 1 ? "1 session" : `${t.sessions} sessions`}
            </li>
          ))}
          {/* CHG-025: a round's user type that is not in the tree yet (its round is not merged). */}
          {(tree.coverage.groups ?? []).map((g) => (
            <li key={`group-${g.text}`}>
              {g.text} <span className="tag">not merged yet</span>: {g.sessions === 1 ? "1 session" : `${g.sessions} sessions`}
            </li>
          ))}
          {tree.coverage.untyped > 0 && <li className="hint">No type set: {tree.coverage.untyped === 1 ? "1 session" : `${tree.coverage.untyped} sessions`}</li>}
        </ul>
        {/* CHG-026: a note whose round's user type is not in the tree yet. */}
        {unmergedNotes.map((n) => (
          <NoteBox key={n.roundSessionId} note={n} heading={`Stakeholder's note on “${n.userType}” (not merged yet): a belief, not evidence`} />
        ))}
      </section>
    </section>
  );
}

interface OstCtx {
  productId: string;
  full: boolean;
  branchOf(opportunityId: string): OstBranch | undefined;
  /** CHG-026: the stakeholder's notes on a user type node. */
  notesOf(nodeId: string): ProductNote[];
}

function NodeItem({ node, childrenOf, full, ost }: { node: TreeNode; childrenOf(id: string): TreeNode[]; full: boolean; ost: OstCtx }) {
  const kids = childrenOf(node.id);
  const branch = ost.branchOf(node.id);
  return (
    <li className={`node node-${node.kind}${node.status === "orphaned" ? " orphaned" : ""}`} aria-label={node.text}>
      <div className="node-head">
        {kids.length > 0 && <span className="hint small">{KIND_LABEL[node.kind]} · </span>}
        <span className="node-text">{node.text}</span>
        {node.tag && <span className={`tag tag-type tag-${node.tag}`}>{TAG_LABEL[node.tag]}</span>}
        {node.counter && (
          <span className="tag counter">
            {node.counter.users} of {node.counter.of} users
          </span>
        )}
        {node.suspectedState && (
          <span
            className={`tag suspected-${node.suspectedState}`}
            title={node.evidence.filter((e) => e.role === "user").map((e) => `“${e.quote}” — ${e.person}`).join("\n")}
          >
            {SUSPECTED_LABEL(node)}
          </span>
        )}
        {node.inConflict && <span className="tag tag-conflict">in conflict</span>}
        {node.status === "orphaned" && <span className="tag">no evidence left</span>}
        {branch && <TargetTag branch={branch} />}
      </div>
      {node.kind === "user_type" && ost.notesOf(node.id).map((n) => <NoteBox key={n.roundSessionId} note={n} />)}
      {full && node.evidence.length > 0 && (
        <ul className="evidence" aria-label="Evidence">
          {node.evidence.map((e) => (
            <li key={e.id}>
              “{e.quote}” — {e.person} ({e.role})
              {e.fromTest ? <span className="tag">from a test</span> : null} · <a href={`#/sessions/${e.sessionId}`}>session</a>
            </li>
          ))}
        </ul>
      )}
      {branch && <OstBranchView branch={branch} ctx={ost} />}
      {kids.length > 0 && (
        <ul className="node-list">
          {kids.map((k) => (
            <NodeItem key={k.id} node={k} childrenOf={childrenOf} full={full} ost={ost} />
          ))}
        </ul>
      )}
    </li>
  );
}

function TargetTag({ branch }: { branch: OstBranch }) {
  return branch.current ? (
    <span className="tag tag-target" title={`Why: ${branch.reason}`}>
      Target
    </span>
  ) : (
    <span className="tag tag-earlier-target" title={`Why it was chosen: ${branch.reason}`}>
      Earlier target
    </span>
  );
}

const CATEGORY_LABEL: Record<OstAssumption["category"], string> = {
  desirability: "desirability",
  usability: "usability",
  feasibility: "feasibility",
  viability: "viability",
  ethics: "ethics",
};

function quadrant(a: OstAssumption): string {
  if (!a.importance || !a.evidence) return "not mapped";
  return `${a.importance === "high" ? "important" : "less important"}, ${a.evidence === "little" ? "little evidence" : "some evidence"}`;
}

/** CHG-013a: solutions and their assumptions below a target; read-only, each item links to its page. */
function OstBranchView({ branch, ctx }: { branch: OstBranch; ctx: OstCtx }) {
  const { productId, full } = ctx;
  const solutions = branch.solutions.filter((s) => full || s.chosen);
  const body =
    solutions.length === 0 ? (
      <p className="hint small">
        {branch.solutions.length === 0 ? "No solutions yet." : "No solution chosen yet."}{" "}
        {branch.current && <a href={`#/products/${productId}/ideate`}>Ideate solutions →</a>}
      </p>
    ) : (
      <ul className="node-list" aria-label="Solutions">
        {solutions.map((s) => {
          const assumptions = s.assumptions.filter((a) => full || a.testFirst);
          return (
            <li key={s.ideaId} className="node ost-solution" aria-label={`Solution: ${s.text}`}>
              <div className="node-head">
                <span className="tag tag-ost-solution">solution</span>
                {s.solutionId && s.chosen ? (
                  <a className="node-text" href={`#/solutions/${s.solutionId}`}>
                    {s.text}
                  </a>
                ) : branch.current ? (
                  <a className="node-text" href={`#/products/${productId}/ideate`}>
                    {s.text}
                  </a>
                ) : (
                  <span className="node-text">{s.text}</span>
                )}
                {s.chosen && <span className="tag tag-chosen">Chosen</span>}
                {s.goingForward && (
                  <a className="tag tag-target" href={`#/products/${productId}/intent`}>
                    Going forward
                  </a>
                )}
              </div>
              {full && s.howItSolves && <p className="ost-how">{s.howItSolves}</p>}
              {assumptions.length > 0 && (
                <ul className="node-list" aria-label="Assumptions">
                  {assumptions.map((a) => (
                    <li key={a.id} className="node ost-assumption" aria-label={`Assumption: ${a.text}`}>
                      <div className="node-head">
                        <span className="tag tag-ost-assumption">assumption</span>
                        {/* The assumptions and map pages show the current target's solutions only. */}
                        {branch.current ? (
                          <a className="node-text" href={`#/products/${productId}/assumptions/${s.solutionId}`}>
                            {a.text}
                          </a>
                        ) : (
                          <span className="node-text">{a.text}</span>
                        )}
                        <span className="tag">{CATEGORY_LABEL[a.category]}</span>
                        {branch.current ? (
                          <a className="tag" href={`#/products/${productId}/map/${s.solutionId}`}>
                            {quadrant(a)}
                          </a>
                        ) : (
                          <span className="tag">{quadrant(a)}</span>
                        )}
                        {a.testFirst && <span className="tag tag-test-first">Test first</span>}
                        {a.testOnce && <span className="tag">test once</span>}
                      </div>
                      {a.strategyText && <p className="ost-how">{a.strategyText === a.text ? "From the strategy (Block A)" : `From the strategy: “${a.strategyText}”`}</p>}
                      {/* CHG-013b: Simple shows the latest test; Full every test with its learning. */}
                      {a.tests.length > 0 && (
                        <ul className="node-list" aria-label="Tests">
                          {(full ? a.tests : a.tests.slice(-1)).map((t) => (
                            <li key={t.id} className="node ost-test" aria-label={`Test: ${TEST_TYPE_LABEL[t.type]}`}>
                              <div className="node-head">
                                <span className="tag tag-ost-test">test</span>
                                {branch.current ? (
                                  <a className="node-text" href={`#/products/${productId}/tests/${s.solutionId}`}>
                                    {TEST_TYPE_LABEL[t.type]}
                                  </a>
                                ) : (
                                  <span className="node-text">{TEST_TYPE_LABEL[t.type]}</span>
                                )}
                                <span className="hint small">
                                  {t.criterion.text} (at least {t.criterion.n} of {t.criterion.m})
                                </span>
                                <span className="tag">{t.state}</span>
                                {t.state === "learned" && (
                                  <span className="tag">
                                    {t.resultN} of {t.resultM}
                                  </span>
                                )}
                                {t.verdict && <span className={`tag verdict-${t.verdict}`}>{VERDICT_LABEL[t.verdict]}</span>}
                              </div>
                              {full && t.learning && <p className="ost-how">{t.learning}</p>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    );
  if (!branch.current) {
    return (
      <details className="ost-branch earlier">
        <summary>Solutions and assumptions of this earlier target</summary>
        {body}
      </details>
    );
  }
  return <div className="ost-branch">{body}</div>;
}
