// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-031: Evidence today on screen. Test names carry the spec's AC ids. */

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

const options = () => within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");

async function atStep4(): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "Design a fridge by Google", entryBlock: "A" } })).json() as SessionView;
  for (let i = 0; i < 4; i++) await app.inject({ method: "POST", url: `/api/sessions/${s.session.id}/next` });
  return s.session.id;
}

describe("Evidence today screen (CHG-031)", () => {
  it("AC-01, AC-05: the questions with no fallback, then the single option; no old button; the new tip", async () => {
    render(<SessionPage sessionId={await atStep4()} />);
    await waitFor(() => expect(options()).toHaveLength(2));
    expect(screen.getByText("Ask what backs each claim; if there's nothing, keep them as beliefs to check in one go.")).toBeTruthy();
    expect(screen.queryByText("If no answer:")).toBeNull();
    expect(within(screen.getByRole("list", { name: "No data" })).getByText("No data on any of these yet: they are beliefs to check")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "No data on any of these" })).toBeNull();
  });

  it("AC-02: ticking the option says the claims still open, by name", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await atStep4()} />);
    const list = await screen.findByRole("list", { name: "No data" });
    await user.click(within(list).getByRole("checkbox"));
    await waitFor(() => expect(screen.getByText("No data yet on: the problem itself; how often it happens. They are beliefs to check.")).toBeTruthy());
  });
});
