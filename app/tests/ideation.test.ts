import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { DescribeInput, ExploreInput, ExplorerIdea, SolutionDraft } from "../src/shared/types.ts";
import { IdeationEngine, guardrailsOf } from "../src/server/engine/ideation-engine.ts";
import { MergeEngine } from "../src/server/engine/merge-engine.ts";
import { PrioritizationEngine } from "../src/server/engine/prioritization-engine.ts";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { ClaudeCodeProvider, type ProcessRunner, type RunRequest } from "../src/server/providers/claude-code.ts";
import { checkExplorerIdeas, checkSolutionDraft, guardrailWarning } from "../src/server/providers/ideation.ts";
import { DESCRIBE_SYSTEM_PROMPT, EXPLORER_SYSTEM_PROMPT } from "../src/server/providers/prompt.ts";
import { type ProviderCallOptions, ProviderError } from "../src/server/providers/types.ts";
import { migrate, openDb, schemaVersion } from "../src/server/storage/db.ts";
import { MIGRATIONS } from "../src/server/storage/migrations/index.ts";
import { Store } from "../src/server/storage/store.ts";
import { RecordingProvider, legacyCard, makeEngine } from "./helpers.ts";

/** CHG-010: solution ideation. Test names carry the spec's AC ids. */

const explore: ExploreInput = { opportunity: "I can't tell if there are free spots", quotes: ["drove round for ages"], goals: ["Help drivers park fast"], guardrails: ["It must not push traffic onto the neighbors' streets"] };
const describeIn: DescribeInput = { solution: { text: "Let drivers park on the side streets when it is full", type: "process" }, opportunity: "I can't tell if there are free spots", quotes: ["drove round for ages"], guardrails: ["It must not push traffic onto the neighbors' streets"] };

