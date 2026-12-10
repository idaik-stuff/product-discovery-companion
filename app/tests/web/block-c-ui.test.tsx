// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeationBoard, MergeReview, SessionView, WallView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { WallPage } from "../../src/web/pages/Wall.tsx";
import { PrioritizePage } from "../../src/web/pages/Prioritize.tsx";
import { C4Page } from "../../src/web/pages/C4.tsx";
import { MvpPage } from "../../src/web/pages/Mvp.tsx";
import { withoutBoard } from "../helpers.ts";

// CHG-040a: these tests walk steps 16 to 18 as sessions from before the trio's board did.
withoutBoard();

/** CHG-030: Block C on screen: the wall, the bar, "Choose as target", the comparison and the MVP. */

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

async function call<T>(method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object): Promise<T> {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return res.json() as T;
}

/** A product after Blocks A and B with one interview merged: goal, player, target segment, stages, pains, Prioritize. */
async function product(): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Fridge" });
  const id = (await call<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "A smart fridge", entryBlock: "A" })).session.id;
  await call("PUT", `/api/sessions/${id}/user-person`, { person: "Ana" }); // CHG-034: Block B follows
  const react = async (index: number, answer = "Yes") => {
    await call("POST", `/api/sessions/${id}/ticks`, { index });
    return call<SessionView>("POST", `/api/sessions/${id}/answers`, { answer });
  };
  let v = await call<SessionView>("GET", `/api/sessions/${id}`);
  while (v.currentStep < 5) v = await call<SessionView>("POST", `/api/sessions/${id}/next`);
  await call("POST", `/api/sessions/${id}/answers`, { answer: "Help families waste less food", ownQuestion: "What should people do?" });
  v = await call<SessionView>("POST", `/api/sessions/${id}/next`);
  while (v.currentStep < 19) {
    v = await call<SessionView>("POST", `/api/sessions/${id}/suggestions`);
    const s = v.steps[v.currentStep]!.suggestions ?? [];
    const proposals = s.filter((o) => o.kind === "hypothesis");
    if (v.currentStep === 18) {
      await react(proposals[0]!.index, "Every week");
      await react(proposals.at(-1)!.index, "Yes, that one first");
    } else if (v.currentStep === 16 || v.currentStep === 17) {
      await react(proposals[0]!.index);
      await react(proposals[1]!.index);
    } else if (proposals[0]) await react(proposals[0].index);
    v = await call<SessionView>("POST", `/api/sessions/${id}/next`);
  }
  await call("POST", `/api/sessions/${id}/close`);
  const review = await call<MergeReview>("POST", `/api/sessions/${id}/merge`);
  for (const i of review.items) await call("PATCH", `/api/sessions/${id}/merge/items/${i.cardId}`, { decision: "accepted" });
  await call("POST", `/api/sessions/${id}/merge/finish`);
  return p.id;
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

