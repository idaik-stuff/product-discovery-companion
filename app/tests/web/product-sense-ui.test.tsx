// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";
import { withoutBoard } from "../helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

/** CHG-029: the product-sense steps on screen: the players, the segment grid, the pains and the Prioritize table. */

let app: FastifyInstance;

function routeFetchToServer() {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const res = await app.inject({
      method: (init.method ?? "GET") as "GET",
      url,
      headers: init.headers as Record<string, string>,
      ...(typeof init.body === "string" ? { payload: init.body } : {}),
    });
    return new Response(res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
  });
}

async function api<T>(method: "GET" | "POST" | "PUT", url: string, payload?: object): Promise<T> {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return res.json() as T;
}

/** Ticks option `index` of the current step and records the person's reaction. */
async function react(id: string, index: number, answer = "Yes") {
  await api("POST", `/api/sessions/${id}/ticks`, { index });
  return api<SessionView>("POST", `/api/sessions/${id}/answers`, { answer });
}

/** A stakeholder session standing on `step` (stored id), with a player chosen once past Ecosystem. */
async function sessionAt(step: number): Promise<string> {
  const p = await api<{ id: string }>("POST", "/api/products", { name: "Fridge" });
  const id = (await api<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "A smart fridge", entryBlock: "A" })).session.id;
  await api("PUT", `/api/sessions/${id}/user-person`, { person: "Ana" }); // CHG-034: Block B follows
  let v = await api<SessionView>("GET", `/api/sessions/${id}`);
  while (v.currentStep < step) {
    if (v.currentStep === 9 || v.currentStep === 10 || v.currentStep >= 15) {
      v = await api<SessionView>("POST", `/api/sessions/${id}/suggestions`);
      const s = v.steps[v.currentStep]!.suggestions!;
      const first = s.findIndex((o) => o.kind === "hypothesis");
      await react(id, s[first]!.index);
      // Journey and Pain points keep more than one: confirm a second stage or pain.
      if (v.currentStep === 16 || v.currentStep === 17) await react(id, s[first + 1]!.index);
    }
    v = await api<SessionView>("POST", `/api/sessions/${id}/next`);
  }
  return id;
}

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
  routeFetchToServer();
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await app.close();
});

