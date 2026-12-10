import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionView, SettingsView } from "../src/shared/types.ts";
import { HOST, buildServer } from "../src/server/server.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import type { GuideProvider } from "../src/server/providers/types.ts";
import { RecordingProvider } from "./helpers.ts";

const KEY = "sk-ant-api03-THIS-IS-A-TEST-KEY-9z8y";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function start(dbPath = ":memory:", providers: GuideProvider[] = [new SimulatedProvider()]) {
  let logs = "";
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logs += chunk.toString();
      cb();
    },
  });
  const app = await buildServer({ dbPath, providers, logStream, logLevel: "trace" });
  cleanups.push(() => app.close());
  return { app, logs: () => logs };
}

async function call<T>(app: FastifyInstance, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return { status: res.statusCode, body: res.json() as T, raw: res.body };
}

describe("HTTP API", () => {
  it("binds to the local machine only", () => {
    expect(HOST).toBe("127.0.0.1");
  });

  it("AC-01: products are listed and isolated from each other", async () => {
    const { app } = await start();
    const a = (await call<{ id: string }>(app, "POST", "/api/products", { name: "Mall parking" })).body;
    const b = (await call<{ id: string }>(app, "POST", "/api/products", { name: "Hospital app" })).body;
    await call(app, "POST", `/api/products/${a.id}/sessions`, { person: "Owner", trigger: "Design a parking solution", entryBlock: "A" });

    const list = await call<{ name: string }[]>(app, "GET", "/api/products");
    expect(list.body.map((p) => p.name)).toEqual(["Mall parking", "Hospital app"]);
    expect((await call<{ sessions: unknown[] }>(app, "GET", `/api/products/${a.id}`)).body.sessions).toHaveLength(1);
    expect((await call<{ sessions: unknown[] }>(app, "GET", `/api/products/${b.id}`)).body.sessions).toEqual([]);
  });

  it("validates input and returns clear errors", async () => {
    const { app } = await start();
    expect((await call(app, "POST", "/api/products", { name: "  " })).status).toBe(400);
    expect((await call(app, "POST", "/api/products", {})).status).toBe(400);
    expect((await call(app, "GET", "/api/sessions/nope")).status).toBe(404);
    const p = (await call<{ id: string }>(app, "POST", "/api/products", { name: "P" })).body;
    expect((await call(app, "POST", `/api/products/${p.id}/sessions`, { person: "x", trigger: "t", entryBlock: "C" })).status).toBe(400);
  });

  it("runs a session through the API: suggestions, tick, answer, next", async () => {
    const { app } = await start();
    const p = (await call<{ id: string }>(app, "POST", "/api/products", { name: "Mall parking" })).body;
    const s = (await call<SessionView>(app, "POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "Design a parking solution", entryBlock: "A" })).body;
    const id = s.session.id;
    const withSug = (await call<SessionView>(app, "POST", `/api/sessions/${id}/suggestions`)).body;
    expect(withSug.steps[0]!.suggestions).toHaveLength(5); // simulated Clarify (CHG-016): two question/fallback pairs and a closing question
    await call(app, "POST", `/api/sessions/${id}/ticks`, { index: 0 });
    const answered = (await call<SessionView>(app, "POST", `/api/sessions/${id}/answers`, { answer: "A physical car park" })).body;
    expect(answered.cards).toHaveLength(1);
    expect((await call(app, "POST", `/api/sessions/${id}/answers`, { answer: "no question" })).status).toBe(400);
    const next = (await call<SessionView>(app, "POST", `/api/sessions/${id}/next`)).body;
    expect(next.currentStep).toBe(1);
  });

  it("AC-11: the API key is masked in responses and absent from logs and provider calls", async () => {
    const recorder = new RecordingProvider();
    const { app, logs } = await start(":memory:", [new SimulatedProvider(), recorder]);
    const put = await call<SettingsView>(app, "PUT", "/api/settings", { provider: "recording", apiKey: KEY });
    expect(put.body.apiKeyMasked).toBe("••••••••9z8y");
    const get = await call<SettingsView>(app, "GET", "/api/settings");
    expect(get.raw).not.toContain("THIS-IS-A-TEST-KEY");

    const p = (await call<{ id: string }>(app, "POST", "/api/products", { name: "P" })).body;
    const s = (await call<SessionView>(app, "POST", `/api/products/${p.id}/sessions`, { person: "O", trigger: "T", entryBlock: "A" })).body;
    await call(app, "POST", `/api/sessions/${s.session.id}/suggestions`);

    expect(recorder.calls.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(recorder.calls)).not.toContain("THIS-IS-A-TEST-KEY");
    expect(logs()).toContain("provider call");
    expect(logs()).not.toContain("THIS-IS-A-TEST-KEY");
  });

  it("rejects unknown providers and models", async () => {
    const { app } = await start();
    expect((await call(app, "PUT", "/api/settings", { provider: "nope" })).status).toBe(400);
    expect((await call(app, "PUT", "/api/settings", { model: "nope" })).status).toBe(400);
    expect((await call(app, "PUT", "/api/settings", { simulatedMode: "broken" })).status).toBe(400);
  });

  it("CHG-003 AC-11: edits, edited marks and flags survive a server restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dc-api-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, "discovery.db");

    const first = await start(dbPath);
    const p = (await call<{ id: string }>(first.app, "POST", "/api/products", { name: "P" })).body;
    const s = (await call<SessionView>(first.app, "POST", `/api/products/${p.id}/sessions`, { person: "O", trigger: "T", entryBlock: "A" })).body;
    const id = s.session.id;
    await call(first.app, "POST", `/api/sessions/${id}/answers`, { answer: "first", ownQuestion: "q0" });
    await call(first.app, "POST", `/api/sessions/${id}/next`);
    const v = (await call<SessionView>(first.app, "POST", `/api/sessions/${id}/answers`, { answer: "second", ownQuestion: "q1" })).body;
    const edited = (await call<SessionView>(first.app, "PATCH", `/api/sessions/${id}/cards/${v.cards[0]!.id}`, { asked: "q0", answer: "changed" })).body;
    expect(edited.cards.map((c) => [c.answer, c.editedAt !== null, c.flagged])).toEqual([
      ["changed", true, false],
      ["second", false, true],
    ]);
    await first.app.close();

    const second = await start(dbPath);
    const after = (await call<SessionView>(second.app, "GET", `/api/sessions/${id}`)).body;
    expect(after.cards).toEqual(edited.cards);
  });

  it("AC-10: a session survives a server restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dc-api-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, "discovery.db");

    const first = await start(dbPath);
    const p = (await call<{ id: string }>(first.app, "POST", "/api/products", { name: "P" })).body;
    const s = (await call<SessionView>(first.app, "POST", `/api/products/${p.id}/sessions`, { person: "O", trigger: "T", entryBlock: "A" })).body;
    const id = s.session.id;
    await call(first.app, "POST", `/api/sessions/${id}/suggestions`);
    await call(first.app, "POST", `/api/sessions/${id}/ticks`, { index: 1 });
    await call(first.app, "POST", `/api/sessions/${id}/ticks`, { index: 4 });
    await call(first.app, "POST", `/api/sessions/${id}/answers`, { answer: "first answer" });
    const before = (await call<SessionView>(first.app, "GET", `/api/sessions/${id}`)).body;
    await first.app.close();

    const second = await start(dbPath);
    const after = (await call<SessionView>(second.app, "GET", `/api/sessions/${id}`)).body;
    expect(after).toEqual(before);
    expect(after.steps[0]!.suggestions!.map((x) => x.state)).toEqual(["idle", "answered", "idle", "idle", "asking"]);
  });
});