describe("Block C on screen (CHG-030)", () => {
  it("AC-01, AC-04: the wall shows the outcome, the segment and the pains with their numbers; the bar marks C1", async () => {
    const productId = await product();
    render(<WallPage productId={productId} />);
    expect(await screen.findByRole("heading", { name: "The wall" })).toBeTruthy();
    expect(within(screen.getByLabelText("Desired outcome")).getByText("Help families waste less food")).toBeTruthy();
    const top = await waitFor(() => document.querySelector(".postit-pain .tag-top")!);
    expect(top.textContent).toBe("top pain for 1");
    expect(screen.getAllByRole("list", { name: "Frequency and severity" })[0]!.textContent).toContain("Ana: Weekly; Medium"); // CHG-034: the user named in Block B
    const bar = screen.getByRole("navigation", { name: "Product" }); // CHG-049: the product bar
    expect(within(bar).getByText(/C1 Wall/).getAttribute("aria-current")).toBe("step");
    await waitFor(() => expect(within(bar).getByText(/C1 Wall/).textContent).toContain("✓"));
  });

  it("AC-03: with no pain points yet, the wall says so and links to the sessions", async () => {
    const p = await call<{ id: string }>("POST", "/api/products", { name: "Empty" });
    render(<WallPage productId={p.id} />);
    expect(await screen.findByText(/No pain points yet/)).toBeTruthy();
  });

  it("AC-02: Choose as target opens Prioritization on that pain, selected, with its Choose form open", async () => {
    const productId = await product();
    const wall = await call<WallView>("GET", `/api/products/${productId}/wall`);
    const pain = wall.stages.flatMap((s) => s.pains).find((p) => p.topFor > 0)!;
    render(<PrioritizePage productId={productId} focusNodeId={pain.nodeId} />);
    const row = await screen.findByRole("row", { name: pain.text });
    await waitFor(() => expect(row.getAttribute("aria-selected")).toBe("true"));
    expect(within(row).getByText(/Top pain for 1 user/)).toBeTruthy();
  });

  it("CHG-053: step 1 is a table with the model's suggestion in each cell; + add makes it the trio's; Next leads to step 2", async () => {
    const user = userEvent.setup();
    const productId = await product();
    const wall = await call<WallView>("GET", `/api/products/${productId}/wall`);
    const pain = wall.stages.flatMap((s) => s.pains).find((p) => p.topFor > 0)!;
    await call("POST", `/api/products/${productId}/decisions`, { nodeId: pain.nodeId, reason: "It came first" });
    await call("POST", `/api/products/${productId}/ideas`, { text: "A shared list on the fridge door that everyone updates", type: "physical" });
    let board = await call<IdeationBoard>("GET", `/api/products/${productId}/ideation`);
    for (const i of board.ideas) board = await call<IdeationBoard>("PATCH", `/api/ideas/${i.id}`, { chosen: true });
    const solutionId = board.ideas.find((i) => i.chosen)!.solutionId!;
    for (const text of ["They open the fridge", "They read the list"]) await call("POST", `/api/solutions/${solutionId}/steps`, { text });

    render(<C4Page productId={productId} />);
    expect((await screen.findByRole("tab", { name: "1 · What must be true" })).getAttribute("aria-selected")).toBe("true");
    const table = await screen.findByRole("table", { name: "Assumptions" });
    expect(within(table).getByText("A shared list on the fridge…")).toBeTruthy(); // the short name
    expect(within(table).queryByText(/none yet/)).toBeNull();
    expect(screen.queryByLabelText("From the Explorer")).toBeNull();
    const sug = await within(table).findByLabelText("Suggestion: People will do this step: They open the fridge", {}, { timeout: 4000 });
    await user.click(within(sug).getByRole("button", { name: "+ add" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Assumptions" })).getByText("People will do this step: They open the fridge").closest("ul")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Next: which are risky →" }));
    expect(screen.getByRole("tab", { name: "2 · Which are risky" }).getAttribute("aria-selected")).toBe("true");
  });

  it("AC-05, AC-06 (CHG-043): C4 rates the options on impact and effort, going forward makes the MVP, and C5 shows its draft and the closing line", async () => {
    const user = userEvent.setup();
    const productId = await product();
    const wall = await call<WallView>("GET", `/api/products/${productId}/wall`);
    const pain = wall.stages.flatMap((s) => s.pains).find((p) => p.topFor > 0)!;
    await call("POST", `/api/products/${productId}/decisions`, { nodeId: pain.nodeId, reason: "It came first" });
    for (const [text, type] of [["A camera inside", "physical"], ["A shared list", "digital"]] as const) await call("POST", `/api/products/${productId}/ideas`, { text, type });
    let board = await call<IdeationBoard>("GET", `/api/products/${productId}/ideation`);
    for (const i of board.ideas) board = await call<IdeationBoard>("PATCH", `/api/ideas/${i.id}`, { chosen: true });
    for (const r of board.comparison) await call("GET", `/api/solutions/${r.solutionId}`);

    // CHG-043: impact and effort break the tie in C4's experiments; going forward makes the MVP, drafted in C5.
    render(<C4Page productId={productId} />);
    await user.click(await screen.findByRole("tab", { name: "3 · Test them" }));
    const table = await screen.findByRole("table", { name: "Experiments" });
    expect((within(table).getByLabelText("Impact of A shared list") as HTMLSelectElement).value).toBe("High");
    expect(within(table).getAllByText("suggested").length).toBeGreaterThanOrEqual(2);
    await user.click(within(table).getByLabelText("Go forward with A shared list"));
    await user.type(screen.getByLabelText("Why this one"), "Cheapest to try");
    await user.click(screen.getByRole("button", { name: "Go forward with this solution → MVP" }));
    await waitFor(() => expect(window.location.hash).toBe(`#/products/${productId}/mvp`));
    cleanup();
    render(<MvpPage productId={productId} />);
    // CHG-046: C5 is the intent.md, drafted once, clean (nothing says who wrote what), edited and downloaded.
    const editor = (await screen.findByLabelText("intent.md")) as HTMLTextAreaElement;
    expect(editor.value).toMatch(/^---\nid: INTENT-001\ntitle: "A shared list"\nstatus: draft # draft \| approved\nowner: "" # name or role of the person responsible\n---\n\n# Intent: A shared list\n/);
    for (const h of ["## 0. Context", "## 1. Value proposition and goal", '## 2. Core features (the "yes")', '## 3. Explicit exclusions (the "no")', "## 4. Success metrics", "## 5. Risks and assumptions", "## 6. Timebox and resources", "## Decision trail"]) {
      expect(editor.value).toContain(h);
    }
    expect(editor.value).toContain("Kept, not now: A camera inside");
    expect(editor.value).toMatch(/solution going forward: “A shared list”, because: Cheapest to try/);
    expect(editor.value).not.toMatch(/suggested|written by|the model/i);
    expect(screen.queryByText("suggested")).toBeNull();
    expect(screen.getByRole("status", { name: "Experiments" }).textContent).toContain("No experiments for this solution yet");
    await user.type(editor, "{Control>}{End}{/Control}\nOur own line.");
    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(within(screen.getByLabelText("Preview")).getByRole("heading", { level: 2, name: "0. Context" })).toBeTruthy();
    const header = screen.getByRole("table", { name: "Header" });
    expect(within(header).getAllByRole("row").map((r) => r.textContent)).toEqual(["idINTENT-001", "titleA shared list", "statusdraft", "owner—"]);
    await waitFor(async () => expect((await call<{ document: { text: string } }>("GET", `/api/products/${productId}/intent-md`)).document.text).toMatch(/Our own line\.$/));
  });
});
