// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { legacyDb } from "./legacy-db.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { IdeatePage } from "../../src/web/pages/Ideate.tsx";
import { SolutionPage } from "../../src/web/pages/Solution.tsx";

/** CHG-010 on screen. Test names carry the spec's AC ids. */

let app: FastifyInstance;
/** CHG-026: a database file, so old-format cards (retired steps 7 and 8) can be added. */
let db: ReturnType<typeof legacyDb>;

beforeEach(async () => {
  db = legacyDb();
  app = await buildServer({ dbPath: db.path, providers: [new SimulatedProvider()], logLevel: "silent" });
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
  db.cleanup();
});

async function call<T = SessionView>(method: "GET" | "POST" | "PATCH", url: string, payload?: object): Promise<T> {
  return (await app.inject({ method, url, ...(payload ? { payload } : {}) })).json() as T;
}

async function mergeAll(id: string) {
  await call("POST", `/api/sessions/${id}/close`);
  const review = await call<{ items: { cardId: string }[] }>("POST", `/api/sessions/${id}/merge`);
  for (const i of review.items) await call("PATCH", `/api/sessions/${id}/merge/items/${i.cardId}`, { decision: "accepted" });
  await call("POST", `/api/sessions/${id}/merge/finish`);
}

/** A product with a guardrail, a stakeholder idea and, unless asked not to, a target opportunity. */
async function product(withTarget = true): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const owner = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "T", entryBlock: "A" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${owner}/next`);
  await call("POST", `/api/sessions/${owner}/answers`, { answer: "Agreed", ownQuestion: "It must not push traffic onto the neighbors' streets" });
  db.addCard(owner, 8, "Any solution in mind?", "Signs to free spaces on each level"); // a stakeholder idea from before CHG-026
  await mergeAll(owner);
  const ana = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "T", entryBlock: "B" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${ana}/next`);
  await call("POST", `/api/sessions/${ana}/answers`, { answer: "I drove round for ages", ownQuestion: "I can't tell if there are free spots." });
  await mergeAll(ana);
  if (withTarget) {
    const level = await call<{ rows: { nodeId: string }[] }>("GET", `/api/products/${p.id}/prioritization?parent=none`);
    await call("POST", `/api/products/${p.id}/decisions`, { nodeId: level.rows[0]!.nodeId, reason: "Felt by users" });
  }
  return p.id;
}

