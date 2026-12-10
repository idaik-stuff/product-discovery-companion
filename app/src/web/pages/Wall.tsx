import { useEffect, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import type { WallPain, WallView } from "../../shared/types.ts";
import { api } from "../api.ts";
import { BlockCBar } from "../block-c.tsx";

/**
 * CHG-030: C1, the wall. The product tree down to the pain points, as post-its, for the trio to
 * start from on the PM's screen share. Read-only: nothing is chosen or moved here.
 */
export function WallPage({ productId }: { productId: string }) {
  const [wall, setWall] = useState<WallView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.wall(productId).then(setWall, (e: Error) => setError(e.message));
  }, [productId]);
  if (!wall) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  const hasPains = wall.stages.some((s) => s.pains.length > 0);
  return (
    <section className="page wall">
      <BlockCBar productId={productId} current="wall" />
      <p>
        <a href={`#/products/${productId}/tree`}>← Product tree</a>
      </p>
      <h1>The wall</h1>
      <FrameworkLine screen="wall" />
      {!hasPains ? (
        <p className="notice" role="status">
          No pain points yet: they come from the user interviews once they are merged. <a href={`#/products/${productId}`}>Go to the sessions →</a>
        </p>
      ) : (
        <div className="wall-board">
          <div className="wall-column" aria-label="Desired outcome">
            <h2>Desired outcome</h2>
            {wall.outcomes.length > 0 ? wall.outcomes.map((o) => <p key={o} className="postit postit-outcome">{o}</p>) : <p className="hint">No product goal in the tree yet.</p>}
            <h2>Segments</h2>
            {wall.segments.map((s) => (
              <p key={s.nodeId} className="postit postit-segment">
                {s.text}
                <span className="hint small"> · {s.sessions === 1 ? "1 interview" : `${s.sessions} interviews`}</span>
              </p>
            ))}
          </div>
          {wall.stages.map((stage) => (
            <div key={stage.nodeId ?? "none"} className="wall-column" aria-label={`Stage ${stage.text}`}>
              <h2>{stage.text}</h2>
              {stage.pains.map((p) => (
                <PainPostit key={p.nodeId} pain={p} productId={productId} target={wall.target} />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PainPostit({ pain, productId, target }: { pain: WallPain; productId: string; target: string | null }) {
  const isTarget = target === pain.text;
  return (
    <article className={`postit postit-pain${isTarget ? " is-target" : ""}`} aria-label={pain.text} title={pain.quotes.join("\n")}>
      <p className="option-text">{pain.text}</p>
      <p className="hint small">
        {pain.users === 1 ? "1 user" : `${pain.users} users`}
        {pain.topFor > 0 && <span className="tag tag-top">top pain for {pain.topFor}</span>}
        {isTarget && <span className="tag tag-target">target</span>}
      </p>
      {pain.ratings.length > 0 && (
        <ul className="ratings" aria-label="Frequency and severity">
          {pain.ratings.map((r) => (
            <li key={r.person + r.frequency}>
              {r.person}: {r.frequency}; {r.severity}
            </li>
          ))}
        </ul>
      )}
      {!isTarget && (
        <a className="small" href={`#/products/${productId}/prioritize/${pain.nodeId}`}>
          Choose as target →
        </a>
      )}
      {pain.children.length > 0 && (
        <div className="postit-children" aria-label={`Improves too with ${pain.text}`}>
          {pain.children.map((c) => (
            <PainPostit key={c.nodeId} pain={c} productId={productId} target={target} />
          ))}
        </div>
      )}
    </article>
  );
}
