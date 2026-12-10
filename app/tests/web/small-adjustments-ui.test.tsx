// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-035: card icons, and the bin on cards of the current step only. */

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

async function api<T>(method: "GET" | "POST", url: string, payload?: object): Promise<T> {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return res.json() as T;
}

/** A card at step 0, then a card the PM wrote at step 1, the current step. */
async function session() {
  const p = await api<{ id: string }>("POST", "/api/products", { name: "Fridge" });
  const s = await api<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "Design a fridge", entryBlock: "A" });
  const id = s.session.id;
  await api("POST", `/api/sessions/${id}/answers`, { answer: "The appliance", ownQuestion: "Appliance or layer?" });
  await api("POST", `/api/sessions/${id}/next`);
  await api("POST", `/api/sessions/${id}/answers`, { answer: "Making the home smarter", ownQuestion: "What is the mission?" });
  return id;
}

const tree = () => screen.getByRole("complementary", { name: "Session tree" });

describe("card icons (CHG-035)", () => {
  it("AC-01, AC-04: a pencil on every card, a bin only on the current step's cards; no words", async () => {
    render(<SessionPage sessionId={await session()} />);
    await screen.findByText("Making the home smarter");
    const edits = within(tree()).getAllByRole("button", { name: "Edit card" });
    expect(edits).toHaveLength(2);
    expect(edits.every((b) => b.getAttribute("title") === "Edit card" && b.textContent === "✎")).toBe(true);
    const bins = within(tree()).getAllByRole("button", { name: "Remove card" });
    expect(bins).toHaveLength(1);
    expect(bins[0]!.getAttribute("title")).toBe("Remove card");
    expect(within(tree()).queryByText("Edit")).toBeNull();
    expect(within(tree()).queryByText("Remove")).toBeNull();
    const earlier = within(tree()).getByText("The appliance").closest("article")!;
    expect(within(earlier as HTMLElement).queryByRole("button", { name: "Remove card" })).toBeNull();
  });

  it("AC-03: the bin removes a card the PM wrote", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await session()} />);
    await screen.findByText("Making the home smarter");
    await user.click(within(tree()).getByRole("button", { name: "Remove card" }));
    await waitFor(() => expect(within(tree()).queryByText("Making the home smarter")).toBeNull());
    expect(within(tree()).getByText("The appliance")).toBeTruthy();
  });
});