describe("checks (CHG-010)", () => {
  it("Explorer ideas: three to five, valid type, lens and lever, the quote they answer, distinct, no unsaid number (CHG-042a)", () => {
    const more = (lever: string, mechanism: string) => ({ lever, answers: 1, mechanism, differs: "It acts elsewhere.", riskiest: "Will they use it?" });
    const ok = [
      { text: "A", type: "digital", lens: "another-industry", ...more("information", "show spaces") },
      { text: "B", type: "physical", lens: "remove-a-constraint", ...more("decision", "guide on the spot") },
      { text: "C", type: "process", lens: "invert-the-problem", ...more("before", "book ahead") },
    ];
    expect(checkExplorerIdeas(ok, explore).map((i) => i.lever)).toEqual(["information", "decision", "before"]);
    for (const bad of [
      ok.slice(0, 2),
      [...ok, { ...ok[0], text: "A" }],
      [{ ...ok[0], type: "magic" }, ok[1], ok[2]],
      [{ ...ok[0], lens: "luck" }, ok[1], ok[2]],
      [{ ...ok[0], text: "Add 200 spaces" }, ok[1], ok[2]],
      [{ ...ok[0], lever: "somewhere" }, ok[1], ok[2]],
      [{ ...ok[0], answers: 2 }, ok[1], ok[2]],
      [{ ...ok[0], mechanism: "" }, ok[1], ok[2]],
      [ok[0], { ...ok[1], lever: "information", mechanism: "show spaces" }, ok[2]],
    ]) {
      expect(() => checkExplorerIdeas(bad, explore)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
  });

  it("AC-05, AC-10: the warning names a guardrail given, in its own words; a wrong index is dropped", () => {
    const draft = checkSolutionDraft({ howItSolves: "It frees spaces.", steps: ["a", "b", "c", "d"], guardrail: { index: 0, why: "Cars would fill the side streets." }, impact: { level: "High", why: "i" }, effort: { level: "Low", why: "e" } }, describeIn);
    expect(guardrailWarning(draft, describeIn)).toBe("May break the guardrail “It must not push traffic onto the neighbors' streets”: Cars would fill the side streets.");
    const wrong = checkSolutionDraft({ howItSolves: "It frees spaces.", steps: ["a", "b", "c", "d"], guardrail: { index: 3, why: "x" }, impact: { level: "High", why: "i" }, effort: { level: "Low", why: "e" } }, describeIn);
    expect(wrong.guardrail).toBeNull();
    for (const bad of [{ howItSolves: "", steps: ["a", "b", "c", "d"] }, { howItSolves: "x", steps: ["a", "b", "c"] }, { howItSolves: "x", steps: ["a", "b", "c", "d", "e", "f", "g", "h"] }, { howItSolves: "It saves 30 minutes.", steps: ["a", "b", "c", "d"] }]) {
      expect(() => checkSolutionDraft({ ...bad, guardrail: null, impact: { level: "High", why: "i" }, effort: { level: "Low", why: "e" } }, describeIn)).toThrow(expect.objectContaining({ code: "invalid-output" }));
    }
    // CHG-030: user impact and effort are required, High, Medium or Low with why.
    expect(() => checkSolutionDraft({ howItSolves: "x", steps: ["a", "b", "c", "d"], guardrail: null, impact: { level: "Huge", why: "i" }, effort: { level: "Low", why: "e" } }, describeIn)).toThrow(/user impact/);
    expect(() => checkSolutionDraft({ howItSolves: "x", steps: ["a", "b", "c", "d"], guardrail: null, impact: { level: "High", why: "i" } }, describeIn)).toThrow(/effort/);
  });

  it("guardrails are goals that read as a limit", () => {
    const tree = { productId: "p", userSessions: 0, conflicts: [], coverage: { types: [], untyped: 0, groups: [] }, nodes: ["More weekend visits", "It must not push traffic onto the neighbors' streets", "Guardrail: keep it free for staff", "Never charge at night"].map((text, i) => ({ id: String(i), parentId: null, kind: "goal" as const, text, tag: null, status: "active" as const, assumption: false, evidence: [], counter: null, wasSuspected: false, suspectedState: null, heardFrom: 0, inConflict: false })) };
    expect(guardrailsOf(tree)).toEqual(["It must not push traffic onto the neighbors' streets", "Guardrail: keep it free for staff", "Never charge at night"]);
  });

  it("Claude Code uses the Explorer and describe prompts and checks the result", async () => {
    const requests: RunRequest[] = [];
    const reply = (structured: unknown): ProcessRunner => async (req) => {
      requests.push(req);
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "", structured_output: structured }), stderr: "" };
    };
    const opts = { model: "sonnet", simulatedMode: "normal" as const };
    const ideas = await new ClaudeCodeProvider(reply({ ideas: [{ text: "A", type: "digital", lens: "another-industry", lever: "information", answers: 1, mechanism: "a", differs: "d", riskiest: "r?" }, { text: "B", type: "physical", lens: "remove-a-constraint", lever: "decision", answers: 1, mechanism: "b", differs: "d", riskiest: "r?" }, { text: "C", type: "process", lens: "invert-the-problem", lever: "before", answers: 1, mechanism: "c", differs: "d", riskiest: "r?" }] }), "claude", 1000, { PATH: "/bin" }).exploreSolutions(explore, opts);
    expect(ideas).toHaveLength(3);
    const draft = await new ClaudeCodeProvider(reply({ howItSolves: "It frees spaces.", steps: ["a", "b", "c", "d"], guardrail: null, impact: { level: "High", why: "i" }, effort: { level: "Low", why: "e" } }), "claude", 1000, { PATH: "/bin" }).describeSolution(describeIn, opts);
    expect(draft.guardrail).toBeNull();
    expect(requests.map((r) => r.args[r.args.indexOf("--system-prompt") + 1])).toEqual([EXPLORER_SYSTEM_PROMPT, DESCRIBE_SYSTEM_PROMPT]);
    expect(requests[1]!.stdin).toContain("0. It must not push traffic");
  });
});

