// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, SessionView, TestingPage } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { ProductPage } from "../../src/web/pages/Products.tsx";
import { ProductTreePage } from "../../src/web/pages/ProductTree.tsx";
import { TestsPage } from "../../src/web/pages/Tests.tsx";

/** CHG-015b on screen. Test names carry the spec's AC ids. */

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const res = await app.inject({
      method: (init.method ?? "GET") as "GET",
      url,
      headers: init.headers as Record<string, string>,
      ...(typeof init.body === "string" ? { payload: init.body } : {}),
    });
    return new Response(res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
  });
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await app.close();
});

async function call<T = SessionView>(method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: object): Promise<T> {
  return (await app.inject({ method, url, ...(payload ? { payload } : {}) })).json() as T;
}

async function mergeAll(id: string) {
  await call("POST", `/api/sessions/${id}/close`);
  const review = await call<{ items: { cardId: string }[] }>("POST", `/api/sessions/${id}/merge`);
  for (const i of review.items) await call("PATCH", `/api/sessions/${id}/merge/items/${i.cardId}`, { decision: "accepted" });
  await call("POST", `/api/sessions/${id}/merge/finish`);
}

/** A target and one chosen solution with one test-first assumption whose test is running. */
async function product(): Promise<{ productId: string; testId: string }> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const ana = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "T", entryBlock: "B" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${ana}/next`);
  await call("POST", `/api/sessions/${ana}/answers`, { answer: "I drove round for ages", ownQuestion: "I can't tell if there are free spots." });
  await mergeAll(ana);
  const level = await call<{ rows: { nodeId: string }[] }>("GET", `/api/products/${p.id}/prioritization?parent=none`);
  await call("POST", `/api/products/${p.id}/decisions`, { nodeId: level.rows[0]!.nodeId, reason: "Felt by users" });
  let board = await call<IdeationBoard>("POST", `/api/products/${p.id}/ideas`, { text: "A live map at the entrance", type: "digital" });
  const idea = board.ideas.find((i) => i.origin === "team")!;
  board = await call<IdeationBoard>("PATCH", `/api/ideas/${idea.id}`, { chosen: true });
  const solutionId = board.ideas.find((i) => i.id === idea.id)!.solutionId!;
  const assumptionId = (
    await call<{ addedId: string }>("POST", `/api/products/${p.id}/assumptions`, { solutionId, text: "Drivers trust a live map", category: "desirability", origin: "team", exercise: "check" })
  ).addedId;
  await call("PUT", `/api/assumptions/${assumptionId}/position`, { importance: "high", evidence: "little" });
  await call("PUT", `/api/assumptions/${assumptionId}/test-first`, { testFirst: true });
  const page = await call<TestingPage>("POST", `/api/assumptions/${assumptionId}/tests`, { type: "survey", plan: "Ask", participants: "10 drivers", criterion: { text: "At least 6 of 10 used it", n: 6, m: 10 } });
  const testId = page.items[0]!.tests[0]!.id;
  await call("POST", `/api/tests/${testId}/start`);
  return { productId: p.id, testId };
}


describe("pains from tests into the tree, on screen (CHG-015b)", () => {
  it("AC-09, AC-10: a learned card adds what one person said as a test session; after the merge it is marked from a test", async () => {
    const { productId, testId } = await product();
    await call("POST", `/api/tests/${testId}/learn`, { n: 8, m: 10, learning: "They trusted it", verdict: "supported", decision: "continue" });
    window.location.hash = "";
    render(<TestsPage productId={productId} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add what people said to the tree" }));
    const form = screen.getByRole("form", { name: "Add what people said to the tree" });
    await userEvent.click(within(form).getByRole("button", { name: "Add and review the merge" }));
    expect((await within(form).findByRole("alert")).textContent).toBe("Say who said it");
    await userEvent.type(within(form).getByLabelText("Who said it"), "Driver 3");
    await userEvent.type(within(form).getByLabelText("Their exact words 1"), "I always get lost looking for the lift");
    await userEvent.type(within(form).getByLabelText("Opportunity 1"), "I can't find the lift from my level");
    await userEvent.click(within(form).getByRole("button", { name: "Add and review the merge" }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/sessions\/[^/]+\/merge$/));
    const sessionId = window.location.hash.split("/")[2]!;
    cleanup();

    render(<ProductPage productId={productId} />);
    const row = (await screen.findByText(/Driver 3/)).closest("li")!;
    expect(within(row).getByText("from a test")).toBeTruthy();
    expect(within(row).getByText("Waiting for merge")).toBeTruthy();
    cleanup();

    const review = await call<{ items: { cardId: string }[] }>("POST", `/api/sessions/${sessionId}/merge`);
    for (const i of review.items) await call("PATCH", `/api/sessions/${sessionId}/merge/items/${i.cardId}`, { decision: "accepted" });
    await call("POST", `/api/sessions/${sessionId}/merge/finish`);
    render(<ProductTreePage productId={productId} />);
    await userEvent.click(await screen.findByRole("button", { name: "Full" }));
    const node = await screen.findByRole("listitem", { name: "I can't find the lift from my level" });
    expect(within(node).getByText("from a test")).toBeTruthy();
    expect(within(node).getByText(/0 of 1 users/)).toBeTruthy();
  });
});
