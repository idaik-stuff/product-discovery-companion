// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-006b: the banner at the top of the tree. Test names carry the spec's AC ids. */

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

async function call<T = SessionView>(method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object): Promise<T> {
  return (await app.inject({ method, url, ...(payload ? { payload } : {}) })).json() as T;
}

async function newSession(): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  return (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "A car park for our mall", entryBlock: "A" })).session.id;
}

/** Answers step 0 with an own question, then moves past Block A (step 9). */
async function pastBlockA(id: string): Promise<void> {
  await call("POST", `/api/sessions/${id}/answers`, { answer: "The physical car park", ownQuestion: "What do you mean by car park?" });
  for (let i = 0; i < 9; i++) await call("POST", `/api/sessions/${id}/next`);
}

const tree = () => screen.getByRole("complementary", { name: "Session tree" });
const treeLoaded = () => screen.findByRole("complementary", { name: "Session tree" });

describe("tree banner (CHG-006b)", () => {
  it("AC-02: no banner before the first Block A card", async () => {
    render(<SessionPage sessionId={await newSession()} />);
    await screen.findByText("Step 0 · Clarify the request");
    expect(within(tree()).queryByRole("region", { name: "Story so far" })).toBeNull();
  });

  it("AC-01: after an answer, the banner shows the story so far", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession()} />);
    await screen.findByText("Step 0 · Clarify the request");
    await user.type(screen.getByLabelText(/^Or write your own question/), "What do you mean by car park?");
    await user.type(screen.getByLabelText("Their answer"), "The physical car park");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const banner = await within(await treeLoaded()).findByRole("region", { name: "Story so far" });
    await waitFor(() => expect(banner.textContent).toContain("The physical car park"), { timeout: 4000 });
  }, 10_000);

  it("AC-06: when the story cannot be updated, the banner says so and Retry writes it", async () => {
    const id = await newSession();
    await call("PUT", "/api/settings", { simulatedMode: "fail" });
    await call("POST", `/api/sessions/${id}/answers`, { answer: "The physical car park", ownQuestion: "What do you mean?" });
    render(<SessionPage sessionId={id} />);
    await within(await treeLoaded()).findByRole("region", { name: "Story so far" });
    // The page's own first attempt also fails; the banner shows it on its next refresh.
    await waitFor(() => expect(within(tree()).getByRole("region", { name: "Story so far" }).textContent).toContain("couldn't be updated"), { timeout: 4000 });
    await call("PUT", "/api/settings", { simulatedMode: "normal" });
    // Nothing else writes the story now, so the line can only come from Retry. The button hides
    // while an attempt runs, so it is clicked whenever it shows.
    await waitFor(
      () => {
        within(tree()).queryByRole("button", { name: "Retry" })?.click();
        expect(within(tree()).getByRole("region", { name: "Story so far" }).textContent).toContain("The physical car park");
      },
      { timeout: 6000 },
    );
  });

  it("AC-08, AC-11, AC-12: past Block A the banner shows the summary; a Block A edit offers Refresh", async () => {
    const user = userEvent.setup();
    const id = await newSession();
    await pastBlockA(id);
    render(<SessionPage sessionId={id} />);
    const banner = await within(await treeLoaded()).findByRole("region", { name: "Block A in short" }, { timeout: 4000 });
    await waitFor(() => expect(banner.textContent).toContain("The physical car park"), { timeout: 4000 });
    expect(banner.textContent).toContain("read it back to the stakeholder");

    const cardId = (await call("GET", `/api/sessions/${id}`)).cards[0]!.id;
    await call("PATCH", `/api/sessions/${id}/cards/${cardId}`, { asked: "What do you mean by car park?", answer: "Both the car park and a service" });
    cleanup();
    render(<SessionPage sessionId={id} />);
    const stale = await within(await treeLoaded()).findByRole("region", { name: "Block A in short" });
    await waitFor(() => expect(stale.textContent).toContain("Block A changed since this was written"));
    await user.click(within(stale).getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(within(tree()).getByRole("region", { name: "Block A in short" }).textContent).toContain("Both the car park"));
    expect(within(tree()).queryByText(/Block A changed since/)).toBeNull();
  }, 15_000);

  it("AC-13: a failed summary shows the error and Write summary", async () => {
    const user = userEvent.setup();
    const id = await newSession();
    await call("PUT", "/api/settings", { simulatedMode: "fail" });
    await pastBlockA(id);
    render(<SessionPage sessionId={id} />);
    const banner = await within(await treeLoaded()).findByRole("region", { name: "Block A in short" });
    await waitFor(() => expect(within(banner).getByRole("button", { name: "Write summary" })).toBeTruthy());
    expect(banner.textContent).toContain("Simulated provider failure");
    await call("PUT", "/api/settings", { simulatedMode: "normal" });
    await user.click(within(banner).getByRole("button", { name: "Write summary" }));
    await waitFor(() => expect(within(tree()).getByRole("region", { name: "Block A in short" }).textContent).toContain("The physical car park"));
  }, 15_000);
});
