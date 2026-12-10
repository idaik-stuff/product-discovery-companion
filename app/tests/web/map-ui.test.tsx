// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { MapPage } from "../../src/web/pages/Map.tsx";

/** CHG-012 on screen. Test names carry the spec's AC ids. */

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

/** A product with a guardrail and, unless asked not to, a target opportunity. */
async function product(withTarget = true): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const owner = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "T", entryBlock: "A" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${owner}/next`);
  await call("POST", `/api/sessions/${owner}/answers`, { answer: "Agreed", ownQuestion: "It must not push traffic onto the neighbors' streets" });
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

async function assumption(productId: string, solutionId: string, text: string): Promise<string> {
  return (await call<{ addedId: string }>("POST", `/api/products/${productId}/assumptions`, { solutionId, text, category: "desirability", origin: "team", exercise: "check" })).addedId;
}

describe("assumption map screen (CHG-012)", () => {
  it("with no chosen solution, the page sends the PM to ideation", async () => {
    render(<MapPage productId={await product()} />);
    expect(await screen.findByRole("link", { name: "Go to ideation →" })).toBeTruthy();
  });

  it("AC-01, AC-03, AC-02: unplaced first; selecting shows the user quote and the suggested side; placing moves it", async () => {
    const user = userEvent.setup();
    const { productId, solutionId } = await chosenSolution();
    await assumption(productId, solutionId, "Drivers drove round looking for spaces");
    render(<MapPage productId={productId} />);
    const unplaced = await screen.findByRole("list", { name: "Not placed yet" });
    expect(within(screen.getByRole("region", { name: "Test first candidates" })).queryAllByRole("listitem")).toHaveLength(0);
    await user.click(within(unplaced).getByRole("button", { name: "Drivers drove round looking for spaces" }));
    const panel = await screen.findByRole("complementary", { name: "Selected assumption" });
    expect(await within(panel).findByText(/I drove round for ages/)).toBeTruthy();
    expect(within(panel).getByLabelText("Suggestion").textContent).toContain("Some evidence");
    await user.click(within(panel).getByRole("button", { name: "Important · some evidence (suggested side)" }));
    const quadrant = screen.getByRole("region", { name: "Important, some evidence" });
    expect(await within(quadrant).findByRole("listitem", { name: "Drivers drove round looking for spaces" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Not placed yet" })).toBeNull();
  });

  it("AC-06, AC-08, AC-07: no evidence suggests little; test first only top-left; Done mapping warns below two", async () => {
    const user = userEvent.setup();
    const { productId, solutionId } = await chosenSolution();
    await assumption(productId, solutionId, "Drivers will pay for a reserved space");
    render(<MapPage productId={productId} />);
    await user.click(await screen.findByRole("button", { name: "Drivers will pay for a reserved space" }));
    const panel = await screen.findByRole("complementary", { name: "Selected assumption" });
    expect(await within(panel).findByText("No evidence found.")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Important · little evidence (suggested side)" }));
    const first = screen.getByRole("region", { name: "Test first candidates" });
    await user.click(await within(first).findByRole("checkbox", { name: "Test first" }));
    await waitFor(() => expect((within(screen.getByRole("region", { name: "Test first candidates" })).getByRole("checkbox") as HTMLInputElement).checked).toBe(true));
    await user.click(screen.getByRole("button", { name: "Done mapping" }));
    const out = screen.getByRole("region", { name: "Test first" });
    expect(within(out).getByRole("status").textContent).toContain("“A live map at the entrance” has 1 test-first assumption. Two or three per solution is usual");
    expect(within(out).getByText("Drivers will pay for a reserved space")).toBeTruthy();
    await user.click(within(screen.getByRole("complementary", { name: "Selected assumption" })).getByRole("button", { name: "Less important · little evidence (suggested side)" }));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Less important, little evidence" })).queryByRole("checkbox")).toBeNull());
  });
});
