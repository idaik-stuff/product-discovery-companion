// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, SessionView, TestingPage } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { IntentPageView } from "../../src/web/pages/Intent.tsx";
import { TestsPage } from "../../src/web/pages/Tests.tsx";

/** CHG-014 on screen. Test names carry the spec's AC ids. */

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

/** A target, one chosen solution with a Supported test-first assumption; unless asked not to, it goes forward. */
async function product(goForward = true): Promise<{ productId: string; testId: string }> {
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
  await call("POST", `/api/tests/${testId}/learn`, { n: 8, m: 10, learning: "They trusted it", verdict: "supported", decision: "continue" });
  if (goForward) {
    await call("POST", `/api/products/${p.id}/solution-decisions`, { solutionId, reason: "It held up" });
    // CHG-046: the current decision's intent is C5's intent.md; these tests keep a document made before it.
    await call("POST", `/api/products/${p.id}/intent`);
  }
  return { productId: p.id, testId };
}

describe("intent document screen (CHG-014)", () => {
  it("AC-02: with no solution going forward, the page says so and links to testing", async () => {
    const { productId } = await product(false);
    render(<IntentPageView productId={productId} />);
    expect((await screen.findByRole("status")).textContent).toContain("Choose the solution that goes forward");
    expect(screen.getByRole("link", { name: "Go to testing →" }).getAttribute("href")).toBe(`#/products/${productId}/tests`);
  });

  it("AC-01 (CHG-046: Ready to build opens C5): a document made before CHG-046 shows nine suggested sections with their facts", async () => {
    const { productId } = await product();
    render(<TestsPage productId={productId} />);
    expect((await screen.findByRole("link", { name: "Ready to build →" })).getAttribute("href")).toBe(`#/products/${productId}/mvp`);
    cleanup();
    render(<IntentPageView productId={productId} />);
    expect(await screen.findByRole("heading", { level: 1, name: "A live map at the entrance" })).toBeTruthy();
    const problem = await screen.findByRole("region", { name: "Problem" });
    expect(within(problem).getByText("suggested")).toBeTruthy();
    expect(within(problem).getByText(/Facts used/)).toBeTruthy();
    expect(screen.getAllByRole("region").filter((r) => r.className === "intent-section")).toHaveLength(9);
  });

  it("AC-07, AC-09: editing a section saves it as edited; a changed verdict shows the notice and Draft again", async () => {
    const { productId, testId } = await product();
    render(<IntentPageView productId={productId} />);
    const problem = await screen.findByRole("region", { name: "Problem" });
    await userEvent.click(within(problem).getByRole("button", { name: "Edit" }));
    const box = within(problem).getByLabelText("Problem text");
    await userEvent.clear(box);
    await userEvent.type(box, "Drivers waste time looking for a space.");
    await userEvent.click(within(problem).getByRole("button", { name: "Save" }));
    expect(await within(problem).findByText("Drivers waste time looking for a space.")).toBeTruthy();
    expect(within(problem).queryByText("suggested")).toBeNull();
    cleanup();
    await call("PUT", `/api/tests/${testId}/verdict`, { verdict: "inconclusive" });
    render(<IntentPageView productId={productId} />);
    const notice = await screen.findByRole("status", { name: "Evidence changed" });
    expect(notice.textContent).toContain("verdict inconclusive");
    await userEvent.click(within(notice).getByRole("button", { name: "Draft again" }));
    expect(await screen.findByText("Drivers waste time looking for a space.")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Evidence changed" })).toBeNull();
  });

  it("AC-11: Download .md saves the document as Markdown", async () => {
    const { productId } = await product();
    const blobs: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), "blob:x"), revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<IntentPageView productId={productId} />);
    await screen.findByRole("region", { name: "Problem" });
    await userEvent.click(screen.getByRole("button", { name: "Download .md" }));
    await vi.waitFor(() => expect(click).toHaveBeenCalled());
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blobs[0]!);
    });
    expect(text.startsWith("# A live map at the entrance\n")).toBe(true);
    expect(text).toContain("## Sources");
    click.mockRestore();
  });
});
