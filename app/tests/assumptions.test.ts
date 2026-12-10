import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PreMortemInput, SuggestAssumptionsInput, SuggestAssumptionsResult } from "../src/shared/types.ts";
import { AssumptionsEngine } from "../src/server/engine/assumptions-engine.ts";
import { IdeationEngine } from "../src/server/engine/ideation-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { checkPreMortem, checkSuggestions } from "../src/server/providers/assumptions.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { ASSUMPTIONS_SYSTEM_PROMPT, PREMORTEM_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, addNoDataCard, makeEngine } from "./helpers.ts";

/** CHG-011: assumption ideation. Test names carry the spec's AC ids. */

const suggestIn: SuggestAssumptionsInput = { solution: "Signs to free spaces", howItSolves: "Drivers see free spaces.", steps: ["Drive in", "Read the sign", "Park"], opportunity: "I can't tell if there are free spots", goals: [] };
const preIn: PreMortemInput = { solution: "Signs to free spaces", steps: ["Drive in", "Read the sign"], evidence: [{ quote: "I drove round for ages", person: "Ana", role: "user" }] };
const s = (text: string, category = "desirability") => ({ text, category });

describe("checks (CHG-011)", () => {
  it("AC-01, AC-10: every step once with suggestions or a reason for none, and exactly two checks", () => {
    const ok = {
      steps: [
        { position: 1, suggestions: [s("Drivers look at signs")], none: null },
        { position: 2, suggestions: [], none: "Reading is covered by step one." },
        { position: 3, suggestions: [s("A free space stays free", "feasibility")], none: null },
      ],
      checks: [s("It solves the opportunity"), s("It moves the goal", "viability")],
    };
    const checked = checkSuggestions(ok, suggestIn);
    expect(checked.steps.map((x) => x.none)).toEqual([null, "Reading is covered by step one.", null]);
    const bad = [
      { ...ok, steps: ok.steps.slice(0, 2) }, // skips a step
      { ...ok, steps: [...ok.steps, ok.steps[0]] }, // repeats one
      { ...ok, steps: [{ position: 1, suggestions: [], none: null }, ok.steps[1], ok.steps[2]] }, // neither
      { ...ok, checks: ok.checks.slice(0, 1) },
      { ...ok, checks: [s("x", "magic"), ok.checks[1]] },
      { ...ok, steps: [{ position: 1, suggestions: [s("Drivers wait 5 minutes")], none: null }, ok.steps[1], ok.steps[2]] },
    ];
    for (const b of bad) expect(() => checkSuggestions(b, suggestIn)).toThrow(expect.objectContaining({ code: "invalid-output" }));
  });

  it("pre-mortem: three to six distinct reasons with valid categories, no unsaid number", () => {
    const ok = [s("Nobody looked up", "usability"), s("Too costly", "viability"), s("Nobody cared")];
    expect(checkPreMortem(ok, preIn)).toHaveLength(3);
    for (const b of [ok.slice(0, 2), [...ok, ok[0]], [s("x", "luck"), ok[1], ok[2]], [s("It took 12 months"), ok[1], ok[2]], [...ok, ...ok, s("a")].slice(0, 7)]) {
      expect(() => checkPreMortem(b, preIn)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
  });

  it("Claude Code uses both prompts and checks the result", async () => {
    const requests: RunRequest[] = [];
    const reply = (structured: unknown): ProcessRunner => async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: structured }), stderr: "" };
    };
    const opts = { model: "sonnet", simulatedMode: "normal" as const };
    const steps = suggestIn.steps.map((_, i) => ({ position: i + 1, suggestions: [s(`Drivers do ${suggestIn.steps[i]}`)], none: null }));
    const out = await new ClaudeCodeProvider(reply({ steps, checks: [s("It solves it"), s("It moves the goal")] }), "claude", 1000, { PATH: "/bin" }).suggestAssumptions(suggestIn, opts);
    expect(out.steps).toHaveLength(3);
    const reasons = await new ClaudeCodeProvider(reply({ reasons: [s("Nobody looked"), s("It harmed someone", "ethics"), s("Too hard to read", "usability")] }), "claude", 1000, { PATH: "/bin" }).preMortem(preIn, opts);
    expect(reasons).toHaveLength(3);
    expect(requests.map((r) => r.args[r.args.indexOf("--system-prompt") + 1])).toEqual([ASSUMPTIONS_SYSTEM_PROMPT, PREMORTEM_SYSTEM_PROMPT]);
    expect(requests[0]!.stdin).toContain("2. Read the sign");
    expect(requests[1]!.stdin).toContain('"I drove round for ages" (Ana, user)');
  });
});

