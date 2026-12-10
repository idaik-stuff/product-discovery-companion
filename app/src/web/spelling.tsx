import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { GrammarKey, GrammarSuggestion, SpellingFix, SpellingKey } from "../shared/types.ts";
import { api } from "./api.ts";

/**
 * CHG-022: the spelling fixes of team-written texts, loaded once per page. A text is corrected in
 * the background after it is saved, so its tag shows the next time the page loads.
 * CHG-027: the grammar suggestions for those texts come with them.
 */
const SpellingContext = createContext<{ fixes: SpellingFix[]; grammar: GrammarSuggestion[] }>({ fixes: [], grammar: [] });

export function SpellingProvider({ children }: { children: ReactNode }) {
  const [fixes, setFixes] = useState<SpellingFix[]>([]);
  const [grammar, setGrammar] = useState<GrammarSuggestion[]>([]);
  const load = useCallback(() => {
    api.spellingFixes().then(setFixes, () => setFixes([]));
    api.grammar().then(setGrammar, () => setGrammar([]));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [load]);
  return <SpellingContext.Provider value={{ fixes, grammar }}>{children}</SpellingContext.Provider>;
}

/**
 * The "spelling fixed" tag of one text, with what was typed and Undo, and (CHG-027) its grammar
 * suggestion. Nothing when the text has neither.
 */
export function SpellingFixed({ k, id }: { k: SpellingKey; id: string }) {
  const { fixes, grammar } = useContext(SpellingContext);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fix = fixes.find((f) => f.key === k && f.id === id);
  const suggestion = grammar.find((g) => g.key === k && g.id === id) ?? null;
  // The page shows the text as stored, so it reloads after a change.
  const act = async (action: () => Promise<unknown>) => {
    try {
      await action();
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (!fix && !suggestion) return null;
  return (
    <>
      {fix && (
        <span className="spelling spelling-inline">
          <span className="tag">spelling fixed</span>{" "}
          <button type="button" className="link" onClick={() => setOpen((v) => !v)}>
            {open ? "Hide original" : "Show original"}
          </button>{" "}
          <button type="button" className="link" onClick={() => void act(() => api.undoTextSpelling(k, id))}>
            Undo
          </button>
          {open && <span className="hint small"> Typed: {fix.original}</span>}
        </span>
      )}
      {suggestion && <GrammarLine suggestion={suggestion} inline onAct={(what) => act(() => grammarAction(what, k, id))} />}
      {error && <span className="error-text"> {error}</span>}
    </>
  );
}

export type GrammarAction = "use" | "keep" | "undo";

export function grammarAction(what: GrammarAction, key: GrammarKey, id: string) {
  return what === "use" ? api.useGrammar(key, id) : what === "keep" ? api.keepGrammar(key, id) : api.undoGrammar(key, id);
}

/**
 * CHG-027: a grammar suggestion, never applied by itself: "Did you mean: …" with Use it and Keep
 * mine; once used, "grammar fixed" with what was typed and Undo.
 */
export function GrammarLine({ suggestion, onAct, busy = false, inline = false }: { suggestion: GrammarSuggestion; onAct(what: GrammarAction): void; busy?: boolean; inline?: boolean }) {
  const Tag = inline ? "span" : "div";
  // CHG-038: a translation into English uses the same line, worded for what it is.
  const translation = suggestion.kind === "translation";
  const [showOriginal, setShowOriginal] = useState(false);
  if (suggestion.state === "used") {
    return (
      <Tag className="grammar grammar-used" title={`Typed: ${suggestion.typed}`}>
        <span className="tag">{translation ? "translated" : "grammar fixed"}</span>{" "}
        {translation && (
          <>
            <button type="button" className="link" disabled={busy} aria-expanded={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>
              {showOriginal ? "Hide original" : "Show original"}
            </button>{" "}
          </>
        )}
        <button type="button" className="link" disabled={busy} onClick={() => onAct("undo")}>
          Undo
        </button>
        {translation && showOriginal && (
          <span className="original" aria-label="Original text">
            {" "}
            Typed: {suggestion.typed}
          </span>
        )}
      </Tag>
    );
  }
  return (
    <Tag className="grammar grammar-open" role="note" aria-label={translation ? "Translation" : "Grammar suggestion"}>
      {translation ? (
        <>
          In English: <em>“{suggestion.suggestion}”</em>{" "}
        </>
      ) : (
        <>
          Did you mean: <em>{suggestion.suggestion}</em>{" "}
        </>
      )}
      <button type="button" className="link" disabled={busy} onClick={() => onAct("use")}>
        Use it
      </button>{" "}
      <button type="button" className="link" disabled={busy} onClick={() => onAct("keep")}>
        Keep mine
      </button>
    </Tag>
  );
}
