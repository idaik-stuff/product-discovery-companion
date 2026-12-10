// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-020: Rationale on screen. Test names carry the spec's AC ids. */

let app: FastifyInstance;
let sessionId = "";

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

const parts = () => within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");
const tree = () => screen.getByRole("complementary", { name: "Session tree" });
const writeButton = () => screen.getByRole("button", { name: /thesis|Try again/ }) as HTMLButtonElement;

/** Opens a session already moved to step 3 through the API. */
async function openStep3() {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "Design a fridge by Google", entryBlock: "A" } })).json() as SessionView;
  sessionId = s.session.id;
  for (let i = 0; i < 3; i++) await app.inject({ method: "POST", url: `/api/sessions/${sessionId}/next` });
  const user = userEvent.setup();
  render(<SessionPage sessionId={sessionId} />);
  await waitFor(() => expect(parts()).toHaveLength(5));
  return user;
}

async function agreeTo(user: ReturnType<typeof userEvent.setup>, item: HTMLElement) {
  await user.click(within(item).getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Agreed" }));
  await user.click(screen.getByRole("button", { name: "Add answer" }));
}

describe("Rationale screen (CHG-020)", () => {
  it("AC-03: four labelled parts, the tip, and Write the thesis disabled until a part has a card", async () => {
    await openStep3();
    expect(screen.getByText("Ideally go through all four parts; then write the thesis.")).toBeTruthy();
    expect(parts().map((li) => li.querySelector(".tag")!.textContent)).toEqual(["why it matters", "why now", "what exists", "why us", "If no answer:"]);
    expect(parts()[4]!.classList.contains("fallback")).toBe(true); // the "why us" fallback, under its question
    expect(writeButton().textContent).toBe("Write the thesis");
    expect(writeButton().disabled).toBe(true);
    expect(screen.queryByRole("list", { name: "Open question" })).toBeNull();
  });

  it("AC-05, AC-07, AC-08: the thesis is written from the parts, added as a card, and flagged when a part changes", async () => {
    const user = await openStep3();
    await agreeTo(user, parts()[0]!);
    await agreeTo(user, parts()[2]!);
    await waitFor(() => expect(writeButton().disabled).toBe(false));
    expect((within(parts()[1]!).getByRole("checkbox") as HTMLInputElement).disabled).toBe(false); // nothing covered

    await user.click(writeButton());
    const thesis = await screen.findByRole("list", { name: "Thesis" });
    const item = within(thesis).getByRole("listitem");
    expect(within(item).getByText("thesis")).toBeTruthy();
    expect(item.querySelector(".option-text")!.textContent).toMatch(/^We believe/);
    expect(writeButton().textContent).toBe("Rewrite the thesis");

    await agreeTo(user, item);
    await waitFor(() => expect(within(tree()).getAllByText("thesis")).toHaveLength(1));
    expect(within(tree()).getByText("why it matters")).toBeTruthy();

    await agreeTo(user, parts()[1]!);
    expect(await screen.findByText("The parts changed since this was written.")).toBeTruthy();
  }, 15_000);

  it("AC-09: a failure shows the error and Try again", async () => {
    const user = await openStep3();
    await agreeTo(user, parts()[0]!);
    await app.inject({ method: "PUT", url: "/api/settings", payload: { simulatedMode: "fail" } });
    await waitFor(() => expect(writeButton().disabled).toBe(false));
    await user.click(writeButton());
    expect(await screen.findByText(/Simulated provider failure/)).toBeTruthy();
    expect(writeButton().textContent).toBe("Try again");
    expect(screen.queryByRole("list", { name: "Thesis" })).toBeNull();
  }, 10_000);
});
