// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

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

async function api<T>(method: "GET" | "POST" | "PUT", url: string, payload?: object): Promise<T> {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return res.json() as T;
}

/** Session with an own-question card at step 0 and step 1, now at step 2. */
async function sessionWithTwoCards() {
  const p = await api<{ id: string }>("POST", "/api/products", { name: "Mall parking" });
  const s = await api<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "Design a parking solution", entryBlock: "A" });
  const id = s.session.id;
  await api("POST", `/api/sessions/${id}/answers`, { answer: "A car park next to the mall", ownQuestion: "What kind of parking?" });
  await api("POST", `/api/sessions/${id}/next`);
  await api("POST", `/api/sessions/${id}/answers`, { answer: "We want to make money", ownQuestion: "Why?" });
  await api("POST", `/api/sessions/${id}/next`);
  return id;
}

const tree = () => screen.getByRole("complementary", { name: "Session tree" });

describe("card editing in the tree", () => {
  it("AC-01, AC-03: edit an answer; later cards get the flag; the card is marked edited", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithTwoCards()} />);
    await screen.findByText("A car park next to the mall");
    await user.click(within(tree()).getAllByRole("button", { name: "Edit card" })[0]!);
    const editor = within(tree()).getByRole("article", { name: "Editing card" });
    const answerBox = within(editor).getByLabelText("Answer");
    await user.clear(answerBox);
    await user.type(answerBox, "A digital parking service");
    await user.click(within(editor).getByRole("button", { name: "Save" }));

    expect(await within(tree()).findByText("A digital parking service")).toBeTruthy();
    expect(within(tree()).getByText("edited")).toBeTruthy();
    const flags = within(tree()).getAllByRole("note");
    expect(flags).toHaveLength(1);
    expect(flags[0]!.textContent).toContain("check: earlier answer changed");
  });

  it("AC-04: Still fine removes the flag", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithTwoCards()} />);
    await screen.findByText("A car park next to the mall");
    await user.click(within(tree()).getAllByRole("button", { name: "Edit card" })[0]!);
    const editor = within(tree()).getByRole("article", { name: "Editing card" });
    await user.type(within(editor).getByLabelText("Answer"), " (both)");
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(tree()).getAllByRole("note")).toHaveLength(1));
    await user.click(within(tree()).getByRole("button", { name: "Still fine" }));
    await waitFor(() => expect(within(tree()).queryAllByRole("note")).toHaveLength(0));
  });

  it("AC-02: Cancel leaves the card unchanged", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithTwoCards()} />);
    await screen.findByText("A car park next to the mall");
    await user.click(within(tree()).getAllByRole("button", { name: "Edit card" })[0]!);
    const editor = within(tree()).getByRole("article", { name: "Editing card" });
    await user.type(within(editor).getByLabelText("Answer"), " typo");
    await user.click(within(editor).getByRole("button", { name: "Cancel" }));
    expect(within(tree()).getByText("A car park next to the mall")).toBeTruthy();
    expect(within(tree()).queryByText("edited")).toBeNull();
    expect(within(tree()).queryAllByRole("note")).toHaveLength(0);
  });

  it("AC-12: an empty answer cannot be saved", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await sessionWithTwoCards()} />);
    await screen.findByText("A car park next to the mall");
    await user.click(within(tree()).getAllByRole("button", { name: "Edit card" })[0]!);
    const editor = within(tree()).getByRole("article", { name: "Editing card" });
    await user.clear(within(editor).getByLabelText("Answer"));
    expect((within(editor).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("AC-12: the API rejects an empty answer with 400", async () => {
    const id = await sessionWithTwoCards();
    const view = await api<SessionView>("GET", `/api/sessions/${id}`);
    const res = await app.inject({ method: "PATCH", url: `/api/sessions/${id}/cards/${view.cards[0]!.id}`, payload: { asked: "q", answer: "  " } });
    expect(res.statusCode).toBe(400);
  });

  it("AC-06: the recalculation notice appears when the current step's suggestions are redone", async () => {
    const user = userEvent.setup();
    const id = await sessionWithTwoCards();
    render(<SessionPage sessionId={id} />);
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem")).toHaveLength(2)); // CHG-019: step 2 lists its goals; the limits sit apart
    await user.click(within(tree()).getAllByRole("button", { name: "Edit card" })[0]!);
    const editor = within(tree()).getByRole("article", { name: "Editing card" });
    await user.type(within(editor).getByLabelText("Answer"), " for weekends");
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toContain("Suggestions updated.");
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem")).toHaveLength(2));
  });
});

describe("no Coming up (CHG-021)", () => {
  it("AC-01: the session page has no Coming up band", async () => {
    const id = await sessionWithTwoCards();
    render(<SessionPage sessionId={id} />);
    await screen.findByRole("list", { name: "Options" });
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
    expect(screen.queryByText("Coming up")).toBeNull();
  });
});
