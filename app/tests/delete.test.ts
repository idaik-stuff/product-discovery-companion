import { describe, expect, it } from "vitest";
import { buildServer } from "../src/server/server.ts";
import { SimulatedProvider } from "../src/server/providers/simulated.ts";
import type { SessionView } from "../src/shared/types.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";

function rowCounts(db: ReturnType<typeof makeEngine>["store"]["db"]) {
  const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { products: count("products"), sessions: count("sessions"), steps: count("step_states"), suggestions: count("suggestions"), cards: count("cards") };
}

describe("deleting products and sessions", () => {
  it("deletes a product with all its sessions and leaves other products untouched", async () => {
    const { engine, store } = makeEngine();
    const keep = store.createProduct("Keep");
    const kept = engine.createSession(keep.id, "Owner", "Keep this", "A").session.id;
    engine.addAnswer(kept, "kept answer", "kept question?");

    const gone = store.createProduct("Test product");
    for (const person of ["A", "B"]) {
      const id = engine.createSession(gone.id, person, "Design a parking solution", "A").session.id;
      await engine.ensureSuggestions(id);
      engine.addAnswer(id, "answer", "question?");
    }
    await engine.settle();

    expect(engine.deleteProduct(gone.id)).toEqual({ sessions: 2 });
    await engine.settle();
    expect(store.listProducts().map((p) => p.name)).toEqual(["Keep"]);
    expect(rowCounts(store.db)).toMatchObject({ products: 1, sessions: 1, steps: 19, cards: 1 });
    expect(engine.view(kept).cards[0]!.answer).toBe("kept answer");
  });

  it("deletes one session and keeps the product and its other sessions", () => {
    const { engine, store } = makeEngine();
    const p = store.createProduct("P");
    const a = engine.createSession(p.id, "A", "T", "A").session.id;
    const b = engine.createSession(p.id, "B", "T", "B").session.id;
    engine.deleteSession(a);
    expect(store.listSessions(p.id).map((s) => s.id)).toEqual([b]);
    expect(() => engine.view(a)).toThrow(EngineError);
  });

  it("discards background suggestions that finish after the session was deleted", async () => {
    const slow = new RecordingProvider("slow");
    const original = slow.suggest.bind(slow);
    slow.suggest = async (input, options) => {
      await new Promise((r) => setTimeout(r, 30));
      return original(input, options);
    };
    const { engine, store, settings } = makeEngine([slow]);
    settings.update({ provider: "slow" });
    const p = store.createProduct("P");
    const id = engine.createSession(p.id, "A", "T", "A").session.id; // starts preparing steps 1 and 2
    engine.deleteProduct(p.id);
    await engine.settle();
    expect(rowCounts(store.db)).toEqual({ products: 0, sessions: 0, steps: 0, suggestions: 0, cards: 0 });
    expect(() => engine.view(id)).toThrow(EngineError);
  });

  it("returns 404 for unknown ids", () => {
    const { engine } = makeEngine();
    expect(() => engine.deleteProduct("nope")).toThrow(EngineError);
    expect(() => engine.deleteSession("nope")).toThrow(EngineError);
  });

  it("HTTP: DELETE product returns the number of sessions; DELETE session returns 204", async () => {
    const app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
    try {
      const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "P" } })).json() as { id: string };
      const s = (
        await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "A", trigger: "T", entryBlock: "A" } })
      ).json() as SessionView;
      await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "B", trigger: "T", entryBlock: "A" } });

      const delSession = await app.inject({ method: "DELETE", url: `/api/sessions/${s.session.id}` });
      expect(delSession.statusCode).toBe(204);
      expect((await app.inject({ method: "GET", url: `/api/sessions/${s.session.id}` })).statusCode).toBe(404);

      const delProduct = await app.inject({ method: "DELETE", url: `/api/products/${p.id}` });
      expect(delProduct.statusCode).toBe(200);
      expect(delProduct.json()).toEqual({ deleted: { sessions: 1 } });
      expect((await app.inject({ method: "GET", url: "/api/products" })).json()).toEqual([]);
      expect((await app.inject({ method: "DELETE", url: `/api/products/${p.id}` })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
