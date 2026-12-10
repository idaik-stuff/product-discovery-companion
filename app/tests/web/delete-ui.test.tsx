// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { ProductPage, ProductsPage } from "../../src/web/pages/Products.tsx";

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
    return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
  });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await app.close();
});

async function product(name: string, sessions: string[] = []) {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name } })).json() as { id: string };
  for (const person of sessions) {
    await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person, trigger: "T", entryBlock: "A" } });
  }
  return p.id;
}

const productNames = async () => ((await app.inject({ method: "GET", url: "/api/products" })).json() as { name: string }[]).map((p) => p.name);

describe("delete in the UI", () => {
  it("asks first; Cancel deletes nothing", async () => {
    await product("Test product", ["A"]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<ProductsPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Delete product Test product" }));
    expect(confirm).toHaveBeenCalledWith('Delete the product "Test product" and all its sessions? This cannot be undone.');
    expect(await productNames()).toEqual(["Test product"]);
  });

  it("deletes a product from the list after confirming", async () => {
    await product("Keep");
    await product("Test product", ["A", "B"]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<ProductsPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Delete product Test product" }));
    await waitFor(() => expect(screen.queryByText("Test product")).toBeNull());
    expect(await productNames()).toEqual(["Keep"]);
  });

  it("on the product page: deletes one session, then the product, saying how many sessions", async () => {
    const id = await product("Test product", ["Ana", "Luis"]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    render(<ProductPage productId={id} />);
    await user.click(await screen.findByRole("button", { name: "Delete session with Ana" }));
    await waitFor(() => expect(screen.queryByText(/^Ana —/)).toBeNull());
    expect(screen.getByText(/^Luis —/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Delete product" }));
    expect(confirm).toHaveBeenLastCalledWith('Delete the product "Test product" and its 1 session? This cannot be undone.');
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    expect(await productNames()).toEqual([]);
  });
});