/** A double whose Guide answers come from a queue. */
class AssumptionsDouble extends RecordingProvider {
  readonly guide: (SuggestAssumptionsResult | ProviderError)[] = [];
  constructor() {
    super("assume");
  }
  override async suggestAssumptions(input: SuggestAssumptionsInput, options: ProviderCallOptions): Promise<SuggestAssumptionsResult> {
    const next = this.guide.shift();
    if (next instanceof ProviderError) {
      this.suggestAssumptionCalls.push(input);
      throw next;
    }
    return super.suggestAssumptions(input, options);
  }
}

/** A product with the step 4 "no data" belief, a target, and two chosen solutions with drafted story maps. */
async function setup() {
  const double = new AssumptionsDouble();
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const assumptions = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, merge, ideation);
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
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ctx.settings.update({ provider: double.id });
  ideation.addIdea(productId, { text: "Signs to free spaces", type: "physical" });
  ideation.addIdea(productId, { text: "A live map at the entrance", type: "digital" });
  for (const i of ideation.board(productId).ideas) ideation.choose(i.id, true);
  const sols = ideation.board(productId).ideas.map((i) => i.solutionId!);
  for (const id of sols) await ideation.solution(id);
  return { ...ctx, double, assumptions, productId, signs: sols[0]!, map: sols[1]!, guardrailId: tree.nodes.find((n) => n.kind === "rationale")!.id };
}

