// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssumptionsBoard, IdeationBoard, SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { AssumptionsPage } from "../../src/web/pages/Assumptions.tsx";

/** CHG-011 on screen. Test names carry the spec's AC ids. */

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

async function call<T = SessionView>(method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: object): Promise<T> {
  return (await app.inject({ method, url, ...(payload ? { payload } : {}) })).json() as T;
}

async function mergeAll(id: string) {
  await call("POST", `/api/sessions/${id}/close`);
  const review = await call<{ items: { cardId: string }[] }>("POST", `/api/sessions/${id}/merge`);
  for (const i of review.items) await call("PATCH", `/api/sessions/${id}/merge/items/${i.cardId}`, { decision: "accepted" });
  await call("POST", `/api/sessions/${id}/merge/finish`);
}

/** A product with the step 4 "no data" belief and, unless asked not to, a target opportunity. */
async function product(withTarget = true): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const owner = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "T", entryBlock: "A" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${owner}/next`);
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${owner}/next`);
  await call("POST", `/api/sessions/${owner}/suggestions`);
  await call("POST", `/api/sessions/${owner}/ticks`, { index: 2 }); // the simulated step 4: two questions, then "no data"
  await call("POST", `/api/sessions/${owner}/answers`, { answer: "Agreed" });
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

/** A product with a target, and one chosen solution whose story map is drafted. */
async function chosenSolution(): Promise<{ productId: string; solutionId: string }> {
  const productId = await product();
  let board = await call<IdeationBoard>("POST", `/api/products/${productId}/ideas`, { text: "A live map at the entrance", type: "digital" });
  const idea = board.ideas.find((i) => i.origin === "team")!;
  board = await call<IdeationBoard>("PATCH", `/api/ideas/${idea.id}`, { chosen: true });
  const solutionId = board.ideas.find((i) => i.id === idea.id)!.solutionId!;
  await call("GET", `/api/solutions/${solutionId}`);
  return { productId, solutionId };
}

describe("assumptions screen (CHG-011)", () => {
  it("with no chosen solution, the page sends the PM to ideation", async () => {
    const productId = await product();
    render(<AssumptionsPage productId={productId} />);
    expect((await screen.findByRole("link", { name: "Go to ideation →" })).getAttribute("href")).toBe(`#/products/${productId}/ideate`);
  });

  it("AC-01, AC-06: the Guide panel is hidden until asked; an added suggestion sits under its step, just added", async () => {
    const user = userEvent.setup();
    const { productId } = await chosenSolution();
    render(<AssumptionsPage productId={productId} />);
    expect((await screen.findByRole("article", { name: "Solution" })).textContent).toContain("A live map at the entrance");
    expect(screen.queryAllByLabelText(/^Guide for/)).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Show Guide suggestions" }));
    const boxes = await screen.findAllByLabelText(/^Guide for/);
    const steps = screen.getAllByRole("listitem", { name: /^Step: / });
    expect(boxes).toHaveLength(steps.length);
    expect(within(screen.getByLabelText("Guide line checks")).getAllByRole("button", { name: "Add" })).toHaveLength(2);
    await user.click(within(boxes[0]!).getByRole("button", { name: "Add" }));
    const added = await within(screen.getAllByRole("listitem", { name: /^Step: / })[0]!).findByText("just added");
    expect(added.closest("li")!.textContent).toContain("(Guide)");
    expect(within(screen.getAllByLabelText(/^Guide for/)[0]!).getByText("All added.")).toBeTruthy();
  });

  it("AC-05: the Devil's Advocate waits for a team reason, then shows its reasons", async () => {
    const user = userEvent.setup();
    const { productId } = await chosenSolution();
    render(<AssumptionsPage productId={productId} />);
    const devil = await screen.findByRole("button", { name: "Show the Devil's Advocate" });
    expect((devil as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Available once the team has written at least one reason.")).toBeTruthy();
    await user.type(screen.getByLabelText("A reason it failed"), "Drivers never looked at the map");
    await user.selectOptions(screen.getByLabelText("Category for: A reason it failed"), "usability");
    await user.click(within(screen.getByLabelText("A reason it failed").closest("form")!).getByRole("button", { name: "Add" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Show the Devil's Advocate" }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Show the Devil's Advocate" }));
    const panel = await screen.findByLabelText("Devil's Advocate");
    expect(within(panel).getAllByRole("button", { name: "Add" })).toHaveLength(3);
  });

  it("AC-03, AC-04: converge names missing categories; a strategy assumption is offered and added", async () => {
    const user = userEvent.setup();
    const { productId } = await chosenSolution();
    render(<AssumptionsPage productId={productId} />);
    const offers = await screen.findByLabelText("Unconfirmed strategy");
    expect(offers.textContent).toContain("No data yet on: the problem itself; how often it happens. They are beliefs to check.");
    expect(screen.getByLabelText("Coverage").textContent).toBe("Missing categories: Desirability, Usability, Feasibility, Viability, Ethics.");
    await user.click(within(offers).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByLabelText("Unconfirmed strategy")).toBeNull());
    expect(screen.getByLabelText("Coverage").textContent).toBe("Missing categories: Desirability, Usability, Feasibility, Ethics.");
    const item = screen.getByRole("listitem", { name: "No data yet on: the problem itself; how often it happens. They are beliefs to check." });
    expect(within(item).getByText("Strategy")).toBeTruthy();
  });

  it("AC-08: an assumption linked to two solutions is marked test once", async () => {
    const { productId, solutionId } = await chosenSolution();
    let board = await call<IdeationBoard>("POST", `/api/products/${productId}/ideas`, { text: "Staff wave cars in", type: "process" });
    board = await call<IdeationBoard>("PATCH", `/api/ideas/${board.ideas.find((i) => i.text === "Staff wave cars in")!.id}`, { chosen: true });
    const other = board.ideas.find((i) => i.text === "Staff wave cars in")!.solutionId!;
    const { addedId } = await call<{ addedId: string }>("POST", `/api/products/${productId}/assumptions`, { solutionId, text: "Drivers trust what they are told", category: "desirability", origin: "team", exercise: "check" });
    await call<AssumptionsBoard>("PUT", `/api/assumptions/${addedId}/solutions/${other}`, { linked: true });
    render(<AssumptionsPage productId={productId} />);
    const item = await screen.findByRole("listitem", { name: "Drivers trust what they are told" });
    expect(within(item).getByText("test once")).toBeTruthy();
    expect((within(item).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  });
});
