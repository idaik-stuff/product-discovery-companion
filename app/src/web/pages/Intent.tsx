import { useCallback, useEffect, useRef, useState } from "react";
import { FrameworkLine } from "../framework.tsx";
import { SpellingFixed } from "../spelling.tsx";
import { INTENT_SECTION_LABEL, factLine, type IntentPage, type IntentSection } from "../../shared/intent.ts";
import { api } from "../api.ts";
import { BlockCBar } from "../block-c.tsx";

type Act = (action: () => Promise<IntentPage>) => Promise<boolean>;

/** CHG-014: the intent document for the solution going forward: drafted once from facts, edited by the PM, exported as Markdown. */
export function IntentPageView({ productId, documentId = null }: { productId: string; documentId?: string | null }) {
  const [page, setPage] = useState<IntentPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  const act: Act = useCallback(async (action) => {
    setBusy(true);
    try {
      setPage(await action());
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    started.current = false;
    api.intent(productId, documentId).then(setPage, (e: Error) => setError(e.message));
  }, [productId, documentId]);


  if (!page) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  if (page.blocked) {
    return (
      <section className="page">
        <h1>Intent document</h1>
        <FrameworkLine screen="intent" />
        <p className="notice" role="status">
          {page.blocked} <a href={`#/products/${productId}/tests`}>Go to testing →</a>
        </p>
      </section>
    );
  }
  const doc = page.document;
  // CHG-046: the current decision's intent is the intent.md in C5; this page keeps the documents made before.
  if (!doc) {
    return (
      <section className="page">
        <h1>Intent document</h1>
        <p className="notice" role="status">
          The intent of the solution going forward is now the intent.md in C5. <a href={`#/products/${productId}/mvp`}>Go to C5 intent.md →</a>
        </p>
        {page.earlier.length > 0 && (
          <ul aria-label="Earlier documents">
            {page.earlier.map((d) => (
              <li key={d.id}>
                <a href={`#/products/${productId}/intent/${d.id}`}>{d.title}</a> · {d.createdAt.slice(0, 10)}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const download = async () => {
    const { filename, markdown } = await api.intentMarkdown(doc.id);
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    const { markdown } = await api.intentMarkdown(doc.id);
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
  };

  return (
    <section className="page intent-page">
      <BlockCBar productId={productId} current={null} />
      <p>
        <a href={`#/products/${productId}/tests`}>← Tests</a> · <a href={`#/products/${productId}/tree`}>Product tree</a>
      </p>
      <h1>{doc.title}</h1>
      <FrameworkLine screen="intent" />
      <p className="hint">Intent document: what and why, not how. Every section is yours to edit; the facts under it come from your discovery.</p>
      {!doc.current && (
        <p className="notice" role="status">
          This document belongs to an earlier decision and is read-only. <a href={`#/products/${productId}/intent`}>Current document →</a>
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {page.draftError && (
        <div className="notice" role="status" aria-label="Draft failed">
          <p>{page.draftError}</p>
          <button type="button" disabled={busy} onClick={() => void act(() => api.retryIntent(doc.id))}>
            Retry
          </button>{" "}
          <button type="button" disabled={busy} onClick={() => void act(() => api.intentFromFacts(doc.id))}>
            Start from the facts
          </button>
        </div>
      )}
      {page.changes.length > 0 && (
        <div className="notice" role="status" aria-label="Evidence changed">
          <strong>The evidence changed since this draft.</strong>
          <ul>
            {page.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <button type="button" disabled={busy} onClick={() => void act(() => api.draftIntentAgain(doc.id))}>
            Draft again
          </button>{" "}
          <span className="hint small">Only sections you have not edited are drafted again.</span>
        </div>
      )}
      {busy && doc.sections.length === 0 && <p role="status">Drafting the intent document from the facts…</p>}

      {doc.sections.map((s) => (
        <SectionView key={s.key} documentId={doc.id} section={s} readOnly={!doc.current} busy={busy} onSave={(text) => act(() => api.editIntent(doc.id, s.key, text))} />
      ))}

      {doc.sections.length > 0 && (
        <div className="row export">
          <button type="button" className="primary" onClick={() => void download()}>
            Download .md
          </button>
          <button type="button" onClick={() => void copy()}>
            Copy as Markdown
          </button>
          {copied && <span className="hint small" role="status">Copied.</span>}
        </div>
      )}

      {page.earlier.length > 0 && (
        <section aria-label="Earlier documents">
          <h2>{doc.current ? "Earlier documents" : "Other documents"}</h2>
          <ul>
            {page.earlier.map((d) => (
              <li key={d.id}>
                <a href={`#/products/${productId}/intent/${d.id}`}>{d.title}</a> <span className="hint small">({new Date(d.createdAt).toLocaleDateString()})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function SectionView({ documentId, section: s, readOnly, busy, onSave }: { documentId: string; section: IntentSection; readOnly: boolean; busy: boolean; onSave(text: string): Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(s.text);
  const label = INTENT_SECTION_LABEL[s.key];
  return (
    <section className="intent-section" aria-label={label}>
      <h2>
        {label} {s.suggested ? <span className="tag tag-proposal">suggested</span> : <span className="hint small">edited {s.editedAt ? new Date(s.editedAt).toLocaleString() : ""}</span>}
      </h2>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave(text).then((ok) => ok && setEditing(false));
          }}
        >
          <textarea spellCheck aria-label={`${label} text`} value={text} onChange={(e) => setText(e.target.value)} rows={Math.max(4, text.split("\n").length + 1)} />
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              Save
            </button>
            <button type="button" className="link" onClick={() => (setText(s.text), setEditing(false))}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="intent-text">{s.text}</div>
          <SpellingFixed k="intent.section" id={`${documentId}|${s.key}`} />
          {!readOnly && (
            <button type="button" className="link" onClick={() => (setText(s.text), setEditing(true))}>
              Edit
            </button>
          )}
        </>
      )}
      {s.facts.length > 0 && (
        <details className="facts-used">
          <summary>Facts used ({s.facts.length})</summary>
          <ul>
            {s.facts.map((f) => (
              <li key={f.n}>{factLine(f)}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
