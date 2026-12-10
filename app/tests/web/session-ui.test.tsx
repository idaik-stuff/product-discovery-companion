// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";
import { ProductsPage } from "../../src/web/pages/Products.tsx";

let app: FastifyInstance;

/** Routes the page's fetch calls into the real server, in memory. */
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

async function newSession(entryBlock: "A" | "B" = "A") {
  const p = await api<{ id: string }>("POST", "/api/products", { name: "Mall parking" });
  const s = await api<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "Design a parking solution", entryBlock });
  return s.session.id;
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

/** Block A shows "Options" (CHG-006a); block B keeps "Suggested questions". */
function suggestionItems() {
  return within(screen.getByRole("list", { name: /^(Options|Suggested questions)$/ })).getAllByRole("listitem");
}

function optionText(li: HTMLElement): string {
  return li.querySelector(".option-text")!.textContent!;
}

/** The simulated provider drafts one proposal and three questions per block A step. */
const BLOCK_A_OPTIONS = 4;

describe("session screen", () => {
  it("AC-02 / CHG-006a AC-01: shows block A, step 0, the paragraph to say and its options", async () => {
    render(<SessionPage sessionId={await newSession("A")} />);
    expect(await screen.findByText("Step 0 · Clarify the request")).toBeTruthy();
    expect(screen.getByText("Block A", { selector: ".badge" })).toBeTruthy();
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    expect(screen.getByRole("blockquote", { name: "Say" }).textContent).toContain("what exactly we would build");
    const fallback = suggestionItems()[1]!; // CHG-016: each question is followed by its fallback
    expect(within(fallback).getByText("If no answer:")).toBeTruthy();
    expect(fallback.querySelector(".why")!.textContent).toBe("That is how this kind of request usually starts.");
  });

  it("AC-03 / CHG-029: a block B session opens at Persona (shown as step 8) with Block A's eight steps skipped", async () => {
    render(<SessionPage sessionId={await newSession("B")} />);
    expect(await screen.findByText("Step 8 · Story")).toBeTruthy();
    const tree = screen.getByRole("complementary", { name: "Session tree" });
    expect(within(tree).getAllByText("skipped")).toHaveLength(8);
    // The retired step (Solution in mind) and old Suspected pains cards are not listed when there are none.
    expect(within(tree).queryByText(/Suspected pains|Solution in mind/)).toBeNull();
  });

  it("CHG-006a AC-11: the next paragraph follows the answer", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession("A")} />);
    await screen.findByText("Step 0 · Clarify the request");
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    await user.type(screen.getByLabelText(/^Or write your own question/), "Physical or digital?");
    await user.type(screen.getByLabelText("Their answer"), "A physical car park");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await user.click(screen.getByRole("button", { name: "Next step →" }));
    expect(await screen.findByText("Step 1 · Mission and vision")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("blockquote", { name: "Say" }).textContent).toContain("A physical car park"));
  });

  it("CHG-029 AC-06, CHG-039 AC-01: Story asks the open question first, the stories under it with the leading warning, and no Add as my assumption", async () => {
    render(<SessionPage sessionId={await newSession("B")} />);
    await screen.findByText("Step 8 · Story");
    await waitFor(() => expect(suggestionItems()).toHaveLength(4));
    const [question, persona] = suggestionItems();
    expect(question!.textContent).toContain("Tell me about the last time");
    expect(within(persona!).getByLabelText("Story parts").textContent).toBe("✓ What happened✓ Step by step✓ Frictions✓ Alternatives");
    expect(question!.className).toContain("kind-question");
    expect(within(persona!).getByText("If no answer:")).toBeTruthy();
    expect(within(persona!).getByRole("img", { name: "Leads the user" })).toBeTruthy();
    expect(screen.getByRole("blockquote", { name: "Say" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add as my assumption" })).toBeNull();
  });

  it("AC-04: ticking two suggestions, then adding two answers one by one", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession()} />);
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    // A round 1 question, then the closing question (CHG-044: round 1 is one choice).
    const closing = () => within(screen.getByRole("list", { name: "To close" })).getByRole("listitem");
    const [first] = suggestionItems();
    const second = closing();
    const firstText = optionText(first!);
    const secondText = optionText(second);

    await user.click(within(first!).getByRole("checkbox"));
    await user.click(within(second).getByRole("checkbox"));
    await waitFor(() => expect(within(suggestionItems()[0]!).getByText("asking now")).toBeTruthy());
    expect(within(closing()).getByText("next")).toBeTruthy();
    expect(screen.getByText("You'll say:").parentElement!.textContent).toContain(firstText);

    await user.type(screen.getByLabelText("Their answer"), "A physical car park");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(suggestionItems()[0]!).getByText("answered")).toBeTruthy());
    expect(screen.getByText("You'll say:").parentElement!.textContent).toContain(secondText);
    expect((screen.getByLabelText("Their answer") as HTMLTextAreaElement).value).toBe("");

    await user.type(screen.getByLabelText("Their answer"), "The owner asked for it");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const tree = screen.getByRole("complementary", { name: "Session tree" });
    await waitFor(() => expect(within(tree).getAllByRole("article")).toHaveLength(2));
    expect(within(tree).getByText(`Asked: ${firstText}`)).toBeTruthy();
    expect(within(tree).getByText("A physical car park")).toBeTruthy();
  });

  it("keeps both ticks when the PM ticks two questions quickly", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession()} />);
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    const [, first, , third] = suggestionItems();
    await user.click(within(first!).getByRole("checkbox"));
    await user.click(within(third!).getByRole("checkbox"));
    await waitFor(() => expect(within(suggestionItems()[3]!).getByText("next")).toBeTruthy());
    expect(within(suggestionItems()[1]!).getByText("asking now")).toBeTruthy();
  });

  it("AC-05: an own question becomes the asked question", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession()} />);
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    await user.click(within(suggestionItems()[0]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText(/^Or write your own question/), "Physical, digital or both?");
    expect(screen.getByText("You'll say:").parentElement!.textContent).toContain("Physical, digital or both?");
    await user.type(screen.getByLabelText("Their answer"), "Both");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const tree = screen.getByRole("complementary", { name: "Session tree" });
    expect(await within(tree).findByText("Asked: Physical, digital or both?")).toBeTruthy();
    await waitFor(() => expect(suggestionItems().every((li) => !(within(li).getByRole("checkbox") as HTMLInputElement).checked)).toBe(true));
  });

  it("AC-07, AC-08 / CHG-028 AC-01: Skip and Next move on without cards; Block B follows the note, with its notice", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession()} />);
    await screen.findByText("Step 0 · Clarify the request");
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    expect(await screen.findByText("Step 1 · Mission and vision")).toBeTruthy();
    for (const name of [
      "Step 2 · Business goal",
      "Step 3 · Rationale",
      "Step 4 · Evidence today",
      "Step 5 · Product goal",
      "Step 6 · Ecosystem",
      "Step 7 · Segments and target",
    ]) {
      await user.click(screen.getByRole("button", { name: "Next step →" }));
      expect(await screen.findByText(name)).toBeTruthy();
    }
    expect(screen.queryByText(/Block B — user/)).toBeNull();
    // CHG-029 AC-05: with no player chosen, Segments and target asks for one first.
    expect(await screen.findByText(/Choose an ecosystem player at step 6 first/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next step →" }));
    expect(await screen.findByText("Step 8 · Story")).toBeTruthy();
    expect(screen.getByText(/Block B — user\./)).toBeTruthy();
    expect(screen.getByText("Block B", { selector: ".badge" })).toBeTruthy();
    expect(within(screen.getByRole("complementary", { name: "Session tree" })).queryAllByRole("article")).toHaveLength(0);
  });

  it("AC-12: on provider failure the PM can still add an own question, then Retry works", async () => {
    const user = userEvent.setup();
    await api("PUT", "/api/settings", { simulatedMode: "fail" });
    render(<SessionPage sessionId={await newSession()} />);
    expect(await screen.findByText(/Suggestions unavailable/)).toBeTruthy();

    await user.type(screen.getByLabelText(/^Or write your own question/), "What kind of parking?");
    await user.type(screen.getByLabelText("Their answer"), "A car park");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const tree = screen.getByRole("complementary", { name: "Session tree" });
    expect(await within(tree).findByText("Asked: What kind of parking?")).toBeTruthy();

    await api("PUT", "/api/settings", { simulatedMode: "normal" });
    await user.click(screen.getByRole("button", { name: "Retry suggestions" }));
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    expect(screen.queryByText(/Suggestions unavailable/)).toBeNull();
  });

  it("keeps the typed answer when saving fails", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await newSession()} />);
    await waitFor(() => expect(suggestionItems()).toHaveLength(BLOCK_A_OPTIONS));
    await user.type(screen.getByLabelText(/^Or write your own question/), "A question?");
    await user.type(screen.getByLabelText("Their answer"), "Important words");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Disk full" }), { status: 500 }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    expect(await screen.findByText("Disk full")).toBeTruthy();
    expect((screen.getByLabelText("Their answer") as HTMLTextAreaElement).value).toBe("Important words");
  });
});

describe("products screen", () => {
  it("AC-01: creates a product and lists existing ones", async () => {
    await api("POST", "/api/products", { name: "Existing product" });
    render(<ProductsPage />);
    expect(await screen.findByText("Existing product")).toBeTruthy();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("New product"), "Mall parking");
    await user.click(screen.getByRole("button", { name: "Create product" }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/products\//));
    const products = await api<{ name: string }[]>("GET", "/api/products");
    expect(products.map((p) => p.name)).toEqual(["Existing product", "Mall parking"]);
  });
});
