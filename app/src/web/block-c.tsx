import { useEffect, useState } from "react";
import { CATEGORIES, LEVELS, type AssumptionCategory, type GoBackPhase, type GoBackPreview, type ProductProgress, type ComparisonRow, type IdeationBoard, type Level, type MvpItem, type MvpItemKind, type MvpView, type SolutionRating } from "../shared/types.ts";
import { api } from "./api.ts";

/**
 * CHG-030, CHG-049: the product bar, on every screen of a product. The product's name, then the
 * flow in order (Sessions, Tree, C1 to C5): the current one highlighted, a done one with ✓, one
 * that cannot open yet greyed with why. Computed from stored data; it adds no data of its own.
 */
export type BlockCStep = "sessions" | "tree" | "wall" | "target" | "options" | "mvp" | "assumptions";

export function ProductBar({ productId, current }: { productId: string; current: BlockCStep | null }) {
  const [p, setP] = useState<ProductProgress | null>(null);
  useEffect(() => {
    api.progress(productId).then(setP, () => setP(null));
  }, [productId]);
  const noPains = "No opportunities yet: merge a session first.";
  const steps: { id: BlockCStep; label: string; href: string; done: boolean; blocked: string | null }[] = [
    { id: "sessions", label: "Sessions", href: `#/products/${productId}`, done: (p?.sessions.merged ?? 0) > 0, blocked: null },
    { id: "tree", label: "Tree", href: `#/products/${productId}/tree`, done: false, blocked: null },
    { id: "wall", label: "C1 Wall", href: `#/products/${productId}/wall`, done: !!p?.hasPains, blocked: p && !p.hasPains ? noPains : null },
    { id: "target", label: "C2 Target", href: `#/products/${productId}/prioritize`, done: !!p?.target, blocked: p && !p.hasPains ? noPains : null },
    { id: "options", label: "C3 Solutions", href: `#/products/${productId}/ideate`, done: !!p?.options, blocked: p && !p.target ? "No target yet: choose it when you merge a session (C2)." : null },
    // CHG-043: the assumptions and experiments come before the MVP; going forward with one solution makes it the MVP.
    { id: "assumptions", label: "C4 Assumptions", href: `#/products/${productId}/c4`, done: !!p?.mvp, blocked: p && !p.options ? "No solutions yet: tick them in C3 first." : null },
    { id: "mvp", label: "C5 MVP", href: `#/products/${productId}/mvp`, done: !!p?.intentMd, blocked: p && !p.mvp ? "No solution going forward yet: choose it in C4 first." : null },
  ];
  return (
    <nav className="block-c-bar product-bar" aria-label="Product">
      <a className="product-bar-name" href={`#/products/${productId}`}>
        {p?.productName ?? "Product"}
      </a>
      {steps.map((s) =>
        s.blocked && s.id !== current ? (
          <span key={s.id} className="block-c-step blocked" aria-disabled="true" title={s.blocked}>
            {s.label}
          </span>
        ) : (
          <a key={s.id} href={s.href} className={`block-c-step${s.id === current ? " current" : ""}${s.done ? " done" : ""}`} aria-current={s.id === current ? "step" : undefined}>
            {s.done ? "✓ " : ""}
            {s.label}
          </a>
        ),
      )}
    </nav>
  );
}

/**
 * CHG-050: "Go back to this step" on C2 (the target) or C4 (what goes forward). A popup lists what
 * becomes history and what stays; nothing changes until Go back. Escape or Cancel closes it.
 */
