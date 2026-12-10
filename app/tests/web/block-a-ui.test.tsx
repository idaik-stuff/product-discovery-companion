// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { openDb } from "../../src/server/storage/db.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-006a: the Block A step shape on screen. Test names carry the spec's AC ids. */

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

async function newSession(): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Mall" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "A car park for our mall", entryBlock: "A" } })).json() as SessionView;
  return s.session.id;
}

function options() {
  return within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");
}

const addAnswer = () => screen.getByRole("button", { name: "Add answer" }) as HTMLButtonElement;
const tree = () => screen.getByRole("complementary", { name: "Session tree" });

async function openStep0() {
  const user = userEvent.setup();
  render(<SessionPage sessionId={await newSession()} />);
  await waitFor(() => expect(options()).toHaveLength(4));
  return user;
}

describe("block A step screen (CHG-006a)", () => {
  it("the paragraph to say takes one line, full text on hover; a click opens and closes it", async () => {
    const user = await openStep0();
    const say = screen.getByRole("blockquote", { name: "Say" });
    expect(say.classList.contains("one-line")).toBe(true);
    expect(say.getAttribute("title")).toBe(say.textContent);
    await user.click(say);
    expect(say.classList.contains("one-line")).toBe(false);
    expect(say.getAttribute("aria-expanded")).toBe("true");
    await user.click(say);
    expect(say.classList.contains("one-line")).toBe(true);
  });

  it("AC-01: shows the paragraph to say, then options; a proposal shows its tag and reason", async () => {
    await openStep0();
    expect(screen.getByRole("blockquote", { name: "Say" })).toBeTruthy();
    // CHG-016: step 0 lists a question, then its fallback proposal.
    const [second, first] = options();
    expect(within(first!).getByText("If no answer:")).toBeTruthy();
    expect(first!.querySelector(".why")).not.toBeNull();
    // The reason sits beside the tag, above the text the PM says.
    const head = first!.querySelector(".option-head")!;
    expect(head.querySelector(".tag-proposal")).not.toBeNull();
    expect(head.querySelector(".why")).not.toBeNull();
    expect(head.compareDocumentPosition(first!.querySelector(".option-text")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(second!).queryByText("If no answer:")).toBeNull();
    expect(screen.getByLabelText("Or write your own question or statement")).toBeTruthy();
  });

  it("AC-02: Agreed fills the answer box; Add answer stores the proposal with 'Agreed', solid", async () => {
    const user = await openStep0();
    const proposalText = options()[1]!.querySelector(".option-text")!.textContent!;
    await user.click(within(options()[1]!).getByRole("checkbox"));
    await waitFor(() => expect(screen.getByText("You'll say:").parentElement!.textContent).toContain(proposalText));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    expect((screen.getByLabelText("Their answer") as HTMLTextAreaElement).value).toBe("Agreed");
    await user.click(addAnswer());
    // CHG-018: a fallback card shows its question, then the proposal, then the answer.
    const card = (await within(tree()).findByText(`Proposed: ${proposalText}`)).closest("article")!;
    expect(within(card).getByText(`Asked: ${options()[0]!.querySelector(".option-text")!.textContent}`)).toBeTruthy();
    expect(within(card).getByText("Agreed")).toBeTruthy();
  });

  it("AC-03: Agreed stays editable, so a nuance is kept in their words", async () => {
    const user = await openStep0();
    await user.click(within(options()[1]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Their answer")); // focus moves to the box
    await user.keyboard(", but weekends are what matter");
    await user.click(addAnswer());
    expect(await within(tree()).findByText("Agreed, but weekends are what matter")).toBeTruthy();
  });

  it("CHG-032 AC-04, AC-05: there is no Add as my assumption; a proposal needs an answer; the counter counts answers", async () => {
    const user = await openStep0();
    await user.click(within(options()[1]!).getByRole("checkbox"));
    await waitFor(() => expect(within(options()[1]!).getByText("asking now")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Add as my assumption" })).toBeNull();
    expect(addAnswer().disabled).toBe(true); // the box is empty
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(addAnswer());
    await waitFor(() => expect(screen.getByLabelText("Card counter").textContent).toBe("1 answered"));
  });

  it("AC-17: an old-format step (three questions and a hypothesis, no paragraph) still renders and works", async () => {
    // Build the session on a file database, then rewrite step 0 as it was stored before CHG-006a.
    const dir = mkdtempSync(join(tmpdir(), "dc-old-"));
    try {
      const dbPath = join(dir, "discovery.db");
      await app.close();
      app = await buildServer({ dbPath, providers: [new SimulatedProvider()], logLevel: "silent" });
      const id = await newSession();
      await app.close();
      const db = openDb(dbPath);
      db.prepare("DELETE FROM suggestions WHERE session_id = ? AND step = 0").run(id);
      db.prepare("UPDATE step_states SET say = NULL WHERE session_id = ? AND step = 0").run(id);
      const insert = db.prepare("INSERT INTO suggestions (session_id, step, idx, kind, text, state, tick_order) VALUES (?, 0, ?, ?, ?, 'idle', NULL)");
      ["Old question one?", "Old question two?", "Old question three?"].forEach((t, i) => insert.run(id, i, "question", t));
      insert.run(id, 3, "hypothesis", "I'm assuming this is for visitors. Is that right?");
      db.close();
      app = await buildServer({ dbPath, providers: [new SimulatedProvider()], logLevel: "silent" });

      const user = userEvent.setup();
      render(<SessionPage sessionId={id} />);
      await waitFor(() => expect(options()).toHaveLength(4));
      expect(screen.queryByRole("blockquote", { name: "Say" })).toBeNull();
      const hypothesis = options()[3]!;
      expect(within(hypothesis).getByText("proposal")).toBeTruthy();
      expect(hypothesis.querySelector(".why")).toBeNull();
      await user.click(within(options()[0]!).getByRole("checkbox"));
      await user.type(screen.getByLabelText("Their answer"), "An old answer");
      await user.click(addAnswer());
      expect(await within(tree()).findByText("An old answer")).toBeTruthy();
      expect(within(tree()).getByText("Asked: Old question one?")).toBeTruthy();
    } finally {
      cleanup();
      await app.close();
      app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
