// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { legacyDb } from "./legacy-db.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { ProductPage } from "../../src/web/pages/Products.tsx";
import { ProductTreePage } from "../../src/web/pages/ProductTree.tsx";

/** CHG-008b on screen. Test names carry the spec's AC ids. */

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

/** Two stakeholders (a goal, a user type, two suspected pains; the second contradicts the goal) and one user who confirms a pain. */
async function product(): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const owner = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "T", entryBlock: "A" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${owner}/next`);
  await call("POST", `/api/sessions/${owner}/answers`, { answer: "Revenue first", ownQuestion: "Goal?" });
  for (let i = 0; i < 5; i++) await call("POST", `/api/sessions/${owner}/next`); // CHG-029: to Segments and target
  await call("POST", `/api/sessions/${owner}/answers`, { answer: "First-time visitors", ownQuestion: "Who?" });
  // Suspected pains from before CHG-026 (steps 7 and 8 are retired).
  db.addCard(owner, 7, "Where do they struggle?", "They circle to find a space");
  db.addCard(owner, 7, "Anything else?", "They forget where they parked");
  await mergeAll(owner);

  const marketing = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Marketing", trigger: "T", entryBlock: "A" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${marketing}/next`);
  await call("POST", `/api/sessions/${marketing}/answers`, { answer: "Not revenue first", ownQuestion: "Goal?" }); // simulated Scribe: conflict
  await mergeAll(marketing);

  const ana = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "T", entryBlock: "B" })).session.id;
  for (let i = 0; i < 2; i++) await call("POST", `/api/sessions/${ana}/next`);
  await call("POST", `/api/sessions/${ana}/answers`, { answer: "Yes", ownQuestion: "They circle to find a space" }); // same as the suspected pain
  await mergeAll(ana);
  return p.id;
}

describe("product tree, CHG-008b", () => {
  it("AC-01, AC-03: suspected pains have their own group with their state", async () => {
    render(<ProductTreePage productId={await product()} />);
    const group = await screen.findByRole("generic", { name: "What stakeholders suspected" });
    const heard = within(group).getByLabelText("They circle to find a space");
    expect(within(heard).getByText("heard from 1 user").getAttribute("title")).toBe("“Yes” — Ana");
    expect(within(heard).getByText("1 of 1 users")).toBeTruthy();
    expect(within(within(group).getByLabelText("They forget where they parked")).getByText("not heard yet")).toBeTruthy();
  });

  it("AC-07, AC-08: Contradictions shows the pair with who said each side; Mark resolved and Reopen", async () => {
    const user = userEvent.setup();
    render(<ProductTreePage productId={await product()} />);
    const pair = await screen.findByRole("generic", { name: "Contradiction" });
    expect(pair.textContent).toContain("Revenue first");
    expect(pair.textContent).toContain("Not revenue first");
    expect(pair.textContent).toContain("Owner (stakeholder)");
    expect(pair.textContent).toContain("Marketing (stakeholder)");
    expect(screen.getAllByText("in conflict")).toHaveLength(2);
    await user.click(within(pair).getByRole("button", { name: "Mark resolved" }));
    await waitFor(() => expect(screen.queryByRole("generic", { name: "Contradiction" })).toBeNull());
    expect(screen.queryAllByText("in conflict")).toHaveLength(0);
    await user.click(within(screen.getByRole("list", { name: "Resolved contradictions" })).getByRole("button", { name: "Reopen" }));
    expect(await screen.findByRole("generic", { name: "Contradiction" })).toBeTruthy();
  });

  it("AC-05: Coverage counts sessions per user type and untyped ones apart", async () => {
    render(<ProductTreePage productId={await product()} />);
    const coverage = await screen.findByRole("region", { name: "Coverage" });
    expect(coverage.textContent).toContain("First-time visitors: not interviewed yet");
    expect(coverage.textContent).toContain("No type set: 1 session");
  });

  it("AC-06: the product page sets a session's user type, and offers it for a new session", async () => {
    const user = userEvent.setup();
    const productId = await product();
    render(<ProductPage productId={productId} />);
    const select = (await screen.findByLabelText("User type of the session with Ana")) as HTMLSelectElement;
    await user.selectOptions(select, "First-time visitors");
    await waitFor(() => expect((screen.getByLabelText("User type of the session with Ana") as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("First-time visitors"));
    const tree = await call<{ coverage: { types: { sessions: number }[] } }>("GET", `/api/products/${productId}/tree`);
    expect(tree.coverage.types[0]!.sessions).toBe(1);
    expect(screen.getByLabelText("User type (optional, for coverage)")).toBeTruthy();
  });
});
