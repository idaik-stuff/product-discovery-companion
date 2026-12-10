import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FindEvidenceInput, FindEvidenceResult } from "../src/shared/types.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MappingEngine, suggestedSide } from "../src/server/engine/mapping-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { checkFindEvidence } from "../src/server/providers/assumptions.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { FIND_EVIDENCE_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, addNoDataCard, makeEngine } from "./helpers.ts";

/** CHG-012: assumption mapping. Test names carry the spec's AC ids. */

const input: FindEvidenceInput = {
  assumption: { text: "Drivers want to know about free spaces before they go in", category: "desirability" },
  rows: [
    { quote: "I needed to know if any level had space", role: "user", node: "I can't tell if there are free spots" },
    { quote: "Parking is fine on weekdays", role: "stakeholder", node: "Weekday parking" },
  ],
};

describe("check (CHG-012)", () => {
  it("AC-10: row numbers must exist and appear once, with a valid relation; none is fine", () => {
    expect(checkFindEvidence([{ position: 1, relation: "supports" }, { position: 2, relation: "contradicts" }], input)).toHaveLength(2);
    expect(checkFindEvidence([], input)).toEqual([]);
    for (const bad of [[{ position: 3, relation: "supports" }], [{ position: 0, relation: "supports" }], [{ position: 1, relation: "supports" }, { position: 1, relation: "contradicts" }], [{ position: 1, relation: "maybe" }], [{ position: 1.5, relation: "supports" }], null]) {
      expect(() => checkFindEvidence(bad, input)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
  });

  it("the suggested side: no row or only stakeholders → little; a user row → some", () => {
    expect(suggestedSide([])).toBe("little");
    expect(suggestedSide([{ role: "stakeholder" }])).toBe("little");
    expect(suggestedSide([{ role: "stakeholder" }, { role: "user" }])).toBe("some");
  });

  it("Claude Code uses the find-evidence prompt and numbers the rows", async () => {
    const requests: RunRequest[] = [];
    const run: ProcessRunner = async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: { rows: [{ position: 1, relation: "supports" }] } }), stderr: "" };
    };
    const out = await new ClaudeCodeProvider(run, "claude", 1000, { PATH: "/bin" }).findEvidence(input, { model: "sonnet", simulatedMode: "normal" });
    expect(out).toEqual([{ position: 1, relation: "supports" }]);
    expect(requests[0]!.args[requests[0]!.args.indexOf("--system-prompt") + 1]).toBe(FIND_EVIDENCE_SYSTEM_PROMPT);
    expect(requests[0]!.stdin).toContain('2. "Parking is fine on weekdays" (stakeholder; topic: Weekday parking)');
  });
});

/** A double whose find-evidence answers come from a queue. */
class MappingDouble extends RecordingProvider {
  readonly answers: (FindEvidenceResult | ProviderError)[] = [];
  constructor() {
    super("map");
  }
  override async findEvidence(i: FindEvidenceInput, options: ProviderCallOptions): Promise<FindEvidenceResult> {
    const next = this.answers.shift();
    if (next instanceof ProviderError) {
      this.findEvidenceCalls.push(i);
      throw next;
    }
    if (next) {
      this.findEvidenceCalls.push(i);
      return next;
    }
    return super.findEvidence(i, options);
  }
}

