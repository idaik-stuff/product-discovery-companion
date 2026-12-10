// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, SessionView, TestingPage } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { MapPage } from "../../src/web/pages/Map.tsx";
import { ProductTreePage } from "../../src/web/pages/ProductTree.tsx";
import { TestsPage } from "../../src/web/pages/Tests.tsx";

/** CHG-015a on screen. Test names carry the spec's AC ids. */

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

async function fillResult(n: string, m: string) {
  const form = await screen.findByRole("form", { name: "What we learned" });
  await userEvent.type(within(form).getByLabelText("Result N"), n);
  await userEvent.type(within(form).getByLabelText("Result M"), m);
  await userEvent.type(within(form).getByLabelText("What we learned"), "Seen at the entrance");
  return form;
}

describe("closing the loop on screen (CHG-015a)", () => {
  it("AC-02, AC-03, AC-06: a refuted result preselects Drop; saving drops the solution, shows the way back to ideation; Restore undoes it", async () => {
    const { productId } = await product();
    render(<TestsPage productId={productId} />);
    const form = await fillResult("2", "10");
    expect((within(form).getByLabelText(/^Drop:/) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(form).getByRole("button", { name: "Save what we learned" }));
    const compare = await screen.findByRole("region", { name: "Compare" });
    const column = await within(compare).findByLabelText("Compare A live map at the entrance");
    expect(within(column).getByText("Dropped")).toBeTruthy();
    expect((within(compare).getByRole("radio", { name: /A live map at the entrance/ }) as HTMLInputElement).disabled).toBe(true);
    expect(within(compare).getByRole("link", { name: "Back to ideation, same opportunity →" }).getAttribute("href")).toBe(`#/products/${productId}/ideate`);
    await userEvent.click(within(column).getByRole("button", { name: "Restore" }));
    expect(await within(compare).findByText("Compare")).toBeTruthy();
    expect(within(compare).queryByText("Dropped")).toBeNull();
    expect(within(compare).queryByLabelText("None survived")).toBeNull();
  });

  it("AC-04: a Supported result with Continue offers Move to Some evidence; the map moves only after the click", async () => {
    const { productId, testId } = await product();
    await call("POST", `/api/tests/${testId}/learn`, { n: 8, m: 10, learning: "They trusted it", verdict: "supported", decision: "continue" });
    render(<TestsPage productId={productId} />);
    await userEvent.click(await screen.findByRole("button", { name: "Move to Some evidence" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Move to Some evidence" })).toBeNull());
    cleanup();
    render(<MapPage productId={productId} />);
    const quadrant = await screen.findByRole("region", { name: "Important, some evidence" });
    expect(within(quadrant).getByText("Drivers trust a live map")).toBeTruthy();
  });

  it("AC-07: a result that questions the opportunity links back to prioritization and shows in the tree's review notice", async () => {
    const { productId } = await product();
    render(<TestsPage productId={productId} />);
    const form = await fillResult("3", "10");
    await userEvent.click(within(form).getByLabelText(/^Adjust:/));
    await userEvent.click(within(form).getByLabelText("This result questions the opportunity itself"));
    await userEvent.type(within(form).getByLabelText("Why it questions the opportunity"), "Drivers find spaces fine on weekdays");
    await userEvent.click(within(form).getByRole("button", { name: "Save what we learned" }));
    const notice = await screen.findByRole("status", { name: "Opportunity questioned" });
    expect(notice.textContent).toContain("Drivers find spaces fine on weekdays");
    expect(within(notice).getByRole("link", { name: "Back to prioritization →" }).getAttribute("href")).toBe(`#/products/${productId}/prioritize`);
    expect(screen.getByRole("link", { name: "Adjust the solution →" })).toBeTruthy();
    cleanup();
    render(<ProductTreePage productId={productId} />);
    expect((await screen.findByRole("status", { name: "Review the decision" })).textContent).toContain("questions this opportunity: Drivers find spaces fine on weekdays");
  });

  it("AC-01: without a decision the learning card is refused and the reason is named", async () => {
    const { testId } = await product();
    const res = await app.inject({ method: "POST", url: `/api/tests/${testId}/learn`, payload: { n: 2, m: 10, learning: "x", verdict: "refuted" } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Choose what you will do: continue, adjust or drop" });
  });
});
