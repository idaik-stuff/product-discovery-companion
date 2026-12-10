// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { MergeReviewPage } from "../../src/web/pages/MergeReview.tsx";
import { ProductPage } from "../../src/web/pages/Products.tsx";
import { ProductTreePage } from "../../src/web/pages/ProductTree.tsx";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-008a: closing, the merge review and the product tree on screen. Test names carry the spec's AC ids. */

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
  window.location.hash = "";
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await app.close();
});

async function call<T = SessionView>(method: "GET" | "POST" | "PATCH", url: string, payload?: object): Promise<T> {
  return (await app.inject({ method, url, ...(payload ? { payload } : {}) })).json() as T;
}

/** A product with one Block B session: a journey moment and an opportunity. */
async function userSession(person = "Ana"): Promise<{ productId: string; id: string }> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const id = (await call("POST", `/api/products/${p.id}/sessions`, { person, trigger: "A car park", entryBlock: "B" })).session.id;
  await call("POST", `/api/sessions/${id}/next`);
  await call("POST", `/api/sessions/${id}/answers`, { answer: "Arriving on Saturday", ownQuestion: "Walk me through arriving." });
  await call("POST", `/api/sessions/${id}/next`); // CHG-029: Journey, then Pain points
  await call("POST", `/api/sessions/${id}/answers`, { answer: "Yes, every time", ownQuestion: "I can't tell if there are free spots." });
  return { productId: p.id, id };
}

describe("closing and merging on screen (CHG-008a)", () => {
  it("AC-01: Close session → Later shows the session as closed, and the product page counts it", async () => {
    const user = userEvent.setup();
    const { productId, id } = await userSession();
    render(<SessionPage sessionId={id} />);
    await user.click(await screen.findByRole("button", { name: "Close session" }));
    await user.click(within(screen.getByRole("dialog", { name: "Close session" })).getByRole("button", { name: "Later" }));
    expect(await screen.findByText("Session closed")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Merge now" }).getAttribute("href")).toBe(`#/sessions/${id}/merge`);
    cleanup();

    render(<ProductPage productId={productId} />);
    expect((await screen.findByLabelText("Pending merges")).textContent).toBe("1 session is waiting for its merge.");
    expect(screen.getByText("Waiting for merge")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Merge" }).getAttribute("href")).toBe(`#/sessions/${id}/merge`);
  });

  it("a pending session can be reopened", async () => {
    const user = userEvent.setup();
    const { id } = await userSession();
    await call("POST", `/api/sessions/${id}/close`);
    render(<SessionPage sessionId={id} />);
    await user.click(await screen.findByRole("button", { name: "Reopen" }));
    expect(await screen.findByRole("button", { name: "Close session" })).toBeTruthy();
  });

  it("AC-02, AC-05: the review shows each proposal; Finish is enabled once every card is decided", async () => {
    const user = userEvent.setup();
    const { id } = await userSession();
    await call("POST", `/api/sessions/${id}/close`);
    render(<MergeReviewPage sessionId={id} />);
    const panel = await screen.findByLabelText("Card to decide");
    expect(panel.textContent).toContain("becomes a moment");
    expect(panel.textContent).toContain("New, at the top");
    expect((screen.getByRole("button", { name: "Finish merge" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(panel).getByRole("button", { name: "Accept" }));
    const second = await screen.findByLabelText("Card to decide");
    await waitFor(() => expect(second.textContent).toContain("becomes an opportunity"));
    expect(second.textContent).toContain("Under card 1 of this session");
    await user.click(within(second).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Finish merge" }) as HTMLButtonElement).disabled).toBe(false));
    expect(within(screen.getByRole("list", { name: "Cards to merge" })).getByText("rejected")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Finish merge" }));
    await waitFor(() => expect(window.location.hash).toMatch(/\/tree$/));
  });

  it("CHG-018 AC-05: a fallback card shows its question above it in the review", async () => {
    const p = await call<{ id: string }>("POST", "/api/products", { name: "Fridge" });
    const id = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "Design a fridge by Google", entryBlock: "A" })).session.id;
    const step0 = (await call("POST", `/api/sessions/${id}/suggestions`)).steps[0]!.suggestions!;
    await call("POST", `/api/sessions/${id}/ticks`, { index: 1 });
    await call("POST", `/api/sessions/${id}/answers`, { answer: "Agreed" });
    await call("POST", `/api/sessions/${id}/close`);
    render(<MergeReviewPage sessionId={id} />);
    const panel = await screen.findByLabelText("Card to decide");
    expect(within(panel).getByText(`Asked: ${step0[0]!.text}`)).toBeTruthy();
    expect(within(panel).getByText(`Proposed: ${step0[1]!.text}`)).toBeTruthy();
    expect(within(panel).getByText("Agreed")).toBeTruthy();
  });

  it("AC-12: Simple shows opportunities with their counter; Full adds every quote, person and session", async () => {
    const user = userEvent.setup();
    const { productId, id } = await userSession();
    await call("POST", `/api/sessions/${id}/close`);
    const review = await call<{ items: { cardId: string }[] }>("POST", `/api/sessions/${id}/merge`);
    for (const i of review.items) await call("PATCH", `/api/sessions/${id}/merge/items/${i.cardId}`, { decision: "accepted" });
    await call("POST", `/api/sessions/${id}/merge/finish`);

    render(<ProductTreePage productId={productId} />);
    const opp = await screen.findByLabelText("I can't tell if there are free spots.");
    expect(within(opp).getByText("1 of 1 users")).toBeTruthy();
    expect(screen.queryByLabelText("Evidence")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Full" }));
    const evidence = await screen.findAllByLabelText("Evidence");
    expect(evidence.map((e) => e.textContent).join(" ")).toContain("“Yes, every time” — Ana (user)");
    expect(within(evidence[0]!).getByRole("link", { name: "session" }).getAttribute("href")).toBe(`#/sessions/${id}`);
  });
});
