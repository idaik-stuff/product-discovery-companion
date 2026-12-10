import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";

const dirs: string[] = [];
function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "dc-store-"));
  dirs.push(dir);
  return join(dir, "data", "discovery.db");
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("storage", () => {
  it("creates the latest schema and does not re-run migrations on reopen", () => {
    const path = tempDbPath();
    const latest = MIGRATIONS.at(-1)!.version;
    const db = openDb(path);
    expect(schemaVersion(db)).toBe(latest);
    db.close();
    const again = openDb(path);
    expect(schemaVersion(again)).toBe(latest);
    again.close();
  });

  it("upgrades a v1 database to the latest schema keeping its data and marking reached steps", () => {
    const path = tempDbPath();
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const { mkdirSync } = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    raw.exec(MIGRATIONS[0]!.sql);
    raw.exec("PRAGMA user_version = 1;");
    raw.exec(`
      INSERT INTO products VALUES ('p', 'P', '2026-11-09');
      INSERT INTO sessions VALUES ('s', 'p', 'Owner', 'T', 'A', 1, '2026-11-09');
      INSERT INTO step_states (session_id, step, status) VALUES ('s', 0, 'done'), ('s', 1, 'current'), ('s', 2, 'pending');
      INSERT INTO suggestions VALUES ('s', 0, 0, 'q', 'answered', 1);
      INSERT INTO cards (id, session_id, step, asked, answer, source, created_at) VALUES ('c', 's', 0, 'q', 'a', 'suggestion', '2026-11-09');
    `);
    raw.close();

    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.listCards("s")).toEqual([
      {
        id: "c",
        step: 0,
        asked: "q",
        answer: "a",
        source: "suggestion",
        kind: "question",
        createdAt: "2026-11-09",
        editedAt: null,
        flagged: false,
        spelling: null,
        original: null,
        tag: null,
        quote: null,
        sourceCardIds: [],
        question: null,
        part: null,
        meta: null,
      },
    ]);
    expect([0, 1, 2].map((step) => store.isReached("s", step))).toEqual([true, true, false]);
    store.db.close();
  });

  it("keeps products, sessions, suggestions, ticks and cards across a reopen (AC-10)", () => {
    const path = tempDbPath();
    const db = openDb(path);
    const store = new Store(db);
    const product = store.createProduct("Mall parking");
    const session = store.createSession(product.id, "Mall owner", "Design a parking solution", "A", 0);
    store.saveSuggestions(session.id, 0, ["q1", "q2", "q3"]);
    store.setSuggestionState(session.id, 0, 1, "asking", 1);
    store.addCard(session.id, 0, "q1", "an answer", "suggestion");
    store.setCurrentStep(session.id, 1);
    db.close();

    const reopened = new Store(openDb(path));
    expect(reopened.listProducts().map((p) => p.name)).toEqual(["Mall parking"]);
    expect(reopened.getSession(session.id)?.currentStep).toBe(1);
    expect(reopened.getSuggestions(session.id, 0).map((s) => [s.text, s.state])).toEqual([
      ["q1", "idle"],
      ["q2", "asking"],
      ["q3", "idle"],
    ]);
    expect(reopened.listCards(session.id).map((c) => c.answer)).toEqual(["an answer"]);
    reopened.db.close();
  });

  /** A v3 database (before CHG-005) with three sessions at old steps 2, 7 and finished (9). */
  function v3Database(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const { mkdirSync } = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 3)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 3;");
    raw.exec("INSERT INTO products VALUES ('p', 'P', '2026-11-09');");
    for (const [id, current] of [["early", 2], ["journey", 7], ["done", 9]] as const) {
      raw.exec(`INSERT INTO sessions VALUES ('${id}', 'p', 'Owner', 'T', 'A', ${current}, '2026-11-09');`);
      for (let step = 0; step <= 8; step++) {
        const status = step < current ? "done" : step === current ? "current" : "pending";
        raw.exec(`INSERT INTO step_states (session_id, step, status, reached) VALUES ('${id}', ${step}, '${status}', ${step <= current ? 1 : 0});`);
      }
    }
    raw.exec(`
      INSERT INTO suggestions VALUES ('journey', 3, 0, 'evidence q', 'answered', 1), ('journey', 6, 0, 'context q', 'idle', NULL);
      INSERT INTO cards (id, session_id, step, asked, answer, source, created_at) VALUES
        ('c-outcome', 'journey', 4, 'outcome q', 'outcome a', 'suggestion', '2026-11-09'),
        ('c-journey', 'journey', 7, 'journey q', 'journey a', 'own', '2026-11-09'),
        ('c-mission', 'journey', 1, 'mission q', 'mission a', 'own', '2026-11-09');
    `);
    return raw;
  }

  it("CHG-005 AC-08: renumbers old steps to the new flow, adds the new steps, and loses nothing", () => {
    const path = tempDbPath();
    v3Database(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(store.getSession("early")!.currentStep).toBe(2);
    // CHG-029: old 7 Journey moments (10 after CHG-005, 12 after migration 26); a session in the old Block B moves on to Persona.
    expect(store.getSession("journey")!.currentStep).toBe(15);
    expect(store.getSession("done")!.currentStep).toBe(19); // finished (12 after CHG-005, 13 after CHG-007, 19 after CHG-029)
    expect(store.listCards("journey").map((c) => [c.id, c.step, c.answer])).toEqual([
      ["c-outcome", 5, "outcome a"],
      ["c-journey", 12, "journey a"],
      ["c-mission", 1, "mission a"],
    ]);
    expect(store.getSuggestions("journey", 4).map((x) => [x.text, x.kind, x.state])).toEqual([["evidence q", "question", "answered"]]);
    expect(store.getSuggestions("journey", 11).map((x) => x.text)).toEqual(["context q"]);
    const journey = store.listStepStates("journey");
    expect(journey.map((x) => x.step)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(journey.map((x) => x.status)).toEqual([
      "done", "done", "done", "skipped", "done", "done", "done", "skipped", "skipped", "skipped", "skipped", "done", "done", "pending", "pending", "current", "pending", "pending", "pending",
    ]);
    expect(store.listStepStates("early").map((x) => x.status)).toEqual(["done", "done", "current", ...Array(16).fill("pending")]);
    expect(store.listStepStates("done").every((x) => x.status !== "pending")).toBe(true);
    expect([15, 16].map((step) => store.isReached("journey", step))).toEqual([true, false]);
    store.db.close();
  });

  it("CHG-005 AC-09: a migration that fails partway rolls back and leaves the old data untouched", () => {
    const path = tempDbPath();
    const raw = v3Database(path);
    const broken = [{ version: 4, sql: `${MIGRATIONS[3]!.sql}
INSERT INTO no_such_table VALUES (1);` }];
    expect(() => migrate(raw, broken)).toThrow();
    expect(schemaVersion(raw)).toBe(3);
    const row = raw.prepare("SELECT current_step FROM sessions WHERE id = 'journey'").get() as { current_step: number };
    expect(row.current_step).toBe(7);
    const cols = raw.prepare("PRAGMA table_info(suggestions)").all() as { name: string }[];
    expect(cols.map((c) => c.name)).not.toContain("kind");
    raw.close();
  });

  /** A v4 database (before CHG-006a): session "mid" is on step 2 with steps 3 and 4 prepared; "userB" is in block B. */
  function v4Database(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const { mkdirSync } = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 4)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 4;");
    raw.exec("INSERT INTO products VALUES ('p', 'P', '2026-11-09');");
    for (const [id, current] of [["mid", 2], ["userB", 10]] as const) {
      raw.exec(`INSERT INTO sessions VALUES ('${id}', 'p', 'Owner', 'T', 'A', ${current}, '2026-11-09');`);
      for (let step = 0; step <= 11; step++) {
        const status = step < current ? "done" : step === current ? "current" : "pending";
        raw.exec(`INSERT INTO step_states (session_id, step, status, reached) VALUES ('${id}', ${step}, '${status}', ${step <= current ? 1 : 0});`);
      }
    }
    raw.exec(`
      INSERT INTO suggestions (session_id, step, idx, text, state, tick_order, kind) VALUES
        ('mid', 2, 0, 'goal q1', 'answered', 1, 'question'),
        ('mid', 2, 1, 'goal q2', 'idle', NULL, 'question'),
        ('mid', 2, 2, 'goal q3', 'idle', NULL, 'question'),
        ('mid', 2, 3, 'goal h', 'idle', NULL, 'hypothesis'),
        ('mid', 3, 0, 'rationale q', 'idle', NULL, 'question'),
        ('mid', 4, 0, 'evidence q', 'idle', NULL, 'question'),
        ('userB', 11, 0, 'alternatives q', 'idle', NULL, 'question');
      UPDATE step_states SET error_code = 'timeout', error_message = 'slow' WHERE session_id = 'mid' AND step = 4;
      INSERT INTO cards (id, session_id, step, asked, answer, source, created_at) VALUES
        ('c-goal', 'mid', 2, 'goal q1', 'More visits', 'suggestion', '2026-11-09');
    `);
    return raw;
  }

  it("CHG-006a AC-17, AC-18: migration 5 keeps reached steps and old cards, and clears block A steps not yet reached", () => {
    const path = tempDbPath();
    v4Database(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    // Reached step 2 keeps its three questions and hypothesis; the hypothesis now counts as a proposal without a reason.
    expect(store.getSuggestions("mid", 2).map((x) => [x.text, x.kind, x.state, x.why])).toEqual([
      ["goal q1", "question", "answered", null],
      ["goal q2", "question", "idle", null],
      ["goal q3", "question", "idle", null],
      ["goal h", "hypothesis", "idle", null],
    ]);
    // Unreached block A steps lose their prepared suggestions and errors, so they are generated in the new shape.
    expect(store.getSuggestions("mid", 3)).toEqual([]);
    expect(store.getSuggestions("mid", 4)).toEqual([]);
    expect(store.getStepError("mid", 4)).toBeNull();
    // Block B is untouched.
    expect(store.getSuggestions("userB", 13).map((x) => x.text)).toEqual(["alternatives q"]); // 11 until CHG-029
    expect(store.listCards("mid").map((c) => [c.id, c.kind, c.answer])).toEqual([["c-goal", "question", "More visits"]]);
    expect(store.listStepStates("mid").every((x) => x.say === null)).toBe(true);
    store.db.close();
  });

  it("CHG-006a AC-19: migration 5 failing partway rolls back and leaves the old data untouched", () => {
    const path = tempDbPath();
    const raw = v4Database(path);
    const broken = [{ version: 5, sql: `${MIGRATIONS[4]!.sql}
INSERT INTO no_such_table VALUES (1);` }];
    expect(() => migrate(raw, broken)).toThrow();
    expect(schemaVersion(raw)).toBe(4);
    const n = raw.prepare("SELECT COUNT(*) AS n FROM suggestions WHERE session_id = 'mid'").get() as { n: number };
    expect(n.n).toBe(6);
    const cols = raw.prepare("PRAGMA table_info(cards)").all() as { name: string }[];
    expect(cols.map((c) => c.name)).not.toContain("kind");
    raw.close();
  });

  it("rolls back a failed transaction completely", () => {
    const store = new Store(openDb(":memory:"));
    const product = store.createProduct("P");
    expect(() =>
      store.tx(() => {
        store.createProduct("Q");
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(store.listProducts().map((p) => p.id)).toEqual([product.id]);
  });
});