/** A product with the step 4 "no data" belief, a user quote on the target, and two chosen solutions. */
async function setup() {
  const double = new MappingDouble();
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const mapping = new MappingEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
  const productId = ctx.store.createProduct("Mall").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const owner = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  addNoDataCard(ctx.store, owner);
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I never know which level has free spaces", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ctx.settings.update({ provider: double.id });
  ideation.addIdea(productId, { text: "Signs to free spaces", type: "physical" });
  ideation.addIdea(productId, { text: "A live map at the entrance", type: "digital" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  const [signs, live] = ideation.board(productId).ideas.map((i) => i.solutionId!);
  const add = (text: string, solutionId = signs!) => assumptions.add(productId, { solutionId, text, category: "desirability", origin: "team", exercise: "check" }).addedId;
  return { ...ctx, double, assumptions, mapping, productId, signs: signs!, live: live!, add, guardrailId: tree.nodes.find((n) => n.kind === "rationale")!.id };
}

describe("assumption map (CHG-012)", () => {
  it("AC-01, AC-02: listed assumptions start unplaced; placing and moving are stored", async () => {
    const { mapping, productId, add } = await setup();
    const id = add("Drivers look up at signs");
    let map = mapping.map(productId, null);
    expect(map.items).toEqual([expect.objectContaining({ importance: null, evidence: null, testFirst: false, hint: null })]);
    map = mapping.place(id, "high", "little", null);
    expect(map.items[0]).toMatchObject({ importance: "high", evidence: "little" });
    map = mapping.place(id, "low", "some", null);
    expect(mapping.map(productId, null).items[0]).toMatchObject({ importance: "low", evidence: "some" });
    expect(mapping.place(id, null, null, null).items[0]).toMatchObject({ importance: null, evidence: null });
    expect(() => mapping.place(id, "high", null, null)).toThrow(EngineError);
  });

  it("AC-03, AC-09: a backed assumption shows the user quote and suggests some evidence; the hint is built once, again after an edit", async () => {
    const { mapping, assumptions, productId, add, double } = await setup();
    const id = add("Drivers want to see free spaces before they go in");
    const map = await mapping.hint(id, null);
    expect(map.items[0]!.hint).toEqual({
      rows: [expect.objectContaining({ quote: "I never know which level has free spaces", person: "Ana", role: "user", relation: "supports", nodeText: "I can't tell if there are free spots." })],
      suggested: "some",
      note: null,
    });
    await mapping.hint(id, null);
    expect(double.findEvidenceCalls).toHaveLength(1);
    assumptions.update(id, "Drivers will read a sign while driving", "usability", null);
    expect(mapping.map(productId, null).items[0]!.hint).toBeNull();
    await mapping.hint(id, null);
    expect(double.findEvidenceCalls).toHaveLength(2);
  });

  it("AC-06: no evidence → 'No evidence found' and little evidence", async () => {
    const { mapping, add, double } = await setup();
    double.answers.push([]);
    const id = add("Drivers will pay for a reserved space");
    expect((await mapping.hint(id, null)).items[0]!.hint).toEqual({ rows: [], suggested: "little", note: "No evidence found" });
  });

  it("AC-04: findEvidence holds this assumption and this product's rows only; the PM's own assumptions are not evidence", async () => {
    const { mapping, add, double, store } = await setup();
    add("OTHER-ASSUMPTION");
    const id = add("Drivers want to see free spaces");
    const other = store.createProduct("Other product").id;
    expect(other).toBeTruthy();
    await mapping.hint(id, null);
    const sent = double.findEvidenceCalls.at(-1)!;
    expect(sent).toEqual({ assumption: { text: "Drivers want to see free spaces", category: "desirability" }, rows: [{ quote: "I never know which level has free spaces", role: "user", node: "I can't tell if there are free spots." }] });
    expect(JSON.stringify(sent)).not.toMatch(/OTHER-ASSUMPTION|Signs to free|live map|neighbors/);
  });

  it("AC-05: a shared assumption is placed once and counts for both solutions", async () => {
    const { mapping, assumptions, productId, add, signs, live } = await setup();
    const id = add("Drivers trust what they see");
    assumptions.link(id, live, true, signs);
    mapping.place(id, "high", "little", null);
    mapping.testFirst(id, true, null);
    expect(mapping.map(productId, null).items).toHaveLength(1);
    expect(mapping.map(productId, signs).items[0]).toMatchObject({ importance: "high", testFirst: true });
    expect(mapping.map(productId, live).items[0]).toMatchObject({ importance: "high", testFirst: true });
    expect(mapping.map(productId, null).testFirst).toEqual([
      { solutionId: signs, assumptions: [{ id, text: "Drivers trust what they see" }] },
      { solutionId: live, assumptions: [{ id, text: "Drivers trust what they see" }] },
    ]);
  });

  it("AC-07, AC-08: test first only in the top-left; moving out unticks it; the per-solution count is given", async () => {
    const { mapping, productId, add, signs } = await setup();
    const a = add("A");
    const b = add("B");
    expect(() => mapping.testFirst(a, true, null)).toThrow(EngineError);
    mapping.place(a, "high", "some", null);
    expect(() => mapping.testFirst(a, true, null)).toThrow(EngineError);
    mapping.place(a, "high", "little", null);
    mapping.place(b, "high", "little", null);
    mapping.testFirst(a, true, null);
    mapping.testFirst(b, true, null);
    expect(mapping.map(productId, null).testFirst.find((t) => t.solutionId === signs)!.assumptions).toHaveLength(2);
    mapping.place(a, "low", "little", null);
    expect(mapping.map(productId, null).items.find((i) => i.assumption.id === a)!.testFirst).toBe(false);
    mapping.place(a, "high", "little", null);
    expect(mapping.map(productId, null).testFirst.find((t) => t.solutionId === signs)!.assumptions).toEqual([{ id: b, text: "B" }]);
  });

  it("a strategy assumption gets its node's rows from people; the PM's own guess is not evidence", async () => {
    const { mapping, assumptions, productId, signs, guardrailId, double } = await setup();
    assumptions.addStrategy(productId, signs, guardrailId);
    const id = mapping.map(productId, null).items[0]!.assumption.id;
    double.answers.push([]);
    const hint = (await mapping.hint(id, null)).items[0]!.hint!;
    expect(hint).toEqual({ rows: [], suggested: "little", note: "No evidence found" });
  });

  it("AC-10: an invalid output is retried once, then the error is shown; the assumption can still be placed", async () => {
    const { mapping, add, double } = await setup();
    const id = add("Drivers want free spaces");
    double.answers.push(new ProviderError("invalid-output", "bad"));
    expect((await mapping.hint(id, null)).items[0]!.hint).not.toBeNull();
    const id2 = add("Drivers want free spaces now");
    double.answers.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "The Guide named an evidence row that does not exist."));
    const item = (await mapping.hint(id2, null)).items.find((i) => i.assumption.id === id2)!;
    expect(item).toMatchObject({ hint: null, hintError: "The Guide named an evidence row that does not exist." });
    expect(mapping.place(id2, "high", "little", null).items.find((i) => i.assumption.id === id2)).toMatchObject({ importance: "high" });
  });

  it("merging, deleting and deleting the product remove positions", async () => {
    const { mapping, assumptions, productId, add, store } = await setup();
    const a = add("A");
    const b = add("B");
    mapping.place(a, "high", "little", null);
    mapping.place(b, "low", "some", null);
    assumptions.mergeInto(b, a, null);
    expect(mapping.map(productId, null).items.map((i) => [i.assumption.text, i.importance])).toEqual([["A", "high"]]);
    assumptions.delete(a, null);
    const count = () => (store.db.prepare("SELECT COUNT(*) AS n FROM assumption_positions").get() as { n: number }).n;
    expect(count()).toBe(0);
    mapping.place(add("C"), "high", "some", null);
    store.deleteProduct(productId);
    expect(count()).toBe(0);
  });
});

describe("migration 13 (CHG-012)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v12(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 12)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 12;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m13-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v12 database", () => {
    const path = tempPath();
    v12(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    store.db.close();
  });
  it("AC-11: migration 13 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v12(path);
    expect(() => migrate(raw, [{ version: 13, sql: `${MIGRATIONS[12]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(12);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name = 'assumption_positions'").all()).toEqual([]);
    raw.close();
  });
});
