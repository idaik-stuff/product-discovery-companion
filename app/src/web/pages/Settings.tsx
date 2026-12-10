import { useEffect, useState } from "react";
import type { SettingsView, SimulatedMode } from "../../shared/types.ts";
import { api } from "../api.ts";

export function SettingsPage() {
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [newKey, setNewKey] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then(setSettings, (e: Error) => setError(e.message));
  }, []);

  async function save(update: Parameters<typeof api.updateSettings>[0], done = "Saved.") {
    try {
      setSettings(await api.updateSettings(update));
      setMessage(done);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!settings) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  const provider = settings.providers.find((p) => p.id === settings.provider);

  return (
    <section className="page stack-form">
      <h1>Settings</h1>
      <p className="hint">Changes are saved as soon as you pick an option.</p>
      {error && <p className="error">{error}</p>}
      {message && <p className="ok">{message}</p>}

      <label>
        Provider
        <select value={settings.provider} onChange={(e) => save({ provider: e.target.value })}>
          {settings.providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>

      <label>
        Model
        <select value={settings.model} onChange={(e) => save({ model: e.target.value })}>
          {provider?.models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>

      {settings.provider === "simulated" && (
        <label>
          Simulated mode (for testing errors)
          <select value={settings.simulatedMode} onChange={(e) => save({ simulatedMode: e.target.value as SimulatedMode })}>
            <option value="normal">normal</option>
            <option value="fail">fail</option>
            <option value="timeout">timeout</option>
          </select>
        </label>
      )}

      {settings.provider === "claude-code" && (
        <p className="hint">
          Uses the <code>claude</code> command and your Claude Code login. No API key is used. Interview answers of the current session are
          sent to Anthropic. If it says you are not logged in, run <code>claude</code> in a terminal and sign in with <code>/login</code>.
        </p>
      )}

      <fieldset>
        <legend>API key</legend>
        <p className="hint">Stored only on this computer and never shown in full. No provider uses it yet.</p>
        <p>Current key: {settings.apiKeyMasked ?? "none"}</p>
        <label>
          New key
          <input type="password" autoComplete="off" spellCheck={false} value={newKey} onChange={(e) => setNewKey(e.target.value)} />
        </label>
        <div className="row">
          <button
            type="button"
            disabled={!newKey.trim()}
            onClick={async () => {
              await save({ apiKey: newKey }, "API key saved.");
              setNewKey("");
            }}
          >
            Save key
          </button>
          <button type="button" disabled={!settings.apiKeyMasked} onClick={() => save({ apiKey: null }, "API key removed.")}>
            Remove key
          </button>
        </div>
      </fieldset>
    </section>
  );
}
