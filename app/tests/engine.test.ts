import { describe, expect, it } from "vitest";
import { EngineError } from "../src/server/engine/session-engine.ts";
import { RecordingProvider, makeEngine } from "./helpers.ts";
import { withoutBoard } from "./helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

const TRIGGER = "Design a parking solution";

function startA() {
  const ctx = makeEngine();
  const product = ctx.store.createProduct("Mall parking");
  const view = ctx.engine.createSession(product.id, "Mall owner", TRIGGER, "A");
  return { ...ctx, product, sessionId: view.session.id, view };
}

describe("session engine", () => {
  it("AC-02 / CHG-006a AC-01: entry block A opens step 0 and generates a paragraph and three to six options", async () => {
    const { engine, sessionId, view } = startA();
    expect(view.currentStep).toBe(0);
    expect(view.steps[0]!.status).toBe("current");
    const withSuggestions = await engine.ensureSuggestions(sessionId);
    expect(withSuggestions.steps[0]!.say).toEqual(expect.any(String));
    expect(withSuggestions.steps[0]!.suggestions!.length).toBeGreaterThanOrEqual(3);
    expect(withSuggestions.steps[0]!.suggestions!.length).toBeLessThanOrEqual(6);
    expect(withSuggestions.cards).toEqual([]);
  });

  it("AC-03 / CHG-029: entry block B opens at Persona (stored 15) with every earlier step skipped", () => {
    const { engine, store } = makeEngine();
    const product = store.createProduct("Mall parking");
    const view = engine.createSession(product.id, "Weekend shopper", TRIGGER, "B");
    expect(view.currentStep).toBe(15);
    expect(view.steps.slice(0, 15).every((s) => s.status === "skipped")).toBe(true);
    expect(view.steps[15]!.status).toBe("current");
  });

  it("AC-04: shortlist moves through asking now, next and answered; one card per answer", async () => {
    const { engine, sessionId } = startA();
    const v0 = await engine.ensureSuggestions(sessionId);
    // Step 0 is question/fallback pairs and a closing question: tick a question (0) and the closing one (4).
    // CHG-044: round 1 is one choice, so the second answer goes to the closing question.
    const [s0, , , , s4] = v0.steps[0]!.suggestions!;
    engine.toggleTick(sessionId, 0);
    let v = engine.toggleTick(sessionId, 4);
    expect(v.steps[0]!.suggestions!.map((s) => s.state)).toEqual(["asking", "idle", "idle", "idle", "ticked"]);

    v = engine.addAnswer(sessionId, "A physical car park next to the mall");
    expect(v.cards).toHaveLength(1);
    expect(v.cards[0]).toMatchObject({ step: 0, asked: s0!.text, answer: "A physical car park next to the mall", source: "suggestion" });
    expect(v.steps[0]!.suggestions!.map((s) => s.state)).toEqual(["answered", "idle", "idle", "idle", "asking"]);

    v = engine.addAnswer(sessionId, "A business case");
    expect(v.cards.map((c) => c.asked)).toEqual([s0!.text, s4!.text]);
    expect(v.steps[0]!.suggestions!.map((s) => s.state)).toEqual(["answered", "idle", "idle", "idle", "answered"]);
  });

  it("a card on one option of a question/fallback group takes the rest of the group off the shortlist", async () => {
    const { engine, sessionId } = startA();
    await engine.ensureSuggestions(sessionId);
    engine.toggleTick(sessionId, 0);
    engine.toggleTick(sessionId, 1); // its fallback, waiting as "next"
    const v = engine.addAnswer(sessionId, "Both");
    expect(v.steps[0]!.suggestions!.map((s) => s.state)).toEqual(["answered", "idle", "idle", "idle", "idle"]);
    expect(() => engine.toggleTick(sessionId, 1)).toThrow(expect.objectContaining({ status: 409 }));
    // CHG-044: round 1 is one choice: the other pair is not used now; the closing question stays open.
    expect(() => engine.toggleTick(sessionId, 3)).toThrow(expect.objectContaining({ status: 409 }));
    expect(engine.toggleTick(sessionId, 4).steps[0]!.suggestions![4]!.state).toBe("asking");
  });

  it("AC-05: an own question is used as asked and deselects the ticked ones", async () => {
    const { engine, sessionId } = startA();
    await engine.ensureSuggestions(sessionId);
    engine.toggleTick(sessionId, 0);
    engine.toggleTick(sessionId, 2);
    const v = engine.addAnswer(sessionId, "Both, really", "Physical, digital or both?");
    expect(v.cards[0]).toMatchObject({ asked: "Physical, digital or both?", answer: "Both, really", source: "own" });
    expect(v.steps[0]!.suggestions!.every((s) => s.state === "idle")).toBe(true);
  });

  it("rejects an answer with no question and an empty answer", async () => {
    const { engine, sessionId } = startA();
    await engine.ensureSuggestions(sessionId);
    expect(() => engine.addAnswer(sessionId, "something")).toThrow(EngineError);
    engine.toggleTick(sessionId, 0);
    expect(() => engine.addAnswer(sessionId, "   ")).toThrow(EngineError);
  });

  it("AC-06: suggestions are generated once per step and stay fixed (R2)", async () => {
    const recorder = new RecordingProvider();
    const { engine, store, settings } = makeEngine([recorder]);
    settings.update({ provider: "recording" });
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    const first = await engine.ensureSuggestions(id);
    await Promise.all([engine.ensureSuggestions(id), engine.ensureSuggestions(id)]);
    engine.next(id);
    engine.previous(id);
    const again = await engine.ensureSuggestions(id);
    expect(again.steps[0]!.suggestions!.map((s) => s.text)).toEqual(first.steps[0]!.suggestions!.map((s) => s.text));
    expect(recorder.calls.filter((c) => c.input.step.id === 0)).toHaveLength(1);
  });

  it("AC-07: Next and Skip move on without creating cards (R1); unasked ticks are dropped (R5)", async () => {
    const { engine, sessionId } = startA();
    await engine.ensureSuggestions(sessionId);
    engine.toggleTick(sessionId, 1);
    let v = engine.next(sessionId);
    expect(v.currentStep).toBe(1);
    expect(v.steps[0]!.status).toBe("done");
    expect(v.steps[0]!.suggestions!.every((s) => s.state === "idle")).toBe(true);
    v = engine.skip(sessionId);
    expect(v.currentStep).toBe(2);
    expect(v.steps[1]!.status).toBe("skipped");
    expect(v.cards).toEqual([]);
  });

  it("AC-08 / CHG-029: Block A ends at Segments and target (stored 10); Next from it enters Block B with its notice", () => {
    const { engine, sessionId } = startA();
    let v = engine.view(sessionId);
    for (let i = 0; i < 7; i++) {
      v = engine.next(sessionId);
      expect(v.notice).toBeNull();
    }
    expect(v.currentStep).toBe(10);
    v = engine.next(sessionId);
    expect(v.currentStep).toBe(15);
    expect(v.notice).toBe("entered-block-b");
    // Previous comes back to Segments and target, past the retired steps.
    expect(engine.previous(sessionId).currentStep).toBe(10);
  });

  it("finishes after Prioritize (CHG-029, stored 18) and can go back to it", () => {
    const { engine, store } = makeEngine();
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Shopper", TRIGGER, "B").session.id;
    engine.next(id);
    engine.next(id);
    engine.next(id);
    let v = engine.next(id);
    expect(v.currentStep).toBe(19);
    expect(() => engine.addAnswer(id, "x", "y")).toThrow(EngineError);
    v = engine.previous(id);
    expect(v.currentStep).toBe(18);
    expect(v.steps[18]!.status).toBe("current");
  });

  it("Previous keeps a step with cards as done and one without as pending", () => {
    const { engine, sessionId } = startA();
    engine.addAnswer(sessionId, "answer", "own question");
    engine.next(sessionId);
    let v = engine.previous(sessionId);
    expect(v.currentStep).toBe(0);
    expect(v.steps[1]!.status).toBe("pending");
    engine.addAnswer(sessionId, "second", "another question");
    engine.next(sessionId);
    engine.next(sessionId);
    v = engine.previous(sessionId);
    expect(v.steps[0]!.status).toBe("done");
  });

  it("AC-13: the provider receives only the current session's trigger and answers (R4)", async () => {
    const recorder = new RecordingProvider();
    const { engine, store, settings } = makeEngine([recorder]);
    settings.update({ provider: "recording", apiKey: "sk-test-1234567890-secret" });
    const p1 = store.createProduct("Mall parking");
    const p2 = store.createProduct("Hospital app");
    const other = engine.createSession(p2.id, "Nurse", "Design a ward app", "B").session.id;
    engine.addAnswer(other, "OTHER-SESSION-ANSWER", "OTHER-SESSION-QUESTION");
    const id = engine.createSession(p1.id, "Mall owner", TRIGGER, "A").session.id;
    engine.addAnswer(id, "A car park next to the mall", "Physical or digital?");
    engine.next(id);
    await engine.ensureSuggestions(id);
    await engine.settle();

    const call = recorder.calls.filter((c) => c.input.step.id === 1).at(-1)!;
    expect(call.input).toEqual({
      trigger: TRIGGER,
      block: "A",
      step: { id: 1, name: "Mission and vision", purpose: expect.any(String) },
      previous: [
        { step: 0, stepName: "Clarify the request", asked: "Physical or digital?", answer: "A car park next to the mall", kind: "question" },
      ],
      language: "en",
    });
    const serialized = JSON.stringify(call);
    expect(serialized).not.toContain("OTHER-SESSION");
    expect(serialized).not.toContain("Hospital");
    expect(serialized).not.toContain("sk-test-1234567890-secret");
    expect(serialized).not.toContain(id);
  });

  it("AC-14: a second provider registered in settings is used with no change to engine code", async () => {
    const double = new RecordingProvider("test-double");
    const { engine, store, settings } = makeEngine([double]);
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    settings.update({ provider: "test-double", model: "m2" });
    const v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.suggestions!.map((s) => s.text)).toEqual(["test-double q1 step 0", "test-double q2 step 0", "test-double q3 step 0"]);
    expect(double.calls[0]!.options.model).toBe("m2");
  });

  it("CHG-005 AC-03, AC-07: the hypothesis comes after the three questions, can be ticked, and its card keeps the person's answer", async () => {
    const recorder = new RecordingProvider("rec", true);
    const { engine, store, settings } = makeEngine([recorder]);
    settings.update({ provider: "rec" });
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    let v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.suggestions!.map((s) => [s.index, s.kind])).toEqual([
      [0, "question"],
      [1, "question"],
      [2, "question"],
      [3, "hypothesis"],
    ]);
    engine.toggleTick(id, 3);
    v = engine.addAnswer(id, "No, it's for the staff car park");
    expect(v.cards[0]).toMatchObject({ asked: "rec h step 0", answer: "No, it's for the staff car park", source: "suggestion" });
    expect(v.steps[0]!.suggestions![3]!.state).toBe("answered");
  });

  it("CHG-005 AC-04b: without a hypothesis only the three questions are stored", async () => {
    const recorder = new RecordingProvider("plain");
    const { engine, store, settings } = makeEngine([recorder]);
    settings.update({ provider: "plain" });
    const id = engine.createSession(store.createProduct("P").id, "Owner", TRIGGER, "A").session.id;
    const v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.suggestions!.map((s) => s.kind)).toEqual(["question", "question", "question"]);
  });

  it("logs provider call metadata without session content", async () => {
    const logs: unknown[] = [];
    const { engine, store } = makeEngine([], { onProviderCall: (l) => logs.push(l) });
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    await engine.ensureSuggestions(id);
    await engine.settle();
    expect(logs).toContainEqual({ provider: "simulated", model: "default", step: 0, purpose: "current", durationMs: expect.any(Number), outcome: "ok" });
    expect(JSON.stringify(logs)).not.toContain("Design a parking");
  });

  it("times out a slow provider with a timeout error", async () => {
    const slow = new RecordingProvider("slow");
    slow.suggest = () => new Promise(() => {});
    const { engine, store, settings } = makeEngine([slow], { timeoutMs: 20 });
    settings.update({ provider: "slow" });
    const product = store.createProduct("P");
    const id = engine.createSession(product.id, "Owner", TRIGGER, "A").session.id;
    const v = await engine.ensureSuggestions(id);
    expect(v.steps[0]!.suggestions).toBeNull();
    expect(v.steps[0]!.error?.code).toBe("timeout");
  });
});
