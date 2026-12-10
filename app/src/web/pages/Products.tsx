import { ProductBar } from "../block-c.tsx";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Block, Product, SessionSummary } from "../../shared/types.ts";
import { api } from "../api.ts";

export function ProductsPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.listProducts().then(setProducts, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function remove(product: Product) {
    if (!window.confirm(`Delete the product "${product.name}" and all its sessions? This cannot be undone.`)) return;
    try {
      await api.deleteProduct(product.id);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const product = await api.createProduct(name.trim());
      setName("");
      window.location.hash = `#/products/${product.id}`;
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="page">
      <h1>Products</h1>
      <p className="hint">Each product starts empty. Products never influence each other.</p>
      {error && <p className="error">{error}</p>}
      {products && products.length === 0 && <p>No products yet.</p>}
      <ul className="list">
        {products?.map((p) => (
          <li key={p.id} className="list-row">
            <a href={`#/products/${p.id}`}>{p.name}</a>
            <button type="button" className="link danger" onClick={() => remove(p)} aria-label={`Delete product ${p.name}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={create} className="inline-form">
        <label>
          New product
          <input spellCheck value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mall parking" />
        </label>
        <button type="submit" disabled={!name.trim()}>
          Create product
        </button>
      </form>
    </section>
  );
}

/** CHG-008a: a session's lifecycle, as the product page shows it. */
// CHG-049: each session says where it is.
const STATE_LABEL: Record<SessionSummary["mergeState"], string> = { open: "Open", pending: "Waiting for merge", merged: "Merged" };

export function ProductPage({ productId }: { productId: string }) {
  const [data, setData] = useState<{ product: Product; sessions: SessionSummary[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [person, setPerson] = useState("");
  const [trigger, setTrigger] = useState("");
  const [entryBlock, setEntryBlock] = useState<Block>("A");
  const [userType, setUserType] = useState("");
  /** CHG-008b: the user types of this product's tree, for coverage. */
  const [userTypes, setUserTypes] = useState<{ id: string; text: string }[]>([]);

  const load = useCallback(() => {
    api.getProduct(productId).then(setData, (e: Error) => setError(e.message));
    api.productTree(productId).then(
      (t) => setUserTypes(t.nodes.filter((n) => n.kind === "user_type").map((n) => ({ id: n.id, text: n.text }))),
      () => setUserTypes([]),
    );
  }, [productId]);

  async function changeUserType(s: SessionSummary, value: string) {
    try {
      await api.setUserType(s.id, value || null);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  useEffect(load, [load]);

  async function removeProduct() {
    if (!data) return;
    const n = data.sessions.length;
    const what = n === 1 ? "its 1 session" : `its ${n} sessions`;
    if (!window.confirm(`Delete the product "${data.product.name}" and ${what}? This cannot be undone.`)) return;
    try {
      await api.deleteProduct(productId);
      window.location.hash = "#/";
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removeSession(s: SessionSummary) {
    if (!window.confirm(`Delete the session with ${s.person}? Its answers will be lost. This cannot be undone.`)) return;
    try {
      await api.deleteSession(s.id);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function start(e: FormEvent) {
    e.preventDefault();
    try {
      const view = await api.createSession(productId, person, trigger, entryBlock, userType || null);
      window.location.hash = `#/sessions/${view.session.id}`;
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p>Loading…</p>;
  const pending = data.sessions.filter((s) => s.mergeState === "pending").length;
  return (
    <section className="page">
      <ProductBar productId={productId} current="sessions" />
      <p>
        <a href="#/">← Products</a>
      </p>
      <div className="title-row">
        <h1>{data.product.name}</h1>
        <button type="button" className="danger" onClick={removeProduct}>
          Delete product
        </button>
      </div>
      <p>
        <a href={`#/products/${productId}/tree`}>Product tree →</a>
      </p>
      <h2>Sessions</h2>
      {data.sessions.length === 0 && <p>No sessions yet.</p>}
      {pending > 0 && (
        <p className="notice" role="status" aria-label="Pending merges">
          {pending === 1 ? "1 session is waiting for its merge." : `${pending} sessions are waiting for their merge.`}
        </p>
      )}
      <ul className="list">
        {data.sessions.map((s) => (
          <li key={s.id} className="list-row">
            <a href={`#/sessions/${s.id}`}>
              {s.person}
              {s.userPerson && <> → {s.userPerson}</>} — block {s.entryBlock} — {new Date(s.createdAt).toLocaleString()}
            </a>
            <span className={`tag state-${s.mergeState}`}>{STATE_LABEL[s.mergeState]}</span>
            {s.source === "test" && (
              <span className="tag" title={s.trigger}>
                from a test
              </span>
            )}
            {/* CHG-049: what to do next with each session. */}
            {s.mergeState === "open" && <a href={`#/sessions/${s.id}`}>Continue</a>}
            {s.mergeState === "pending" && <a href={`#/sessions/${s.id}/merge`}>Merge</a>}
            {s.mergeState === "merged" && <a href={`#/sessions/${s.id}/merge`}>View merge</a>}
            {userTypes.length > 0 && s.source !== "test" && (
              <select
                aria-label={`User type of the session with ${s.person}`}
                value={s.userTypeNodeId ?? ""}
                onChange={(e) => void changeUserType(s, e.target.value)}
              >
                <option value="">user type not set</option>
                {userTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.text}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="link danger" onClick={() => removeSession(s)} aria-label={`Delete session with ${s.person}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      <h2>New session</h2>
      <form onSubmit={start} className="stack-form">
        <label>
          Who are you talking to?
          <input spellCheck value={person} onChange={(e) => setPerson(e.target.value)} placeholder="e.g. Mall owner" />
        </label>
        <label>
          Trigger prompt
          <input spellCheck value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="e.g. Design a parking solution" />
        </label>
        <fieldset>
          <legend>Start at</legend>
          <label>
            <input type="radio" name="entry" checked={entryBlock === "A"} onChange={() => setEntryBlock("A")} /> Block A — decision-maker
          </label>
          <label>
            <input type="radio" name="entry" checked={entryBlock === "B"} onChange={() => setEntryBlock("B")} /> Block B — user
          </label>
        </fieldset>
        {userTypes.length > 0 && (
          <label>
            User type (optional, for coverage)
            <select value={userType} onChange={(e) => setUserType(e.target.value)}>
              <option value="">not set</option>
              {userTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.text}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" disabled={!person.trim() || !trigger.trim()}>
          Start session
        </button>
      </form>
    </section>
  );
}
