// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { legacyDb } from "./legacy-db.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { PrioritizePage } from "../../src/web/pages/Prioritize.tsx";
import { ProductTreePage } from "../../src/web/pages/ProductTree.tsx";

/** CHG-009 on screen. Test names carry the spec's AC ids. */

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

async function user(productId: string, person: string, statements: string[]) {
  const id = (await call("POST", `/api/products/${productId}/sessions`, { person, trigger: "T", entryBlock: "B" })).session.id;
  await call("POST", `/api/sessions/${id}/next`);
  await call("POST", `/api/sessions/${id}/answers`, { answer: "Arriving on Saturday", ownQuestion: "Walk me through arriving?" });
  await call("POST", `/api/sessions/${id}/next`); // CHG-029: Journey, then Pain points
  for (const s of statements) await call("POST", `/api/sessions/${id}/answers`, { answer: `Yes, ${person}`, ownQuestion: s });
  await mergeAll(id);
}

/** A product with one moment and two opportunities (one with two users, one with one), plus a suspected pain no user heard. */
async function product(): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Mall" });
  const owner = (await call("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "T", entryBlock: "A" })).session.id;
  db.addCard(owner, 7, "Where do they struggle?", "They forget where they parked"); // a suspected pain from before CHG-026
  await mergeAll(owner);
  await user(p.id, "Ana", ["I can't tell if there are free spots."]);
  await user(p.id, "Ben", ["I can't tell if there are free spots.", "The ramp is too steep."]);
  return p.id;
}

describe("prioritization screen (CHG-009)", () => {
  it("AC-01, AC-02, AC-04: drill from the moment to compare its siblings; '?' cells; a suspected pain cannot be chosen", async () => {
    const user = userEvent.setup();
    render(<PrioritizePage productId={await product()} />);
    const suspected = await screen.findByRole("row", { name: "They forget where they parked" });
    expect((within(suspected).getByRole("button", { name: "Choose" }) as HTMLButtonElement).disabled).toBe(true);
    expect(suspected.textContent).toContain("at least one user quote");
    await user.click(within(screen.getByRole("list", { name: "Moments" })).getByRole("button", { name: "Arriving on Saturday" }));
    const spots = await screen.findByRole("row", { name: "I can't tell if there are free spots." });
    expect(screen.getByRole("navigation", { name: "Path" }).textContent).toContain("Arriving on Saturday");
    expect(screen.getAllByRole("row")).toHaveLength(3); // header + the two siblings
    expect(within(spots).getAllByText("2 of 2 users").length).toBeGreaterThan(0); // the counter (and the Size hint)
    expect(within(spots).getAllByText("?").length).toBeGreaterThan(0); // no Block A goal or alternatives here
    expect(within(screen.getByRole("row", { name: "The ramp is too steep." })).getByText("thin evidence")).toBeTruthy();
  });

  it("AC-03, AC-06: Choose needs a reason; the log shows the decision and keeps a superseded one", async () => {
    const user = userEvent.setup();
    const productId = await product();
    render(<PrioritizePage productId={productId} />);
    await user.click(await within(await screen.findByRole("list", { name: "Moments" })).findByRole("button", { name: "Arriving on Saturday" }));
    const spots = await screen.findByRole("row", { name: "I can't tell if there are free spots." });
    await user.click(within(spots).getByRole("button", { name: "Choose" }));
    expect((within(spots).getByRole("button", { name: "Save choice" }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(within(spots).getByLabelText("Why this one? (one sentence)"), "Both users feel it");
    await user.click(within(spots).getByRole("button", { name: "Save choice" }));
    const log = await screen.findByRole("generic", { name: "Decision log" });
    await waitFor(() => expect(log.textContent).toContain("Both users feel it"));
    expect(within(screen.getByRole("row", { name: "I can't tell if there are free spots." })).getByText("target")).toBeTruthy();

    const ramp = screen.getByRole("row", { name: "The ramp is too steep." });
    await user.click(within(ramp).getByRole("button", { name: "Choose" }));
    await user.type(within(ramp).getByLabelText("Why this one? (one sentence)"), "Cheaper to test");
    await user.click(within(ramp).getByRole("button", { name: "Save choice" }));
    await waitFor(() => expect(within(screen.getByRole("generic", { name: "Decision log" })).getByText("superseded")).toBeTruthy());
  });

  it("AC-07: a rating is saved and shown again", async () => {
    const user = userEvent.setup();
    render(<PrioritizePage productId={await product()} />);
    await user.click(await within(await screen.findByRole("list", { name: "Moments" })).findByRole("button", { name: "Arriving on Saturday" }));
    await screen.findByRole("row", { name: "I can't tell if there are free spots." });
    await user.selectOptions(screen.getByLabelText("Size for I can't tell if there are free spots."), "high");
    await waitFor(() => expect((screen.getByLabelText("Size for I can't tell if there are free spots.") as HTMLSelectElement).value).toBe("high"));
  });

  it("AC-05: the product tree asks to review the decision when the evidence changes", async () => {
    const productId = await product();
    const level = await call<{ moments: { nodeId: string }[] }>("GET", `/api/products/${productId}/prioritization?parent=none`);
    const rows = await call<{ rows: { nodeId: string }[] }>("GET", `/api/products/${productId}/prioritization?parent=${level.moments[0]!.nodeId}`);
    await call("POST", `/api/products/${productId}/decisions`, { nodeId: rows.rows[0]!.nodeId, reason: "Both users feel it" });
    await user(productId, "Cy", ["The lifts are slow."]);
    render(<ProductTreePage productId={productId} />);
    const notice = await screen.findByRole("status", { name: "Review the decision" });
    expect(notice.textContent).toContain("2 of 2 to 2 of 3 users");
  });
});