/** A double whose Explorer and describe answers come from queues. */
class IdeationDouble extends RecordingProvider {
  readonly explorer: (ExplorerIdea[] | ProviderError)[] = [];
  readonly drafts: (SolutionDraft | ProviderError)[] = [];
  constructor() {
    super("ideas");
  }
  override async exploreSolutions(input: ExploreInput, options: ProviderCallOptions): Promise<ExplorerIdea[]> {
    const next = this.explorer.shift();
    if (next instanceof ProviderError) {
      this.exploreCalls.push(input);
      throw next;
    }
    if (next) {
      this.exploreCalls.push(input);
      return next;
    }
    return super.exploreSolutions(input, options);
  }
  override async describeSolution(input: DescribeInput, options: ProviderCallOptions): Promise<SolutionDraft> {
    const next = this.drafts.shift();
    if (next instanceof ProviderError) {
      this.describeCalls.push(input);
      throw next;
    }
    if (next) {
      this.describeCalls.push(input);
      return next;
    }
    return super.describeSolution(input, options);
  }
}

/** A product with a stakeholder idea (step 8), a guardrail goal, and a target opportunity chosen; then the double answers. */
async function setup(withTarget = true) {
  const double = new IdeationDouble();
  const ctx = makeEngine([double]);
  const merge = new MergeEngine(ctx.store, ctx.registry, ctx.settings);
  const priorities = new PrioritizationEngine(ctx.store, merge);
  const ideation = new IdeationEngine(ctx.store, ctx.registry, ctx.settings, merge, priorities);
  const productId = ctx.store.createProduct("Mall").id;
  const mergeAll = async (id: string) => {
    merge.close(id);
    for (const i of (await merge.startReview(id)).items) merge.decide(id, i.cardId, "accepted");
    return merge.finish(id);
  };
  const owner = ctx.engine.createSession(productId, "Owner", "A car park", "A").session.id;
  ctx.engine.next(owner);
  ctx.engine.next(owner);
  ctx.engine.addAnswer(owner, "Agreed", "It must not push traffic onto the neighbors' streets"); // goal → guardrail
  legacyCard(ctx.store, owner, 8, "Any solution in mind?", "Signs to free spaces on each level"); // stakeholder idea, from before CHG-026
  await mergeAll(owner);
  const ana = ctx.engine.createSession(productId, "Ana", "A car park", "B").session.id;
  for (let i = 0; i < 2; i++) ctx.engine.next(ana);
  ctx.engine.addAnswer(ana, "I drove round for ages", "I can't tell if there are free spots.");
  const tree = await mergeAll(ana);
  if (withTarget) priorities.choose(productId, tree.nodes.find((n) => n.kind === "opportunity")!.id, "Felt by users");
  ctx.settings.update({ provider: double.id });
  return { ...ctx, double, merge, priorities, ideation, productId };
}

