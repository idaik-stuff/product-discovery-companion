import { useCallback, useEffect, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import type { AssumptionMap, EvidenceLevel, Importance, MapItem } from "../../shared/types.ts";
import { api } from "../api.ts";
import { BlockCBar } from "../block-c.tsx";

const QUADRANTS: { importance: Importance; evidence: EvidenceLevel; label: string }[] = [
  { importance: "high", evidence: "little", label: "Test first candidates" },
  { importance: "high", evidence: "some", label: "Important, some evidence" },
  { importance: "low", evidence: "little", label: "Less important, little evidence" },
  { importance: "low", evidence: "some", label: "Less important, some evidence" },
];
const SHORT: Record<string, string> = { "high-little": "Important · little evidence", "high-some": "Important · some evidence", "low-little": "Less important · little evidence", "low-some": "Less important · some evidence" };

/**
 * CHG-012: the importance x evidence map. The PM places each assumption; the hint shows evidence
 * from the tree and suggests a side of the evidence axis only. Test first lives in the top-left.
 */
export function MapPage({ productId, initialSolutionId = null }: { productId: string; initialSolutionId?: string | null }) {
  const [solutionId, setSolutionId] = useState<string | null>(initialSolutionId);
  const [map, setMap] = useState<AssumptionMap | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api.assumptionMap(productId, solutionId).then(setMap, (e: Error) => setError(e.message));
  }, [productId, solutionId]);

  const act = useCallback(async (action: () => Promise<AssumptionMap>) => {
    setBusy(true);
    try {
      setMap(await action());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const select = (item: MapItem) => {
    setSelected(item.assumption.id);
    if (!item.hint && !item.hintError) void act(() => api.evidenceHint(item.assumption.id, solutionId));
  };

  if (!map) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  if (map.solutions.length === 0) {
    return (
      <section className="page">
        <h1>Assumption map</h1>
        <FrameworkLine screen="map" />
        <p className="notice" role="status">
          Choose a solution and list its assumptions first. <a href={`#/products/${productId}/ideate`}>Go to ideation →</a>
        </p>
      </section>
    );
  }

  const current = map.items.find((i) => i.assumption.id === selected) ?? null;
  const unplaced = map.items.filter((i) => !i.importance);
  const nameOf = (id: string) => map.solutions.find((s) => s.id === id)?.text ?? "";
  const warnings = map.testFirst.filter((t) => t.assumptions.length < 2 || t.assumptions.length > 3);
  const card = (item: MapItem) => (
    <li key={item.assumption.id} className={item.assumption.id === selected ? "map-card selected" : "map-card"} aria-label={item.assumption.text}>
      <button type="button" className="link" aria-pressed={item.assumption.id === selected} onClick={() => select(item)}>
        {item.assumption.text}
      </button>{" "}
      <span className="tag">{item.assumption.category}</span>
      {item.assumption.solutionIds.length >= 2 && <span className="tag tag-target">test once</span>}
      {item.verdict && <span className={`tag verdict-${item.verdict}`}>tested: {item.verdict}</span>}
      {item.verdict === "supported" && item.evidence === "little" && <span className="hint small"> Tested: consider moving it to Some evidence.</span>}
      {item.importance === "high" && item.evidence === "little" && (
        <label className="small">
          <input type="checkbox" checked={item.testFirst} disabled={busy} onChange={(e) => void act(() => api.setTestFirst(item.assumption.id, e.target.checked, solutionId))} /> Test first
        </label>
      )}
    </li>
  );

  return (
    <section className="page assumption-map">
      <BlockCBar productId={productId} current={"assumptions"} />
      <p>
        <a href={`#/products/${productId}/assumptions`}>← Assumptions</a>
      </p>
      <h1>Assumption map</h1>
      <FrameworkLine screen="map" />
      <div className="row" role="tablist" aria-label="Solutions">
        <button type="button" role="tab" aria-selected={solutionId === null} className={solutionId === null ? "primary" : ""} onClick={() => setSolutionId(null)}>
          All
        </button>
        {map.solutions.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === solutionId} className={s.id === solutionId ? "primary" : ""} onClick={() => setSolutionId(s.id)}>
            {s.text}
          </button>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <h2>Not placed yet</h2>
      {unplaced.length === 0 ? <p className="hint">Every assumption is on the map.</p> : <ul className="map-list" aria-label="Not placed yet">{unplaced.map(card)}</ul>}

      <div className="map-grid" aria-label="Map">
        <span className="axis axis-y">Importance ↑</span>
        {QUADRANTS.map((q) => (
          <section key={q.label} className={q.importance === "high" && q.evidence === "little" ? "quadrant first" : "quadrant"} aria-label={q.label}>
            <h3>{q.label}</h3>
            <ul className="map-list">{map.items.filter((i) => i.importance === q.importance && i.evidence === q.evidence).map(card)}</ul>
          </section>
        ))}
        <span className="axis axis-x">Evidence →</span>
      </div>

      {current && (
        <aside className="hint-panel" aria-label="Selected assumption">
          <h2>{current.assumption.text}</h2>
          <h3>Evidence in the tree</h3>
          {current.hintError && (
            <p className="error">
              {current.hintError}{" "}
              <button type="button" className="link" disabled={busy} onClick={() => void act(() => api.evidenceHint(current.assumption.id, solutionId))}>
                Retry
              </button>
            </p>
          )}
          {!current.hint && !current.hintError && <p className="hint">Looking for evidence…</p>}
          {current.hint && (
            <>
              {current.hint.note && <p className="hint">{current.hint.note}.</p>}
              <ul className="evidence-rows">
                {current.hint.rows.map((r) => (
                  <li key={r.evidenceId} className={r.relation}>
                    <span className="tag">{r.relation}</span> “{r.quote}” <span className="hint small">({r.person}, {r.role}; {r.nodeText})</span>
                  </li>
                ))}
              </ul>
              <p aria-label="Suggestion">
                Suggested: <strong>{current.hint.suggested === "some" ? "Some evidence" : "Little evidence"}</strong>. Importance is your call.
              </p>
            </>
          )}
          <div className="place-grid" aria-label="Place in">
            {QUADRANTS.map((q) => {
              const here = current.importance === q.importance && current.evidence === q.evidence;
              const onSide = current.hint?.suggested === q.evidence;
              return (
                <button key={q.label} type="button" disabled={busy || here} className={onSide ? "suggested-side" : ""} onClick={() => void act(() => api.placeAssumption(current.assumption.id, q.importance, q.evidence, solutionId))}>
                  {SHORT[`${q.importance}-${q.evidence}`]}
                  {onSide ? " (suggested side)" : ""}
                </button>
              );
            })}
          </div>
          <p>
            {current.importance && (
              <button type="button" className="link" disabled={busy} onClick={() => void act(() => api.placeAssumption(current.assumption.id, null, null, solutionId))}>
                Take off the map
              </button>
            )}
          </p>
        </aside>
      )}

      <hr />
      <button type="button" className="primary" onClick={() => setDone(true)}>
        Done mapping
      </button>
      {done && (
        <section aria-label="Test first">
          {warnings.length > 0 && (
            <p className="notice" role="status">
              {warnings.map((w) => `“${nameOf(w.solutionId)}” has ${w.assumptions.length} test-first assumption${w.assumptions.length === 1 ? "" : "s"}`).join("; ")}. Two or three per solution is
              usual; you can continue anyway.
            </p>
          )}
          {map.testFirst.map((t) => (
            <div key={t.solutionId}>
              <h3>{nameOf(t.solutionId)}</h3>
              {t.assumptions.length === 0 ? (
                <p className="hint">None yet.</p>
              ) : (
                <ol>
                  {t.assumptions.map((a) => (
                    <li key={a.id}>{a.text}</li>
                  ))}
                </ol>
              )}
            </div>
          ))}
          <p>
            <a className="button primary" href={`#/products/${productId}/tests`}>
              Test them →
            </a>
          </p>
        </section>
      )}
    </section>
  );
}
