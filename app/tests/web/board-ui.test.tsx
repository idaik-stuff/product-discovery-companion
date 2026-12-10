// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-040a on screen: the trio's interview board at steps 9 and 10. */

const STORY = "Last Sunday I did the big shop and put the new things at the front. On Wednesday I opened the fridge and saw nothing quick, so I ordered a takeaway. Then on Friday I found two yoghurts gone off at the back and threw them out.";

let app: FastifyInstance;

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

async function sessionAtBoard(): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Ana", trigger: "A smart fridge", entryBlock: "B" } })).json() as SessionView;
  const id = s.session.id;
  await app.inject({ method: "POST", url: `/api/sessions/${id}/answers`, payload: { answer: STORY, ownQuestion: "Tell me about the last time you found food you'd forgotten?" } });
  await app.inject({ method: "POST", url: `/api/sessions/${id}/next` });
  return id;
}

describe("the interview board on screen (CHG-040a)", () => {
  it("AC-01, AC-02, AC-05 to AC-08: the trio maps the story, ticks opportunities, adds one, chooses the ★ top and finishes", async () => {
    const id = await sessionAtBoard();
    const user = userEvent.setup();
    render(<SessionPage sessionId={id} />);
    const grid = await screen.findByRole("table", { name: "Interview board" });
    expect(screen.getByText("Block C · the trio")).toBeTruthy();
    expect(screen.queryByText(/leads the user|can lead them/i)).toBeNull();
    await waitFor(() => expect(within(grid).getAllByRole("cell").length).toBeGreaterThan(4));
    expect(within(grid).getByText("Ana said")).toBeTruthy();
    expect(within(grid).getAllByText(/^“.*”$/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Go on to opportunities →" }));
    await screen.findByRole("heading", { name: "Step 10 · Opportunities" });
    // CHG-047: the model's pick comes ticked, said openly once; one ★ top, a greyed ☆ on the other ticked ones.
    const note = await screen.findByRole("note");
    expect(note.textContent).toContain("The model's pick: ticked and ★ top");
    // Owner 2026-11-17: nothing repeats the cards; only the reason for the ★, on request.
    expect(screen.queryByLabelText("The model's advice")).toBeNull();
    expect(screen.queryByLabelText("Top opportunity")).toBeNull();
    expect(screen.queryByText(/also improves/)).toBeNull();
    await user.click(within(note).getByRole("button", { name: "Why the ★?" }));
    expect(note.textContent).toContain("Could be wrong if:");
    let opps = await screen.findAllByLabelText(/^Opportunity: /);
    expect(opps.length).toBeGreaterThanOrEqual(3);
    const ticked = opps.filter((o) => (within(o).getByRole("checkbox") as HTMLInputElement).checked);
    expect(ticked.length).toBe(opps.length - 1);
    expect(screen.getAllByText("★ top")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /the ★ top/ })).toHaveLength(ticked.length - 1);
    expect(screen.queryByText("Model would tick")).toBeNull();
    expect((screen.getByRole("button", { name: "Finish this interview's board" }) as HTMLButtonElement).disabled).toBe(false);
    // The trio starts again from nothing: unticking all leaves no top and Finish waits.
    for (const o of ticked) {
      await user.click(within(screen.getByLabelText(o.getAttribute("aria-label")!)).getByRole("checkbox"));
    }
    await waitFor(() => expect((screen.getByRole("button", { name: "Finish this interview's board" }) as HTMLButtonElement).disabled).toBe(true));
    opps = screen.getAllByLabelText(/^Opportunity: /);
    for (const o of opps) expect((within(o).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(within(opps[0]!).getByText("pain")).toBeTruthy();

    await user.click(within(opps[0]!).getByRole("checkbox"));
    await waitFor(() => expect((within(screen.getAllByLabelText(/^Opportunity: /)[0]!).getByRole("checkbox") as HTMLInputElement).checked).toBe(true));
    // The unticked ones are now left out (a lighter, dashed red).
    expect(screen.getAllByLabelText(/^Opportunity: /)[1]!.className).toContain("out");

    // The trio adds its own; the model classifies it.
    await user.click(screen.getAllByRole("button", { name: "+ opportunity" })[0]!);
    await user.type(screen.getByLabelText("An opportunity you heard"), "They need to plan the week's meals in one go");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByLabelText("Opportunity: They need to plan the week's meals in one go");
    await waitFor(() => expect((within(screen.getByLabelText("Opportunity: They need to plan the week's meals in one go")).getByLabelText("Kind") as HTMLSelectElement).value).toBe("need"), { timeout: 4000 });
    expect(within(screen.getByLabelText("Opportunity: They need to plan the week's meals in one go")).getByLabelText("Written or changed by the team")).toBeTruthy();

    await user.click(within(screen.getAllByLabelText(/^Opportunity: /)[0]!).getByRole("button", { name: /the ★ top/ }));
    await waitFor(() => expect(screen.getAllByText("★ top")).toHaveLength(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Finish this interview's board" }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Finish this interview's board" }));
    await screen.findByRole("heading", { name: "Session finished" });
  });
});