describe("idea board (CHG-010)", () => {
  it("AC-06: with no target, the board has none (the page sends the PM to prioritization)", async () => {
    const { ideation, productId } = await setup(false);
    expect(ideation.board(productId)).toMatchObject({ target: null, ideas: [] });
    expect(() => ideation.addIdea(productId, { text: "x", type: null })).toThrow(EngineError);
  });

  it("AC-01: the pinned card and the seeds are shown; nothing is chosen", async () => {
    const { ideation, productId } = await setup();
    const board = ideation.board(productId);
    expect(board.target).toMatchObject({ text: "I can't tell if there are free spots.", quotes: ["I drove round for ages"] });
    expect(board.guardrails).toEqual(["It must not push traffic onto the neighbors' streets"]);
    expect(board.ideas.map((i) => [i.text, i.origin, i.chosen, i.type])).toEqual([["Signs to free spaces on each level", "stakeholder", false, null]]);
    expect(ideation.board(productId).ideas).toHaveLength(1); // seeds are added once
  });

  it("AC-03: a type warning when chosen ideas share a type; a fourth choice is refused", async () => {
    const { ideation, productId } = await setup();
    let board = ideation.addIdea(productId, { text: "An app with free spaces", type: "digital", author: "Eva" });
    board = ideation.addIdea(productId, { text: "A live map at the entrance", type: "digital" });
    board = ideation.addIdea(productId, { text: "Staff wave cars to spaces", type: "process" });
    const byText = (t: string) => board.ideas.find((i) => i.text === t)!;
    const [seed, app, map, staff] = ["Signs to free spaces on each level", "An app with free spaces", "A live map at the entrance", "Staff wave cars to spaces"].map(byText);
    ideation.choose(app!.id, true);
    board = ideation.choose(map!.id, true);
    expect(board.typeWarning).toMatch(/More than one chosen idea is digital/);
    ideation.choose(staff!.id, true);
    expect(() => ideation.choose(seed!.id, true)).toThrow(/at most 3/);
    expect(ideation.board(productId).ideas.filter((i) => i.chosen && i.solutionId)).toHaveLength(3);
  });

  it("seeds can be retyped but not edited or deleted; team ideas can be", async () => {
    const { ideation, productId } = await setup();
    const seed = ideation.board(productId).ideas[0]!;
    expect(() => ideation.updateIdea(seed.id, { text: "changed" })).toThrow(EngineError);
    expect(() => ideation.deleteIdea(seed.id)).toThrow(EngineError);
    expect(ideation.updateIdea(seed.id, { type: "physical" }).ideas[0]!.type).toBe("physical");
    const team = ideation.addIdea(productId, { text: "An app", type: "digital" }).ideas[1]!;
    expect(ideation.updateIdea(team.id, { text: "A better app" }).ideas[1]!.text).toBe("A better app");
    expect(ideation.deleteIdea(team.id).ideas).toHaveLength(1);
  });

  it("AC-02: the Explorer's input holds the target and guardrails, never any idea; its ideas are added", async () => {
    const { ideation, productId, double } = await setup();
    ideation.addIdea(productId, { text: "TEAM-IDEA", type: "digital" });
    const board = await ideation.explore(productId);
    const input = double.exploreCalls.at(-1)!;
    expect(input).toEqual({ opportunity: "I can't tell if there are free spots.", quotes: ["I drove round for ages"], goals: [], guardrails: ["It must not push traffic onto the neighbors' streets"] });
    expect(JSON.stringify(input)).not.toMatch(/TEAM-IDEA|Signs to free spaces/);
    expect(board.ideas.filter((i) => i.origin === "explorer").map((i) => i.lens)).toEqual(["another-industry", "remove-a-constraint", "invert-the-problem"]);
  });

  it("an Explorer failure twice is shown, and the board keeps working", async () => {
    const { ideation, productId, double } = await setup();
    double.explorer.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "bad"));
    const board = await ideation.explore(productId);
    expect(board.explorerError).toBe("bad");
    expect(board.ideas.filter((i) => i.origin === "explorer")).toEqual([]);
  });
});

