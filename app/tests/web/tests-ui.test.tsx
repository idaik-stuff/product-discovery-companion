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

/** CHG-013b on screen. Test names carry the spec's AC ids. */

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

/** A target, one chosen solution, and one test-first assumption. */
async function product(): Promise<{ productId: string; solutionId: string; assumptionId: string }> {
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
  return { productId: p.id, solutionId, assumptionId };
}

async function fillCard(form: HTMLElement, { n, m }: { n: string; m: string }) {
  await userEvent.type(within(form).getByLabelText("What we will do"), "Show the map to drivers at the entrance");
  await userEvent.type(within(form).getByLabelText("With whom (who and how many)"), "10 drivers");
  await userEvent.type(within(form).getByLabelText("We are right if…"), "At least 6 of 10 use the map");
  if (n) await userEvent.type(within(form).getByLabelText("N"), n);
  if (m) await userEvent.type(within(form).getByLabelText("M"), m);
}

describe("testing screen (CHG-013b)", () => {
  it("AC-01, AC-02: the assumption shows No test yet; a card without M is refused, naming it; a full one is saved", async () => {
    const { productId } = await product();
    render(<TestsPage productId={productId} />);
    const section = await screen.findByRole("region", { name: "Drivers trust a live map" });
    expect(within(section).getByText("No test yet")).toBeTruthy();
    const form = within(section).getByRole("form", { name: "New test for “Drivers trust a live map”" });
    await fillCard(form, { n: "6", m: "" });
    await userEvent.click(within(form).getByRole("button", { name: "Save test" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/needs M/);
    await userEvent.type(within(form).getByLabelText("M"), "10");
    await userEvent.click(within(form).getByRole("button", { name: "Save test" }));
    expect(await within(section).findByRole("article", { name: "Prototype test test" })).toBeTruthy();
    expect(within(section).getAllByText("Planned").length).toBeGreaterThan(0);
  });

  it("AC-06: the Guide is hidden until asked; Use fills a Planned card marked suggested", async () => {
    const { productId } = await product();
    render(<TestsPage productId={productId} />);
    const section = await screen.findByRole("region", { name: "Drivers trust a live map" });
    expect(within(section).queryByRole("complementary", { name: "Guide test ideas" })).toBeNull();
    await userEvent.click(within(section).getByRole("button", { name: "Show the Guide's test ideas" }));
    const panel = await within(section).findByRole("complementary", { name: "Guide test ideas" });
    const first = await within(panel).findByRole("listitem", { name: "Idea 1" });
    await userEvent.click(within(first).getByRole("button", { name: "Use" }));
    const article = await within(section).findByRole("article", { name: "Prototype test test" });
    expect(within(article).getByText("suggested")).toBeTruthy();
  });

  it("AC-03, AC-07: Start locks the criterion; 7 of 10 preselects Supported; another verdict shows it differs", async () => {
    const { productId, assumptionId } = await product();
    await call("POST", `/api/assumptions/${assumptionId}/tests`, { type: "survey", plan: "Ask about the last visit", participants: "10 drivers", criterion: { text: "At least 6 of 10", n: 6, m: 10 } });
    render(<TestsPage productId={productId} />);
    const article = await screen.findByRole("article", { name: "One-question survey test" });
    await userEvent.click(within(article).getByRole("button", { name: "Start test" }));
    await userEvent.click(await within(article).findByRole("button", { name: "Edit" }));
    expect((within(article).getByLabelText("N") as HTMLInputElement).closest("fieldset")!.disabled).toBe(true);
    await userEvent.click(within(article).getByRole("button", { name: "Cancel" }));
    const learn = within(article).getByRole("form", { name: "What we learned" });
    await userEvent.type(within(learn).getByLabelText("Result N"), "7");
    await userEvent.type(within(learn).getByLabelText("Result M"), "10");
    expect(within(learn).getByRole("status").textContent).toBe("criterion met");
    expect((within(learn).getByLabelText("Supported") as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(learn).getByLabelText("Inconclusive"));
    expect(within(learn).getByText("Verdict differs from the criterion.")).toBeTruthy();
    await userEvent.type(within(learn).getByLabelText("What we learned"), "Most used it, some were unsure");
    await userEvent.click(within(learn).getByRole("button", { name: "Save what we learned" }));
    const learned = await within(article).findByLabelText("Learned");
    expect(within(learned).getByText(/Result: 7 of 10/)).toBeTruthy();
    expect(within(learned).getByText("verdict differs from the criterion")).toBeTruthy();
  });

  it("AC-10: choosing a solution with an open assumption warns and still records the choice", async () => {
    const { productId } = await product();
    render(<TestsPage productId={productId} />);
    const compare = await screen.findByRole("region", { name: "Compare" });
    expect(within(compare).getByText("open: 1")).toBeTruthy();
    const form = within(compare).getByRole("form", { name: "Choose the solution that goes forward" });
    await userEvent.click(within(form).getByLabelText("A live map at the entrance"));
    await userEvent.type(within(form).getByLabelText("Why"), "Strongest signal so far");
    await userEvent.click(within(form).getByRole("button", { name: "Choose" }));
    expect((await within(compare).findByRole("status")).textContent).toContain("still open: “Drivers trust a live map”");
    expect(within(compare).getByLabelText("Going forward").textContent).toContain("A live map at the entrance");
  });

  it("the map shows the verdict; the tree shows the test and Going forward (AC-15)", async () => {
    const { productId, assumptionId, solutionId } = await product();
    const page = await call<TestingPage>("POST", `/api/assumptions/${assumptionId}/tests`, { type: "survey", plan: "Ask", participants: "10 drivers", criterion: { text: "At least 6 of 10", n: 6, m: 10 } });
    const testId = page.items[0]!.tests[0]!.id;
    await call("POST", `/api/tests/${testId}/start`);
    await call("POST", `/api/tests/${testId}/learn`, { n: 8, m: 10, learning: "They trusted it", verdict: "supported", decision: "continue" });
    await call("POST", `/api/products/${productId}/solution-decisions`, { solutionId, reason: "Held up" });
    render(<MapPage productId={productId} />);
    expect(await screen.findByText("tested: supported")).toBeTruthy();
    expect(screen.getByText(/consider moving it to Some evidence/)).toBeTruthy();
    cleanup();
    render(<ProductTreePage productId={productId} />);
    const test = await screen.findByRole("listitem", { name: "Test: One-question survey" });
    expect(within(test).getByText("Supported")).toBeTruthy();
    expect(within(test).getByText("8 of 10")).toBeTruthy();
    expect(screen.getByText("Going forward")).toBeTruthy();
    await waitFor(() => expect(within(test).getByRole("link", { name: "One-question survey" }).getAttribute("href")).toBe(`#/products/${productId}/tests/${solutionId}`));
  });
});