describe("ideation screen (CHG-010)", () => {
  it("AC-06: with no target, the page sends the PM to prioritization", async () => {
    const productId = await product(false);
    render(<IdeatePage productId={productId} />);
    expect((await screen.findByRole("link", { name: "Go to prioritization →" })).getAttribute("href")).toBe(`#/products/${productId}/prioritize`);
  });

  it("CHG-042a AC-01 to AC-05, AC-07, AC-08: the product goal and target, the model's line, the Explorer from the start on the lever wall, the model's three ticked, the table and Next", async () => {
    const user = userEvent.setup();
    const productId = await product();
    render(<IdeatePage productId={productId} />);
    const pinned = await screen.findByRole("article", { name: "Target opportunity" });
    expect(pinned.textContent).toContain("I can't tell if there are free spots.");
    expect(within(pinned).getByLabelText("Guardrails").textContent).toContain("It must not push traffic onto the neighbors' streets");
    // CHG-052: C3 Solutions, with less text: no tip, no note under the goal.
    expect(screen.getByRole("heading", { name: "C3 Solutions" })).toBeTruthy();
    expect(screen.getByLabelText("Product goal").textContent).not.toContain("every option");
    expect(screen.queryByText(/Pick three that solve the target in different ways/)).toBeNull();
    // The model's How-might-we line, marked as such.
    const hmw = await screen.findByLabelText("How might we");
    await waitFor(() => expect(hmw.textContent).toMatch(/^How might we/));
    expect(within(hmw).getByText("written by the model")).toBeTruthy();
    // The Explorer's ideas from the start, one per column (simulated), ticked as the model's pick.
    const wall = screen.getByRole("table", { name: "Ideas" });
    await waitFor(() => expect(within(wall).getAllByLabelText(/^Idea: /).filter((c) => c.className.includes("by-explorer"))).toHaveLength(3));
    expect(within(wall).queryByText("Explorer")).toBeNull(); // CHG-052: the colour says it
    for (const col of ["Knowing what they have", "In the moment", "Before it happens"]) expect(within(within(wall).getByRole("cell", { name: col })).getAllByLabelText(/^Idea: /).length).toBeGreaterThan(0);
    await waitFor(() => expect(within(wall).getAllByText("Model's pick")).toHaveLength(3));
    expect((within(wall).getAllByRole("checkbox") as HTMLInputElement[]).filter((c) => c.checked)).toHaveLength(3);
    // CHG-042b: the critic places the stakeholder's idea (here in Decision) and says what it answers; it stays unticked.
    // CHG-052: what an idea answers folds behind "quote".
    expect(within(wall).getAllByRole("button", { name: "quote" }).length).toBe(4);
    await user.click(within(wall).getAllByRole("button", { name: "quote" })[0]!);
    expect(within(wall).getAllByText(/^“.*”/).length).toBeGreaterThan(0);
    // CHG-052: the model's pick once, above the wall, with its reason on request.
    const pickLine = screen.getByLabelText("The model's pick");
    expect(pickLine.textContent).toContain("Chosen: 3 of 3");
    await user.click(within(pickLine).getByRole("button", { name: "Why?" }));
    expect(pickLine.textContent).toContain("Could be wrong if:");
    expect(screen.queryByLabelText("From the interviews · place them")).toBeNull();
    const seed = within(within(wall).getByRole("cell", { name: "In the moment" })).getByLabelText("Idea: Signs to free spaces on each level");
    expect((within(seed).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    await user.selectOptions(within(seed).getByLabelText(/^Column of /), "before");
    await waitFor(() => expect(within(within(screen.getByRole("table", { name: "Ideas" })).getByRole("cell", { name: "Before it happens" })).getByLabelText("Idea: Signs to free spaces on each level")).toBeTruthy());
    // The trio adds its own idea in a column.
    const decision = within(screen.getByRole("table", { name: "Ideas" })).getByRole("cell", { name: "In the moment" });
    await user.click(within(decision).getByRole("button", { name: "+ Add an idea" }));
    await user.type(within(decision).getByLabelText("New idea"), "A sign at the entrance with the free levels");
    await user.selectOptions(within(decision).getByLabelText("Who wrote it"), "PM");
    await user.click(within(decision).getByRole("button", { name: "Add" }));
    const own = await screen.findByLabelText("Idea: A sign at the entrance with the free levels");
    expect(own.className).toContain("by-team");
    expect(within(own).getByText("PM")).toBeTruthy();
    // Owner 2026-11-17: the three solutions as a short list, each opening its own page; then on to Assumptions.
    const list = await screen.findByRole("list", { name: "The three solutions" });
    await waitFor(() => expect(within(list).queryByText(/drafting/)).toBeNull());
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getAllByRole("link", { name: "Open →" })[0]!.getAttribute("href")).toMatch(/^#\/solutions\//);
    expect(screen.queryByText("Story map")).toBeNull();
    expect(screen.getByRole("link", { name: "Next: Assumptions →" }).getAttribute("href")).toBe(`#/products/${productId}/c4`);
    // CHG-042b: the independence line.
    expect(screen.getByRole("status", { name: "Independence" }).textContent).toBe("✓ Each one can be built without the others");
  });

  it("AC-04, AC-05, AC-07: the solution page shows the draft as suggested, the guardrail warning, and edits", async () => {
    const user = userEvent.setup();
    const productId = await product();
    let board = await call<IdeationBoard>("POST", `/api/products/${productId}/ideas`, { text: "Let drivers park on the neighbors' streets when it is full", type: "process" });
    const idea = board.ideas.find((i) => i.origin === "team")!;
    board = await call<IdeationBoard>("PATCH", `/api/ideas/${idea.id}`, { chosen: true });
    const solutionId = board.ideas.find((i) => i.id === idea.id)!.solutionId!;
    render(<SolutionPage solutionId={solutionId} />);
    const how = await screen.findByRole("generic", { name: "How it solves" });
    expect(within(how).getByText("suggested")).toBeTruthy();
    expect((await screen.findByRole("status", { name: "Guardrails check" })).textContent).toContain("“It must not push traffic onto the neighbors' streets”");
    const map = screen.getByRole("generic", { name: "Story map" });
    expect(within(map).getAllByText("suggested")).toHaveLength(4);

    await user.click(within(how).getByRole("button", { name: "Edit" }));
    await user.clear(within(how).getByLabelText("How it solves"));
    await user.type(within(how).getByLabelText("How it solves"), "In my own words");
    await user.click(within(how).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(screen.getByRole("generic", { name: "How it solves" })).queryByText("suggested")).toBeNull());
    await user.type(screen.getByLabelText("New step"), "They walk in");
    await user.click(screen.getByRole("button", { name: "Add step" }));
    expect(await within(screen.getByRole("generic", { name: "Story map" })).findByText(/They walk in/)).toBeTruthy();
  });
});
