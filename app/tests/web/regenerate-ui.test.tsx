// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-048: the later-steps question on screen, asked on Next step. Test names carry the spec's AC ids. */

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

/** A Block A session back on step 0, with one card there and one at step 1. */
async function sessionWithLater(): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "A smart fridge", entryBlock: "A" } })).json() as SessionView;
  const id = s.session.id;
  await app.inject({ method: "POST", url: `/api/sessions/${id}/answers`, payload: { answer: "The appliance", ownQuestion: "What do you mean by a fridge?" } });
  await app.inject({ method: "POST", url: `/api/sessions/${id}/next` });
  await app.inject({ method: "POST", url: `/api/sessions/${id}/answers`, payload: { answer: "Make home life easier", ownQuestion: "What is the mission?" } });
  await app.inject({ method: "POST", url: `/api/sessions/${id}/previous` });
  return id;
}

describe("changing an earlier step on screen (CHG-048)", () => {
  /** Removes the step 0 card, adds another, and clicks Next step: the popup opens. */
  async function changeAndGoOn(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByText("The appliance");
    await user.click(screen.getByRole("button", { name: "Remove card" }));
    await waitFor(() => expect(screen.queryByText("The appliance")).toBeNull());
    await user.type(screen.getByLabelText("Or write your own question or statement"), "Who builds it?");
    await user.type(screen.getByLabelText("Their answer"), "A partner");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    // Removing and adding ask nothing.
    await screen.findByText("A partner");
    expect(screen.queryByRole("dialog", { name: "Later steps may change" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Next step →" }));
    return screen.findByRole("dialog", { name: "Later steps may change" });
  }

  it("AC-01, AC-03, AC-06: the bin and Add answer ask nothing; Next step opens the popup; Escape stays here", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithLater()} />);
    const dialog = await changeAndGoOn(user);
    expect(dialog.textContent).toContain("Step 1 has 1 answer");
    // A modal popup over the page: nothing behind it can be used until the PM chooses.
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.parentElement!.className).toBe("modal-backdrop");
    await user.keyboard("{Escape}"); // Escape is Cancel
    expect(screen.queryByRole("dialog", { name: "Later steps may change" })).toBeNull();
    expect(screen.getByRole("heading", { name: /Step 0/ })).toBeTruthy();
  });

  it("AC-05: Keep moves on and keeps the later card", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithLater()} />);
    await user.click(within(await changeAndGoOn(user)).getByRole("button", { name: "Keep them" }));
    await screen.findByRole("heading", { name: /Step 1/ });
    expect(screen.getByText("Make home life easier")).toBeTruthy();
  });

  it("AC-04: Regenerate moves on and removes the later answers", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithLater()} />);
    await user.click(within(await changeAndGoOn(user)).getByRole("button", { name: "Regenerate the later steps" }));
    await screen.findByRole("heading", { name: /Step 1/ });
    await waitFor(() => expect(screen.queryByText("Make home life easier")).toBeNull());
  });
});
