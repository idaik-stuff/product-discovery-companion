// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { PERSONA_STEP } from "../../src/shared/steps.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-034: who the PM talks to in Block B, on screen. Test names carry the spec's AC ids. */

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

async function session(entryBlock: "A" | "B"): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Head of product", trigger: "A smart fridge", entryBlock } })).json() as SessionView;
  let v = s;
  while (v.currentStep < PERSONA_STEP) v = (await app.inject({ method: "POST", url: `/api/sessions/${s.session.id}/next` })).json() as SessionView;
  return s.session.id;
}

describe("Block B: who are you talking to? on screen (CHG-034)", () => {
  it("AC-01, AC-02: a stakeholder session asks who the user is at Persona; Add answer waits for it; the header shows both", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await session("A")} />);
    const field = await screen.findByLabelText("Who are you talking to?");
    expect(screen.getByText("Write who you are talking to before adding their answers.")).toBeTruthy();
    await user.type(screen.getByLabelText("Or write your own question or statement"), "How often do you shop?");
    await user.type(screen.getByLabelText("Their answer"), "Twice a week");
    expect((screen.getByRole("button", { name: "Add answer" }) as HTMLButtonElement).disabled).toBe(true);
    // No Save button (2026-11-14): typing the name is enough; Add answer saves it with the answer.
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await user.type(field, "Mum of two, works full time");
    expect((screen.getByRole("button", { name: "Add answer" }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(screen.getByText(/Head of product\s*→ Mum of two, works full time/)).toBeTruthy());
    await waitFor(() => expect((screen.getByLabelText("Their answer") as HTMLTextAreaElement).value).toBe(""));
  });

  it("AC-02: leaving the name field saves the name", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await session("A")} />);
    await user.type(await screen.findByLabelText("Who are you talking to?"), "Ana");
    await user.tab();
    await waitFor(() => expect(screen.getByText(/Head of product\s*→ Ana/)).toBeTruthy());
  });

  it("AC-04: a session that started in Block B shows no extra field", async () => {
    render(<SessionPage sessionId={await session("B")} />);
    expect(await screen.findByText("Step 8 · Story")).toBeTruthy();
    expect(screen.queryByLabelText("Who are you talking to?")).toBeNull();
  });
});
