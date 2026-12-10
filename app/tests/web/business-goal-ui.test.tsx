// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-019: Business goal on screen. Test names carry the spec's AC ids. */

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

const goals = () => within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");
const limits = () => within(screen.getByRole("list", { name: "Limits" })).getAllByRole("listitem");
const tree = () => screen.getByRole("complementary", { name: "Session tree" });

/** Opens a session already moved to step 2 through the API. */
async function openStep2() {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "Design a fridge by Google", entryBlock: "A" } })).json() as SessionView;
  for (let i = 0; i < 2; i++) await app.inject({ method: "POST", url: `/api/sessions/${s.session.id}/next` });
  const user = userEvent.setup();
  render(<SessionPage sessionId={s.session.id} />);
  await waitFor(() => expect(goals()).toHaveLength(2));
  return user;
}

describe("Business goal screen (CHG-019)", () => {
  it("AC-03: the goals under 'pick one'; the money question and the guardrail apart, as limits", async () => {
    await openStep2();
    expect(screen.getByText("Business goal: pick one")).toBeTruthy();
    for (const g of goals()) expect(within(g).getByText("proposal")).toBeTruthy();
    expect(screen.getByText("Limits (not goals)")).toBeTruthy();
    const [question, guardrail] = limits();
    expect(within(question!).getByText("limit")).toBeTruthy();
    expect(question!.querySelector(".option-text")!.textContent).toContain("make money");
    expect(within(guardrail!).getByText("guardrail")).toBeTruthy();
    expect(guardrail!.querySelector(".option-text")!.textContent).toMatch(/^Guardrail:/);
  });

  it("AC-04, AC-10: one goal added covers the other; the limits are added with their tags in the tree", async () => {
    const user = await openStep2();
    await user.click(within(goals()[0]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(goals()[1]!).getByText("covered")).toBeTruthy());
    expect((within(goals()[1]!).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);

    await user.click(within(limits()[1]!).getByRole("checkbox")); // the guardrail
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await user.click(within(limits()[0]!).getByRole("checkbox")); // the money question
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));

    await waitFor(() => expect(within(tree()).getByText("limit")).toBeTruthy());
    const guardrailCard = within(tree()).getByText("guardrail").closest("article")!;
    expect(guardrailCard.textContent).toContain("Guardrail:");
    expect(within(tree()).getAllByText("guardrail")).toHaveLength(1);
  }, 10_000);

  it("AC-11: Change on the chosen goal removes its card and frees the other goals", async () => {
    const user = await openStep2();
    await user.click(within(goals()[0]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(goals()[1]!).getByText("covered")).toBeTruthy());
    expect(within(goals()[1]!).queryByRole("button", { name: "Change" })).toBeNull();
    await user.click(within(goals()[0]!).getByRole("button", { name: "Change" }));
    await waitFor(() => expect((within(goals()[1]!).getByRole("checkbox") as HTMLInputElement).disabled).toBe(false));
    expect((within(goals()[0]!).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(within(tree()).queryByText("Agreed")).toBeNull();
  });
});