describe("assumptions board (CHG-011)", () => {
  it("lists the chosen solutions; with none chosen, the board has none", async () => {
    const { assumptions, productId, signs, map } = await setup();
    const board = assumptions.board(productId, null);
    expect(board.solutions.map((x) => x.id)).toEqual([signs, map]);
    expect(board.current).toMatchObject({ id: signs, text: "Signs to free spaces", steps: [{ text: "s1" }, { text: "s2" }, { text: "s3" }, { text: "s4" }] });
    expect(board.thinkingPrompts).toHaveLength(5);
    const ctx = makeEngine([new RecordingProvider("x")]);
    const empty = new AssumptionsEngine(ctx.store, ctx.registry, ctx.settings, new MergeEngine(ctx.store, ctx.registry, ctx.settings), new IdeationEngine(ctx.store, ctx.registry, ctx.settings, new MergeEngine(ctx.store, ctx.registry, ctx.settings), new PrioritizationEngine(ctx.store, new MergeEngine(ctx.store, ctx.registry, ctx.settings))));
    expect(empty.board(ctx.store.createProduct("P").id, null).current).toBeNull();
  });

  it("AC-01, AC-06: the Guide gives every step a suggestion and two checks; nothing is added until the PM adds one", async () => {
    const { assumptions, productId, signs } = await setup();
    let board = await assumptions.suggest(productId, signs);
    expect(board.suggestions!.steps.map((x) => x.suggestions[0]!.text)).toEqual(["assume believes: s1", "assume believes: s2", "assume believes: s3", "assume believes: s4"]);
    expect(board.suggestions!.checks).toHaveLength(2);
    expect(board.assumptions).toEqual([]);
    const step = board.current!.steps[1]!;
    const { board: next, addedId } = assumptions.add(productId, { solutionId: signs, ...board.suggestions!.steps[1]!.suggestions[0]!, origin: "guide", exercise: "walk", stepId: step.id });
    board = next;
    expect(board.assumptions).toEqual([expect.objectContaining({ id: addedId, origin: "guide", exercise: "walk", storyStepId: step.id, text: "assume believes: s2" })]);
    expect(() => assumptions.add(productId, { solutionId: signs, text: "x", category: "usability", origin: "team", exercise: "walk" })).toThrow(EngineError);
  });

  it("AC-09: the Guide's input holds this solution and the target only", async () => {
    const { assumptions, productId, signs, double } = await setup();
    const steps = assumptions.board(productId, signs).current!.steps;
    assumptions.add(productId, { solutionId: signs, text: "TEAM-ASSUMPTION", category: "usability", origin: "team", exercise: "walk", stepId: steps[0]!.id });
    await assumptions.suggest(productId, signs);
    const input = double.suggestAssumptionCalls.at(-1)!;
    expect(input).toEqual({ solution: "Signs to free spaces", howItSolves: "assume how", steps: ["s1", "s2", "s3", "s4"], opportunity: "I can't tell if there are free spots.", goals: [] });
    expect(JSON.stringify(input)).not.toMatch(/TEAM-ASSUMPTION|live map/);
  });

  it("AC-05, AC-02: the Devil's Advocate opens only after a team reason, and never sees the team's work", async () => {
    const { assumptions, productId, signs, double } = await setup();
    expect(assumptions.board(productId, signs).devilAvailable).toBe(false);
    await expect(assumptions.preMortem(productId, signs)).rejects.toMatchObject({ status: 409 });
    assumptions.add(productId, { solutionId: signs, text: "TEAM-REASON", category: "usability", origin: "team", exercise: "premortem" });
    const step = assumptions.board(productId, signs).current!.steps[0]!;
    assumptions.add(productId, { solutionId: signs, text: "GUIDE-ONE", category: "desirability", origin: "guide", exercise: "walk", stepId: step.id });
    const board = await assumptions.preMortem(productId, signs);
    expect(board.devilReasons!.map((r) => r.text)).toEqual(["assume failure 1", "assume failure 2", "assume failure 3"]);
    const input = double.preMortemCalls.at(-1)!;
    expect(input).toEqual({ solution: "Signs to free spaces", steps: ["s1", "s2", "s3", "s4"], evidence: [expect.objectContaining({ quote: "I drove round for ages", person: "Ana" })] });
    expect(JSON.stringify(input)).not.toMatch(/TEAM-REASON|GUIDE-ONE|live map/);
  });

  it("AC-03: coverage names the categories a solution is missing", async () => {
    const { assumptions, productId, signs, map } = await setup();
    assumptions.add(productId, { solutionId: signs, text: "Drivers want it", category: "desirability", origin: "team", exercise: "check" });
    const board = assumptions.board(productId, signs);
    expect(board.coverage.find((c) => c.solutionId === signs)!.missing).toEqual(["usability", "feasibility", "viability", "ethics"]);
    expect(board.coverage.find((c) => c.solutionId === map)!.missing).toHaveLength(5);
  });

  it("AC-04 (CHG-032): the step 4 'no data' node is offered; adding it links to the node", async () => {
    const { assumptions, productId, signs, guardrailId } = await setup();
    let board = assumptions.board(productId, signs);
    expect(board.strategyOffers).toEqual([{ nodeId: guardrailId, kind: "rationale", text: "No data yet on: the neighbors' streets. They are beliefs to check." }]);
    board = assumptions.addStrategy(productId, signs, guardrailId);
    expect(board.assumptions).toEqual([expect.objectContaining({ origin: "strategy", exercise: "strategy", category: "viability", sourceNodeId: guardrailId })]);
    expect(board.strategyOffers).toEqual([]);
    expect(() => assumptions.addStrategy(productId, signs, "no-such-node")).toThrow(EngineError);
  });

  it("AC-07, AC-08: links to two solutions mean test once; a merge keeps both links and hides the duplicate", async () => {
    const { assumptions, productId, signs, map } = await setup();
    const a = assumptions.add(productId, { solutionId: signs, text: "Drivers trust what they see", category: "desirability", origin: "team", exercise: "check" }).addedId;
    const b = assumptions.add(productId, { solutionId: map, text: "Drivers trust the info", category: "desirability", origin: "team", exercise: "check" }).addedId;
    let board = assumptions.mergeInto(b, a, signs);
    expect(board.assumptions.map((x) => [x.id, x.solutionIds.sort()])).toEqual([[a, [signs, map].sort()]]);
    expect(assumptions.board(productId, map).assumptions.map((x) => x.id)).toEqual([a]);
    board = assumptions.link(a, map, false, signs);
    expect(board.assumptions[0]!.solutionIds).toEqual([signs]);
    expect(() => assumptions.mergeInto(a, a, signs)).toThrow(EngineError);
  });

  it("AC-10: an invalid Guide output is retried once, then the panel shows the error; nothing is added", async () => {
    const { assumptions, productId, signs, double } = await setup();
    double.guide.push(new ProviderError("invalid-output", "skipped a step"));
    let board = await assumptions.suggest(productId, signs);
    expect(board.suggestions).not.toBeNull();
    expect(double.suggestAssumptionCalls).toHaveLength(2);
    double.guide.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "skipped a step"));
    board = await assumptions.suggest(productId, signs);
    expect(board.panelError).toBe("skipped a step");
    expect(board.assumptions).toEqual([]);
  });

  it("deleting a product or a solution removes its assumptions", async () => {
    const { assumptions, productId, signs, store } = await setup();
    assumptions.add(productId, { solutionId: signs, text: "x", category: "ethics", origin: "team", exercise: "check" });
    store.deleteProduct(productId);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM assumptions").get()).toEqual({ n: 0 });
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM assumption_solutions").get()).toEqual({ n: 0 });
  });
});

describe("migration 12 (CHG-011)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v11(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 11)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 11;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m12-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v11 database", () => {
    const path = tempPath();
    v11(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    store.db.close();
  });
  it("AC-11: migration 12 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v11(path);
    expect(() => migrate(raw, [{ version: 12, sql: `${MIGRATIONS[11]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(11);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('assumptions', 'assumption_solutions')").all()).toEqual([]);
    raw.close();
  });
});