describe("the product-sense steps on screen (CHG-029)", () => {
  it("CHG-033 AC-01, AC-02, AC-03: Ecosystem shows players with no ratings, the model's pick and runner-up, Why? on each; once one is chosen the others are covered", async () => {
    const user = userEvent.setup();
    const id = await sessionAt(9);
    render(<SessionPage sessionId={id} />);
    expect(await screen.findByText("Step 6 · Ecosystem")).toBeTruthy();
    expect(await screen.findByText("Ecosystem players: pick one to serve first")).toBeTruthy();
    const options = within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");
    expect(options).toHaveLength(3);
    expect(screen.queryByText(/Reach:/)).toBeNull();
    expect(within(options[0]!).getByText("Model's pick")).toBeTruthy();
    expect(within(options[1]!).getByText("Runner-up")).toBeTruthy();
    // CHG-035 AC-08: no box under the options; the pick's "Could be wrong if" is in its "Why?".
    expect(screen.queryByRole("region", { name: "Model's pick" })).toBeNull();
    expect(screen.queryByText("They do not feel this as a problem.")).toBeNull();
    await user.click(within(options[0]!).getByRole("button", { name: "Why?" }));
    expect(within(options[0]!).getByText("Could be wrong if")).toBeTruthy();
    expect(within(options[0]!).getByText("They do not feel this as a problem.")).toBeTruthy();
    await user.click(within(options[0]!).getByRole("button", { name: "Why?" }));
    expect(within(options[2]!).queryByLabelText("Criteria")).toBeNull();
    await user.click(within(options[2]!).getByRole("button", { name: "Why?" }));
    expect(within(within(options[2]!).getByLabelText("Criteria")).getByText("A handful.")).toBeTruthy();
    await user.click(within(options[2]!).getByRole("button", { name: "Why?" }));
    expect(within(options[2]!).queryByLabelText("Criteria")).toBeNull();
    expect(options.every((o) => !(o.querySelector("input") as HTMLInputElement).checked)).toBe(true);
    await user.click(within(options[0]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Options" })).getAllByText("covered")).toHaveLength(2));
  });

  it("CHG-037 AC-01, AC-03, AC-04: Segments and target is a matrix with labelled axes under one sentence; the chosen cell is the user type, the others wait", async () => {
    const user = userEvent.setup();
    const id = await sessionAt(10);
    render(<SessionPage sessionId={id} />);
    expect(await screen.findByText("Step 7 · Segments and target")).toBeTruthy();
    const table = await screen.findByRole("table", { name: "Segments" });
    expect(document.getElementById(table.getAttribute("aria-describedby")!)!.textContent).toBe("The people who use it day to day, cut by how often it happens and what is at stake.");
    expect(screen.queryByLabelText("Cut by")).toBeNull();
    expect(screen.getByText("We cut the player on two dimensions. Pick one segment; the others wait for a later round.")).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "What is at stake →" })).toBeTruthy();
    expect(within(table).getByText("How often it happens →")).toBeTruthy();
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["What is at stake →", "High stakes", "Low stakes"]);
    expect(within(table).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["How often it happens →", "Often", "Now and then"]);
    const cells = within(table).getAllByRole("cell").filter((c) => c.classList.contains("segment-cell"));
    expect(cells).toHaveLength(4);
    expect(within(cells[0]!).getByText("Frequent, high-stakes users.")).toBeTruthy();
    expect(within(cells[0]!).getByText("Most pain and most at stake.")).toBeTruthy();
    expect(within(cells[0]!).getByText("Model's pick")).toBeTruthy();
    expect(within(cells[1]!).getByText("Runner-up")).toBeTruthy();
    expect(within(cells[0]!).getByRole("button", { name: "Why?" })).toBeTruthy();
    expect(within(cells[0]!).queryByLabelText("Segment")).toBeNull(); // the row and column say it
    expect(screen.queryByRole("region", { name: "Model's pick" })).toBeNull();
    await user.click(within(cells[0]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(table).getAllByText("later round")).toHaveLength(3));
    expect(within(cells[0]!).getByText("answered")).toBeTruthy();
    expect(screen.getByLabelText("User type: Frequent, high-stakes users.")).toBeTruthy();
  });

  it("AC-09: Pain points shows the open question, then lettered pains with their stage and the leading warning", async () => {
    const id = await sessionAt(17);
    render(<SessionPage sessionId={id} />);
    expect(await screen.findByText("Step 10 · Opportunities")).toBeTruthy();
    const items = await waitFor(() => within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem"));
    expect(items[0]!.className).toContain("kind-question");
    expect(items[1]!.querySelector(".tag-letter")!.textContent).toBe("A");
    expect(items[1]!.querySelector(".tag-stage")!.textContent).toBe("Plan");
    expect(within(items[1]!).getByRole("img", { name: "Leads the user" })).toBeTruthy();
  });

  it("AC-10, AC-11: Prioritize shows a row per pain and the top pain; correcting a row's frequency shows on its card", async () => {
    const user = userEvent.setup();
    const id = await sessionAt(18);
    render(<SessionPage sessionId={id} />);
    expect(await screen.findByText("Step 11 · Prioritize")).toBeTruthy();
    const rows = await screen.findByRole("list", { name: "Options" });
    expect(within(rows).getAllByRole("listitem")).toHaveLength(2);
    expect(within(rows).getAllByText(/Frequency: Weekly/)).toHaveLength(2);
    const top = screen.getByRole("list", { name: "Top pain" });
    expect(top.textContent).toContain("top pain A");
    expect(top.textContent).toContain("also improves B");

    await user.click(within(within(rows).getAllByRole("listitem")[0]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "More like every day");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const tree = screen.getByRole("complementary", { name: "Session tree" });
    const card = await within(tree).findByText("More like every day");
    await user.click(within(card.closest("article")!).getByRole("button", { name: "Edit card" }));
    const frequency = within(tree).getByLabelText("Frequency");
    await user.clear(frequency);
    await user.type(frequency, "Daily");
    await user.click(within(tree).getByRole("button", { name: "Save" }));
    expect(await within(tree).findByText("Frequency: Daily")).toBeTruthy();
  });
});