export function GoBackButton({ productId, phase, onDone }: { productId: string; phase: GoBackPhase; onDone(): void }) {
  const [preview, setPreview] = useState<GoBackPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setError(null);
    try {
      setPreview(await api.goBackPreview(productId, phase));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const confirm = async () => {
    setBusy(true);
    try {
      await api.goBack(productId, phase);
      setPreview(null);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const title = phase === "target" ? "Go back to C2 Target?" : "Go back to C4: choose again what goes forward?";
  return (
    <>
      <button type="button" onClick={() => void open()}>
        Go back to this step
      </button>
      {error && !preview && <span className="error-text"> {error}</span>}
      {preview && (
        <div className="modal-backdrop" onKeyDown={(e) => e.key === "Escape" && setPreview(null)}>
          <div className="modal notice" role="dialog" aria-modal="true" aria-label={title}>
            <p>
              <strong>{title}</strong>
            </p>
            <p className="small">Becomes history (kept, read-only, with today's date):</p>
            <ul className="small">
              {preview.history.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
            <p className="hint small">Unchanged: {preview.unchanged.join(", ")}.</p>
            {phase === "target" && <p className="hint small">Until you choose a target again, C3 to C5 wait for one.</p>}
            {error && <p className="error-text">{error}</p>}
            <div className="row">
              <button type="button" className="primary" autoFocus disabled={busy} onClick={() => void confirm()}>
                Go back
              </button>
              <button type="button" className="link" onClick={() => setPreview(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** The bar's earlier name (CHG-030), kept for the pages that use it. */
export const BlockCBar = ProductBar;

/** CHG-030: a High / Medium / Low choice with its why; "suggested" until the PM sets it. */
export function RatingPicker({ label, rating, busy, onChange }: { label: string; rating: SolutionRating | null; busy: boolean; onChange(level: Level, why: string): void }) {
  return (
    <span className="rating-picker">
      <select aria-label={label} value={rating?.level ?? ""} disabled={busy} onChange={(e) => e.target.value && onChange(e.target.value as Level, rating?.why ?? "")}>
        <option value="">?</option>
        {LEVELS.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </select>
      {rating?.suggested && <span className="tag tag-suggested">suggested</span>}
      {rating?.why && <span className="hint small"> {rating.why}</span>}
    </span>
  );
}

/** CHG-030: C3, the chosen options side by side on user impact and effort. */
export function ComparisonTable({ rows, busy, onRate }: { rows: ComparisonRow[]; busy: boolean; onRate(solutionId: string, field: "impact" | "effort", level: Level, why: string): void }) {
  if (rows.length === 0) return <p className="hint">Choose up to three solutions above to compare them.</p>;
  return (
    <table className="comparison" aria-label="Comparison">
      <thead>
        <tr>
          <th scope="col">Solution</th>
          <th scope="col">User impact</th>
          <th scope="col">Effort</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.solutionId}>
            <th scope="row">
              <a href={`#/solutions/${r.solutionId}`}>{r.text}</a>
              {r.type && <span className="tag">{r.type}</span>}
              {!r.impact && !r.effort && <span className="hint small"> open it to draft the ratings</span>}
            </th>
            <td>
              <RatingPicker label={`User impact of ${r.text}`} rating={r.impact} busy={busy} onChange={(l, w) => onRate(r.solutionId, "impact", l, w)} />
            </td>
            <td>
              <RatingPicker label={`Effort of ${r.text}`} rating={r.effort} busy={busy} onChange={(l, w) => onRate(r.solutionId, "effort", l, w)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const KIND_HEADING: Record<MvpItemKind, string> = { feature: "Core features", exclusion: "v1 exclusions", risk: "Risks and mitigations" };

/**
 * CHG-030: C4, the MVP. One compared option is the first bet, with a reason; the Guide drafts its
 * core features, v1 exclusions and risks (suggested until edited); the closing line is built in code.
 */
export function MvpSection({ board, busy, act }: { board: IdeationBoard; busy: boolean; act(a: () => Promise<IdeationBoard>): Promise<boolean> }) {
  const [pick, setPick] = useState("");
  const [reason, setReason] = useState("");
  const [changing, setChanging] = useState(false);
  const mvp = board.mvp;
  const choosable = board.comparison;
  const choose = async () => {
    if (await act(() => api.chooseMvp(board.productId, pick, reason))) {
      setReason("");
      setChanging(false);
    }
  };
  return (
    <section id="mvp" className="mvp" aria-label="MVP">
      <h2>MVP: the first bet</h2>
      {(!mvp || changing) && (
        <div className="stack-form" role="group" aria-label="Choose the MVP">
          {choosable.length === 0 ? (
            <p className="hint">Choose and compare solutions first.</p>
          ) : (
            <>
              <label>
                Winner
                <select value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">choose one option</option>
                  {choosable.map((r) => (
                    <option key={r.solutionId} value={r.solutionId}>
                      {r.text}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Why this one first (one sentence)
                <input spellCheck value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <div className="row">
                <button type="button" className="primary" disabled={busy || !pick || !reason.trim()} onClick={() => void choose()}>
                  {busy ? "Drafting the MVP…" : "Choose as MVP"}
                </button>
                {mvp && (
                  <button type="button" className="link" onClick={() => setChanging(false)}>
                    Cancel
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {mvp && !changing && <MvpView mvp={mvp} busy={busy} act={act} onChange={() => setChanging(true)} />}
      {board.mvpHistory.length > 0 && (
        <details className="mvp-history">
          <summary>Earlier MVPs ({board.mvpHistory.length})</summary>
          <ul>
            {board.mvpHistory.map((h) => (
              <li key={h.chosenAt}>
                <s>{h.solutionText}</s> · {h.reason} <span className="hint small">superseded {h.supersededAt.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function MvpView({ mvp, busy, act, onChange }: { mvp: MvpView; busy: boolean; act(a: () => Promise<IdeationBoard>): Promise<boolean>; onChange(): void }) {
  const [line, setLine] = useState(mvp.closingLine);
  useEffect(() => setLine(mvp.closingLine), [mvp.closingLine]);
  return (
    <article className="mvp-card" aria-label="Current MVP">
      <p>
        <strong>Winner:</strong> <a href={`#/solutions/${mvp.solutionId}`}>{mvp.solutionText}</a> · {mvp.reason}{" "}
        <button type="button" className="link" disabled={busy} onClick={onChange}>
          Change the MVP
        </button>
      </p>
      {mvp.draftError && (
        <div className="error" role="alert">
          <p>The MVP could not be drafted: {mvp.draftError}</p>
          <p>You can still write the items yourself.</p>
        </div>
      )}
      {(["feature", "exclusion", "risk"] as const).map((kind) => (
        <MvpItems key={kind} kind={kind} mvpId={mvp.id} items={mvp.items.filter((i) => i.kind === kind)} busy={busy} act={act} />
      ))}
      <button type="button" disabled={busy} onClick={() => void act(() => api.draftMvpAgain(mvp.id))}>
        {mvp.draftError ? "Retry" : "Draft again"}
      </button>
      <section className="closing-line" aria-label="Closing line">
        <h3>Closing line</h3>
        {mvp.segments.length > 1 && (
          <label>
            Segment it names
            <select value={mvp.segment ?? ""} disabled={busy} onChange={(e) => void act(() => api.setMvpSegment(mvp.id, e.target.value))}>
              {mvp.segments.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        <textarea spellCheck aria-label="The closing line" rows={3} value={line} onChange={(e) => setLine(e.target.value)} onBlur={() => line !== mvp.closingLine && void act(() => api.editClosingLine(mvp.id, line))} />
        {mvp.closingEdited && <span className="tag">edited</span>}
      </section>
    </article>
  );
}

function MvpItems({ kind, mvpId, items, busy, act }: { kind: MvpItemKind; mvpId: string; items: MvpItem[]; busy: boolean; act(a: () => Promise<IdeationBoard>): Promise<boolean> }) {
  const [text, setText] = useState("");
  const [mitigation, setMitigation] = useState("");
  return (
    <div className={`mvp-items mvp-${kind}`}>
      <h3>{KIND_HEADING[kind]}</h3>
      <ul aria-label={KIND_HEADING[kind]}>
        {items.map((i) => (
          <MvpItemRow key={i.id} item={i} busy={busy} act={act} />
        ))}
      </ul>
      <div className="row">
        <input spellCheck aria-label={`New ${KIND_HEADING[kind]}`} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "risk" ? "Risk" : "Add one"} />
        {kind === "risk" && <input spellCheck aria-label="Its mitigation" value={mitigation} onChange={(e) => setMitigation(e.target.value)} placeholder="Mitigation" />}
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={async () => {
            if (await act(() => api.addMvpItem(mvpId, kind, text, kind === "risk" ? mitigation || null : undefined))) {
              setText("");
              setMitigation("");
            }
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

function MvpItemRow({ item, busy, act }: { item: MvpItem; busy: boolean; act(a: () => Promise<IdeationBoard>): Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const [mitigation, setMitigation] = useState(item.mitigation ?? "");
  const [category, setCategory] = useState<AssumptionCategory>("viability");
  if (editing) {
    return (
      <li className="mvp-item editing">
        <input spellCheck aria-label="Edit item" value={text} onChange={(e) => setText(e.target.value)} />
        {item.kind === "risk" && <input spellCheck aria-label="Edit mitigation" value={mitigation} onChange={(e) => setMitigation(e.target.value)} />}
        <button
          type="button"
          className="primary"
          disabled={busy || !text.trim()}
          onClick={async () => {
            if (await act(() => api.editMvpItem(item.id, text, item.kind === "risk" ? mitigation || null : undefined))) setEditing(false);
          }}
        >
          Save
        </button>
        <button type="button" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </li>
    );
  }
  return (
    <li className="mvp-item">
      <span className="option-text">{item.text}</span>
      {item.mitigation && <span className="hint"> · Mitigation: {item.mitigation}</span>}
      {item.suggested && <span className="tag tag-suggested">suggested</span>}
      <button type="button" className="link" disabled={busy} onClick={() => setEditing(true)} aria-label={`Edit ${item.text}`}>
        Edit
      </button>
      <button type="button" className="link danger" disabled={busy} onClick={() => void act(() => api.deleteMvpItem(item.id))} aria-label={`Delete ${item.text}`}>
        Delete
      </button>
      {item.kind === "risk" &&
        (item.assumptionId ? (
          <span className="tag">an assumption now</span>
        ) : (
          <span className="row-inline">
            <select aria-label={`Category of ${item.text}`} value={category} onChange={(e) => setCategory(e.target.value as AssumptionCategory)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button type="button" disabled={busy} onClick={() => void act(() => api.riskToAssumption(item.id, category))}>
              Add as assumption
            </button>
          </span>
        ))}
    </li>
  );
}