describe("solutions (CHG-010)", () => {
  async function chosen() {
    const ctx = await setup();
    const board = ctx.ideation.addIdea(ctx.productId, { text: "Let drivers park on the side streets when it is full", type: "process" });
    const idea = board.ideas.find((i) => i.origin === "team")!;
    const solutionId = ctx.ideation.choose(idea.id, true).ideas.find((i) => i.id === idea.id)!.solutionId!;
    return { ...ctx, solutionId };
  }

  it("AC-04, AC-05, AC-09: the first open drafts how it solves, the story map and the warning, from this solution only", async () => {
    const ctx = await chosen();
    ctx.ideation.addIdea(ctx.productId, { text: "OTHER-IDEA", type: "digital" });
    ctx.double.drafts.push({ howItSolves: "Drivers find a space nearby.", steps: ["Arrive", "See it is full", "Park outside", "Walk in"], guardrail: { index: 0, why: "Cars would fill the side streets." }, impact: { level: "High", why: "i" }, effort: { level: "Low", why: "e" } });
    const s = await ctx.ideation.solution(ctx.solutionId);
    expect(s).toMatchObject({ howItSolves: "Drivers find a space nearby.", howSuggested: true });
    expect(s.steps.map((x) => [x.text, x.suggested])).toEqual([["Arrive", true], ["See it is full", true], ["Park outside", true], ["Walk in", true]]);
    expect(s.guardrailWarning).toBe("May break the guardrail “It must not push traffic onto the neighbors' streets”: Cars would fill the side streets.");
    const input = ctx.double.describeCalls.at(-1)!;
    expect(input.solution.text).toBe("Let drivers park on the side streets when it is full");
    expect(JSON.stringify(input)).not.toMatch(/OTHER-IDEA|Signs to free spaces/);
    await ctx.ideation.solution(ctx.solutionId);
    expect(ctx.double.describeCalls).toHaveLength(1); // drafted once
  });

  it("AC-07, AC-08: edits clear 'suggested'; Draft again leaves them; steps are added, reordered and deleted", async () => {
    const ctx = await chosen();
    let s = await ctx.ideation.solution(ctx.solutionId);
    s = ctx.ideation.editHow(ctx.solutionId, "My own words");
    expect(s).toMatchObject({ howItSolves: "My own words", howSuggested: false });
    s = ctx.ideation.editStep(s.steps[1]!.id, "Edited step");
    s = ctx.ideation.addStep(ctx.solutionId, "My extra step");
    s = ctx.ideation.reorderSteps(ctx.solutionId, [...s.steps.map((x) => x.id)].reverse());
    expect(s.steps[0]!.text).toBe("My extra step");
    s = ctx.ideation.deleteStep(s.steps.find((x) => x.text === "s4")!.id);
    ctx.double.drafts.push({ howItSolves: "New draft", steps: ["n1", "n2", "n3", "n4"], guardrail: null, impact: { level: "Medium", why: "i2" }, effort: { level: "High", why: "e2" } });
    s = await ctx.ideation.draftAgain(ctx.solutionId);
    expect(s.howItSolves).toBe("My own words");
    expect(s.steps.map((x) => [x.text, x.suggested])).toEqual([["n1", true], ["n2", true], ["n3", true], ["n4", true], ["My extra step", false], ["Edited step", false]]);
    expect(() => ctx.ideation.reorderSteps(ctx.solutionId, ["nope"])).toThrow(EngineError);
  });

  it("AC-10: an invalid draft twice shows Retry information and invents nothing", async () => {
    const ctx = await chosen();
    ctx.double.drafts.push(new ProviderError("invalid-output", "bad"), new ProviderError("invalid-output", "bad"));
    const s = await ctx.ideation.solution(ctx.solutionId);
    expect(s).toMatchObject({ howItSolves: "", steps: [], guardrailWarning: null, draftError: "bad" });
    const again = await ctx.ideation.draftAgain(ctx.solutionId);
    expect(again.draftError).toBeNull();
    expect(again.steps).toHaveLength(4);
  });
});

describe("migration 11 (CHG-010)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function v10(path: string) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    mkdirSync(join(path, ".."), { recursive: true });
    const raw = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 10)) raw.exec(m.sql);
    raw.exec("PRAGMA user_version = 10;");
    return raw;
  }
  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "dc-m11-"));
    dirs.push(dir);
    return join(dir, "data", "discovery.db");
  }
  it("upgrades a v10 database", () => {
    const path = tempPath();
    v10(path).close();
    const store = new Store(openDb(path));
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.at(-1)!.version);
    store.db.close();
  });
  it("AC-11: migration 11 failing partway leaves the database unchanged", () => {
    const path = tempPath();
    const raw = v10(path);
    expect(() => migrate(raw, [{ version: 11, sql: `${MIGRATIONS[10]!.sql}\nINSERT INTO no_such_table VALUES (1);` }])).toThrow();
    expect(schemaVersion(raw)).toBe(10);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('ideas', 'solutions', 'story_steps')").all()).toEqual([]);
    raw.close();
  });
});
