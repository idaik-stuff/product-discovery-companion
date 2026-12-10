// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductProgress, SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { ProductPage } from "../../src/web/pages/Products.tsx";
import { MergeReviewPage } from "../../src/web/pages/MergeReview.tsx";

/** CHG-049: the product bar, session states, View merge and the Finish confirmation. Test names carry the spec's AC ids. */

const STORY = "Last Sunday I did the big shop and put the new things at the front. On Wednesday I opened the fridge and saw nothing quick, so I ordered a takeaway. Then on Friday I found two yoghurts gone off at the back and threw them out.";

let app: FastifyInstance;
const call = async <T,>(method: "GET" | "POST", url: string, payload?: object): Promise<T> => {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  if (res.statusCode >= 400) throw new Error(`${url}: ${res.body}`);
  return res.json() as T;
};

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const res = await app.inject({ method: (init.method ?? "GET") as "GET", url, headers: init.headers as Record<string, string>, ...(typeof init.body === "string" ? { payload: init.body } : {}) });
    return new Response(res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
  });
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await app.close();
});

/** A product with one interview finished on its board and closed (waiting for merge). */
async function closedInterview(): Promise<{ productId: string; id: string }> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Fridge" });
  const s = await call<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "A smart fridge", entryBlock: "B" });
  const id = s.session.id;
  await call("POST", `/api/sessions/${id}/answers`, { answer: STORY, ownQuestion: "Tell me about the last time?" });
  await call("POST", `/api/sessions/${id}/next`);
  await call("POST", `/api/sessions/${id}/suggestions`);
  await call("POST", `/api/sessions/${id}/next`);
  await call("POST", `/api/sessions/${id}/suggestions`);
  await call("POST", `/api/sessions/${id}/board/finish`);
  await call("POST", `/api/sessions/${id}/close`);
  return { productId: p.id, id };
}

describe("product navigation (CHG-049)", () => {
  it("AC-01, AC-02: the progress follows the stored data; before a target, C3 to C5 are greyed with why", async () => {
    const { productId, id } = await closedInterview();
    let p = await call<ProductProgress>("GET", `/api/products/${productId}/progress`);
    expect(p).toMatchObject({ productName: "Fridge", sessions: { open: 0, pending: 1, merged: 0 }, target: false, options: false, mvp: false, intentMd: false });
    render(<ProductPage productId={productId} />);
    const bar = await screen.findByRole("navigation", { name: "Product" });
    await waitFor(() => expect(within(bar).getByText("Fridge")).toBeTruthy());
    expect(within(bar).getByText("Sessions").getAttribute("aria-current")).toBe("step");
    const c3 = within(bar).getByText("C3 Solutions");
    expect(c3.getAttribute("aria-disabled")).toBe("true");
    expect(c3.getAttribute("title")).toMatch(/No target yet/);

    await call("POST", `/api/sessions/${id}/merge`);
    await call("POST", `/api/sessions/${id}/merge/board-finish`);
    p = await call<ProductProgress>("GET", `/api/products/${productId}/progress`);
    expect(p).toMatchObject({ sessions: { merged: 1 }, target: true });
  });

  it("AC-03: each session shows its state and what to do next", async () => {
    const { productId } = await closedInterview();
    await call("POST", `/api/products/${productId}/sessions`, { person: "Ben", trigger: "A smart fridge", entryBlock: "B" });
    render(<ProductPage productId={productId} />);
    await screen.findByText("Waiting for merge");
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Merge" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue" })).toBeTruthy();
  });

  it("AC-05: Finish merge asks first; Cancel changes nothing", async () => {
    const { id } = await closedInterview();
    const user = userEvent.setup();
    render(<MergeReviewPage sessionId={id} />);
    await user.click(await screen.findByRole("button", { name: "Finish merge → find solutions" }));
    const dialog = await screen.findByRole("dialog", { name: "Finish the merge" });
    expect(dialog.textContent).toContain("Target:");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Finish the merge" })).toBeNull();
    expect((await call<SessionView>("GET", `/api/sessions/${id}`)).session.mergeState).toBe("pending");
  });

  it("AC-04: a merged session's merge opens read-only, with the date, and no Finish", async () => {
    const { productId, id } = await closedInterview();
    await call("POST", `/api/sessions/${id}/merge`);
    await call("POST", `/api/sessions/${id}/merge/board-finish`);
    render(<ProductPage productId={productId} />);
    expect((await screen.findByRole("link", { name: "View merge" })).getAttribute("href")).toBe(`#/sessions/${id}/merge`);
    cleanup();
    render(<MergeReviewPage sessionId={id} />);
    await screen.findByText(/^Merged on /);
    expect(screen.queryByRole("button", { name: "Finish merge → find solutions" })).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Target" }));
    const matrix = await screen.findByRole("table", { name: "Target" });
    for (const box of within(matrix).getAllByRole("checkbox")) expect(box.matches(":disabled")).toBe(true); // disabled by its fieldset
  });
});
