import { Marked } from "marked";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IntentMdPage } from "../../shared/intent.ts";
import { api } from "../api.ts";
import { BlockCBar } from "../block-c.tsx";

const SAVE_AFTER_MS = 600;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The preview's renderer: Markdown only; raw HTML in the text is shown as text, never run. */
const markdown = new Marked({ gfm: true, async: false, renderer: { html: ({ text }) => escapeHtml(text) } });

/** The YAML header at the top of the text (between two "---" lines), as key and value, and the rest. */
export function splitFrontMatter(text: string): { meta: [string, string][]; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: [], body: text };
  const meta = m[1]!
    .split(/\r?\n/)
    .map((line) => /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line))
    .filter((x): x is RegExpExecArray => !!x)
    .map((x): [string, string] => {
      let value = x[2]!.replace(/\s+#.*$/, "").trim();
      if (/^".*"$/.test(value)) {
        try {
          value = JSON.parse(value) as string;
        } catch {
          /* shown as written */
        }
      }
      return [x[1]!, value];
    });
  return { meta, body: text.slice(m[0].length) };
}

/**
 * CHG-046: C5, the intent.md of the solution that went forward in C4. Drafted once from stored
 * data, then the PM's: a Markdown editor (Edit / Preview), saved as typed, downloaded or copied.
 * "Draft again" replaces it only on the PM's confirmation; the earlier text is kept. Nothing on
 * the page says who wrote what.
 */
export function MvpPage({ productId }: { productId: string }) {
  const [page, setPage] = useState<IntentMdPage | null>(null);
  const [text, setText] = useState("");
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<"saved" | "saving" | "copied" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);

  const show = useCallback((p: IntentMdPage) => {
    setPage(p);
    setText(p.document?.text ?? "");
  }, []);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    api
      .intentMd(productId)
      .then((p) => (p.document || p.blocked ? p : api.prepareIntentMd(productId)))
      .then((p) => alive && show(p), (e: Error) => alive && setError(e.message))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [productId, show]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const docId = page?.document?.id;
    const value = pending.current;
    pending.current = null;
    if (!docId || value === null) return;
    try {
      setSaved("saving");
      const p = await api.saveIntentMd(productId, docId, value);
      setPage(p);
      setSaved("saved");
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setSaved(null);
    }
  }, [page?.document?.id, productId]);

  // Save what is typed on leaving the page.
  useEffect(() => () => void flush(), [flush]);

  const preview = useMemo(() => {
    if (view !== "preview") return null;
    const { meta, body } = splitFrontMatter(text);
    return { meta, html: markdown.parse(body) as string };
  }, [text, view]);

  if (!page) return error ? <p className="error">{error}</p> : <p>{busy ? "Drafting the intent…" : "Loading…"}</p>;

  const type = (value: string) => {
    setText(value);
    pending.current = value;
    setSaved(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
  };
  const download = async () => {
    await flush();
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = page.document!.filename;
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    await flush();
    await navigator.clipboard.writeText(text);
    setSaved("copied");
  };
  const draftAgain = async () => {
    if (!window.confirm("This replaces the text with a new draft. The current text is kept in Earlier versions.")) return;
    await flush();
    setBusy(true);
    try {
      show(await api.draftIntentMdAgain(productId));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const w = page.warning;

  return (
    <section className="page intent-md">
      <BlockCBar productId={productId} current="mvp" />
      <h1>C5 intent.md</h1>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {page.blocked ? (
        <p className="notice">
          {page.blocked} <a href={`#/products/${productId}/c4`}>Go to C4 Assumptions and experiments →</a>
        </p>
      ) : (
        <>
          {w && (
            <p className="warn-line" role="status" aria-label="Experiments">
              ⚠{" "}
              {w.total === 0
                ? "No experiments for this solution yet."
                : [w.notRun > 0 && `${w.notRun} of ${w.total} experiments not run yet`, w.notMet > 0 && `${w.notMet} not met`].filter(Boolean).join(" · ") + "."}{" "}
              You are responsible for what this document says.
            </p>
          )}
          {page.draftError && (
            <p className="error">
              The model could not write its paragraphs ({page.draftError}); the document holds the facts.{" "}
              <button type="button" disabled={busy} onClick={() => void draftAgain()}>
                Retry
              </button>
            </p>
          )}
          <div className="intent-tools">
            <div className="tabs" role="tablist" aria-label="intent.md views">
              <button type="button" role="tab" aria-selected={view === "edit"} className={view === "edit" ? "on" : ""} onClick={() => setView("edit")}>
                Edit
              </button>
              <button type="button" role="tab" aria-selected={view === "preview"} className={view === "preview" ? "on" : ""} onClick={() => setView("preview")}>
                Preview
              </button>
            </div>
            <span className="hint small" aria-live="polite">
              {saved === "saving" ? "Saving…" : saved === "saved" ? "Saved" : saved === "copied" ? "Copied" : ""}
            </span>
            <span className="spacer" />
            <button type="button" disabled={busy || !page.document} onClick={() => void draftAgain()}>
              {busy ? "Drafting…" : "Draft again…"}
            </button>
            <button type="button" disabled={!page.document} onClick={() => void copy()}>
              Copy
            </button>
            <button type="button" className="primary" disabled={!page.document} onClick={() => void download()}>
              Download intent.md
            </button>
          </div>
          {view === "edit" ? (
            <textarea className="md-editor" aria-label="intent.md" spellCheck value={text} disabled={!page.document} onChange={(e) => type(e.target.value)} onBlur={() => void flush()} />
          ) : (
            <div className="md-preview" aria-label="Preview">
              {preview && preview.meta.length > 0 && (
                <table className="md-front-matter" aria-label="Header">
                  <tbody>
                    {preview.meta.map(([k, v]) => (
                      <tr key={k}>
                        <th scope="row">{k}</th>
                        <td>{v || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div dangerouslySetInnerHTML={{ __html: preview?.html ?? "" }} />
            </div>
          )}
          {page.versions.length > 0 && (
            <details className="merge-changes">
              <summary>
                <strong>Earlier versions</strong> · {page.versions.length}
              </summary>
              <ul>
                {page.versions.map((v) => (
                  <li key={v.id}>
                    <details>
                      <summary>Replaced on {v.supersededAt.slice(0, 16).replace("T", " ")}</summary>
                      <pre className="md-version">{v.text}</pre>
                      <button type="button" onClick={() => void navigator.clipboard.writeText(v.text)}>
                        Copy
                      </button>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
