// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { ProductTreePage } from "../../src/web/pages/ProductTree.tsx";

/** CHG-013a on screen: the complete OST in the product tree. Test names carry the spec's AC ids. */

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

/** A product with one user opportunity and, unless asked not to, it as the target. */
async function product(withTarget = true): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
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

/** A target with one chosen and one unchosen idea; the chosen one has a test-first and an unmapped assumption. */
async function fullProduct(): Promise<{ productId: string; solutionId: string }> {
  const productId = await product();
  await call<IdeationBoard>("POST", `/api/products/${productId}/ideas`, { text: "An app that books a space", type: "digital" });
  let board = await call<IdeationBoard>("POST", `/api/products/${productId}/ideas`, { text: "A live map at the entrance", type: "digital" });
  const idea = board.ideas.find((i) => i.text === "A live map at the entrance")!;
  board = await call<IdeationBoard>("PATCH", `/api/ideas/${idea.id}`, { chosen: true });
  const solutionId = board.ideas.find((i) => i.id === idea.id)!.solutionId!;
  const add = async (text: string) =>
    (await call<{ addedId: string }>("POST", `/api/products/${productId}/assumptions`, { solutionId, text, category: "desirability", origin: "team", exercise: "check" })).addedId;
  const first = await add("Drivers trust a live map");
  await add("Drivers look at screens when parking");
  await call("PUT", `/api/assumptions/${first}/position`, { importance: "high", evidence: "little" });
  await call("PUT", `/api/assumptions/${first}/test-first`, { testFirst: true });
  return { productId, solutionId };
}

describe("product tree with the complete OST (CHG-013a)", () => {
  it("AC-02: Simple shows the target, its chosen solution and its test-first assumption only", async () => {
    const { productId } = await fullProduct();
    render(<ProductTreePage productId={productId} />);
    const solution = await screen.findByRole("listitem", { name: "Solution: A live map at the entrance" });
    expect(screen.getByText("Target")).toBeTruthy();
    expect(within(solution).getByText("Chosen")).toBeTruthy();
    expect(within(solution).getByRole("listitem", { name: "Assumption: Drivers trust a live map" })).toBeTruthy();
    expect(within(solution).getByText("Test first")).toBeTruthy();
    expect(screen.queryByText("Drivers look at screens when parking")).toBeNull();
    expect(screen.queryByText("An app that books a space")).toBeNull();
  });

  it("AC-01, AC-09: Full adds the unchosen idea and every assumption with its quadrant; items link to their pages", async () => {
    const { productId, solutionId } = await fullProduct();
    render(<ProductTreePage productId={productId} />);
    await screen.findByRole("listitem", { name: "Solution: A live map at the entrance" });
    await userEvent.click(screen.getByRole("button", { name: "Full" }));
    const solutions = screen.getByRole("list", { name: "Solutions" });
    const names = within(solutions)
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label"))
      .filter((n) => n?.startsWith("Solution:"));
    expect(names).toEqual(["Solution: A live map at the entrance", "Solution: An app that books a space"]);
    const unmapped = screen.getByRole("listitem", { name: "Assumption: Drivers look at screens when parking" });
    expect(within(unmapped).getByText("not mapped")).toBeTruthy();
    const mapped = screen.getByRole("listitem", { name: "Assumption: Drivers trust a live map" });
    expect(within(mapped).getByRole("link", { name: "important, little evidence" }).getAttribute("href")).toBe(`#/products/${productId}/map/${solutionId}`);
    expect(within(mapped).getByRole("link", { name: "Drivers trust a live map" }).getAttribute("href")).toBe(`#/products/${productId}/assumptions/${solutionId}`);
    expect(screen.getByRole("link", { name: "A live map at the entrance" }).getAttribute("href")).toBe(`#/solutions/${solutionId}`);
    expect(screen.getByRole("link", { name: "An app that books a space" }).getAttribute("href")).toBe(`#/products/${productId}/ideate`);
  });

  it("AC-06: an earlier target is marked and its branch is collapsed", async () => {
    const { productId } = await fullProduct();
    // A second user opportunity becomes the new target.
    const ben = (await call("POST", `/api/products/${productId}/sessions`, { person: "Ben", trigger: "T", entryBlock: "B" })).session.id;
    for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${ben}/next`);
    await call("POST", `/api/sessions/${ben}/answers`, { answer: "The exit queue never moves", ownQuestion: "Leaving takes too long." });
    await mergeAll(ben);
    const level = await call<{ rows: { nodeId: string; text: string }[] }>("GET", `/api/products/${productId}/prioritization?parent=none`);
    const other = level.rows.find((r) => r.text !== "I can't tell if there are free spots.");
    expect(other).toBeTruthy();
    await call("POST", `/api/products/${productId}/decisions`, { nodeId: other!.nodeId, reason: "Slower exits" });
    render(<ProductTreePage productId={productId} />);
    expect(await screen.findByText("Earlier target")).toBeTruthy();
    const details = screen.getByText("Solutions and assumptions of this earlier target").closest("details")!;
    expect(details.open).toBe(false);
    expect(within(details).getByText("A live map at the entrance")).toBeTruthy();
  });

  it("AC-08: with no target, the tree shows no solution branches", async () => {
    render(<ProductTreePage productId={await product(false)} />);
    expect(await screen.findByText("I can't tell if there are free spots.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Solutions" })).toBeNull();
    expect(screen.queryByText("Target")).toBeNull();
    expect(screen.queryByText("No solutions yet.")).toBeNull();
  });
});
