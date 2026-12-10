// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GrammarSuggestion, SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import type { ProviderCallOptions, WritingCheck } from "../../src/server/providers/types.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";
import { SpellingProvider } from "../../src/web/spelling.tsx";

/** CHG-027 on screen: "Did you mean…" with Use it and Keep mine, on cards and beside team texts. */

const GRAMMAR: Record<string, string> = {
  "there are any evidence?": "Is there any evidence?",
  "they goes every saturday": "they go every saturday",
  "A fridge for families who has kids": "A fridge for families who have kids",
};

/** CHG-038: texts not in English, and their translation. */
const TRANSLATION: Record<string, string> = { "un prototipo y un business case": "a prototype and a business case" };

/** The simulated Guide, plus a writing check that suggests from the table above. */
class Writer extends SimulatedProvider {
  override readonly id = "writer" as "simulated";
  async checkWriting(texts: string[], _o: ProviderCallOptions): Promise<WritingCheck[]> {
    return texts.map((t) => ({ spelling: t, grammar: GRAMMAR[t] ?? null, translation: TRANSLATION[t] ?? null }));
  }
}

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new Writer()], logLevel: "silent" });
  await app.inject({ method: "PUT", url: "/api/settings", payload: { provider: "writer" } });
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
  vi.restoreAllMocks();
  await app.close();
});

async function session(trigger = "A car park"): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Mall" } })).json() as { id: string };
  return ((await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger, entryBlock: "A" } })).json() as SessionView).session.id;
}

const grammar = async () => (await app.inject({ method: "GET", url: "/api/grammar" })).json() as GrammarSuggestion[];

describe("grammar suggestions on screen (CHG-027)", () => {
  it("AC-01, AC-02, AC-03: the card shows a suggestion for the question and one for the answer; Use it applies it, Keep mine drops it", async () => {
    const id = await session();
    await app.inject({ method: "POST", url: `/api/sessions/${id}/answers`, payload: { answer: "they goes every saturday", ownQuestion: "there are any evidence?" } });
    await waitFor(async () => expect((await grammar()).length).toBe(2));
    const user = userEvent.setup();
    render(
      <SpellingProvider>
        <SessionPage sessionId={id} />
      </SpellingProvider>,
    );
    const tree = await screen.findByRole("complementary", { name: "Session tree" });
    const notes = await within(tree).findAllByRole("note", { name: "Grammar suggestion" });
    expect(notes.map((n) => n.textContent)).toEqual([
      expect.stringContaining("Did you mean: Is there any evidence?"),
      expect.stringContaining("Did you mean: they go every saturday"),
    ]);
    expect(within(tree).getByText("Asked: there are any evidence?")).toBeTruthy();

    await user.click(within(notes[0]!).getByRole("button", { name: "Use it" }));
    expect(await within(tree).findByText("Asked: Is there any evidence?")).toBeTruthy();
    expect(within(tree).getByText("grammar fixed")).toBeTruthy();
    expect(within(tree).queryByText("edited")).toBeNull();

    const answerNote = within(tree).getByRole("note", { name: "Grammar suggestion" });
    await user.click(within(answerNote).getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(within(tree).queryByRole("note", { name: "Grammar suggestion" })).toBeNull());
    expect(within(tree).getByText("they goes every saturday")).toBeTruthy();
  });

  it("AC-06: a team text shows its suggestion beside it; Use it changes it", async () => {
    const id = await session("A fridge for families who has kids");
    await waitFor(async () => expect((await grammar()).length).toBe(1));
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
    const user = userEvent.setup();
    render(
      <SpellingProvider>
        <SessionPage sessionId={id} />
      </SpellingProvider>,
    );
    const note = await screen.findByRole("note", { name: "Grammar suggestion" });
    expect(note.textContent).toContain("Did you mean: A fridge for families who have kids");
    await user.click(within(note).getByRole("button", { name: "Use it" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const after = (await app.inject({ method: "GET", url: `/api/sessions/${id}` })).json() as SessionView;
    expect(after.session.trigger).toBe("A fridge for families who have kids");
  });
});

describe("translation on screen (CHG-038)", () => {
  it("AC-01, AC-02: a Spanish answer shows In English with Use it and Keep mine; Use it shows the English text, tagged translated, with Show original", async () => {
    const id = await session();
    await app.inject({ method: "POST", url: `/api/sessions/${id}/answers`, payload: { answer: "un prototipo y un business case", ownQuestion: "What do you need to call this done?" } });
    await waitFor(async () => expect((await grammar()).length).toBe(1));
    const user = userEvent.setup();
    render(
      <SpellingProvider>
        <SessionPage sessionId={id} />
      </SpellingProvider>,
    );
    const tree = await screen.findByRole("complementary", { name: "Session tree" });
    const line = await within(tree).findByRole("note", { name: "Translation" });
    expect(line.textContent).toContain("In English: “a prototype and a business case”");
    expect(within(line).getByRole("button", { name: "Keep mine" })).toBeTruthy();
    await user.click(within(line).getByRole("button", { name: "Use it" }));
    expect(await within(tree).findByText("a prototype and a business case")).toBeTruthy();
    expect(within(tree).getByText("translated")).toBeTruthy();
    await user.click(within(tree).getByRole("button", { name: "Show original" }));
    expect(within(tree).getByLabelText("Original text").textContent).toContain("un prototipo y un business case");
  });
});
