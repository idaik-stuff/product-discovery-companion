// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import type { ProviderCallOptions } from "../../src/server/providers/types.ts";
import { RecordingProvider } from "../helpers.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";
import { SettingsPage } from "../../src/web/pages/Settings.tsx";
import { SpellingProvider } from "../../src/web/spelling.tsx";

/** CHG-022: spelling on screen. Test names carry the spec's AC ids. */

let app: FastifyInstance;

/** Fixes one known typo. */
class Speller extends RecordingProvider {
  constructor() {
    super("speller");
  }
  async fixSpelling(texts: string[], _options: ProviderCallOptions): Promise<string[]> {
    return texts.map((t) => (t === "Desing a fridge by Gogle" ? "Design a fridge by Google" : t));
  }
}

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider(), new Speller()], logLevel: "silent" });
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

async function session(trigger: string): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  return ((await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Ana", trigger, entryBlock: "A" } })).json() as SessionView).session.id;
}

describe("spelling on screen (CHG-022)", () => {
  it("AC-01: the own question and the answer box are spell-checked while typing", async () => {
    render(
      <SpellingProvider>
        <SessionPage sessionId={await session("Design a fridge")} />
      </SpellingProvider>,
    );
    const own = (await screen.findByLabelText(/^Or write your own question/)) as HTMLInputElement;
    expect(own.getAttribute("spellcheck")).toBe("true");
    expect(screen.getByLabelText("Their answer").getAttribute("spellcheck")).toBe("true");
  });

  it("AC-02: the API key field is never spell-checked", async () => {
    render(<SettingsPage />);
    await waitFor(() => expect(document.querySelector('input[type="password"]')).not.toBeNull());
    expect(document.querySelector('input[type="password"]')!.getAttribute("spellcheck")).toBe("false");
  });

  it("AC-03: a fixed trigger shows the tag and what was typed; Undo puts it back", async () => {
    await app.inject({ method: "PUT", url: "/api/settings", payload: { provider: "speller" } });
    const id = await session("Desing a fridge by Gogle");
    await waitFor(async () => expect(((await app.inject({ method: "GET", url: "/api/spelling/fixes" })).json() as unknown[]).length).toBe(1));
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
    const user = userEvent.setup();
    render(
      <SpellingProvider>
        <SessionPage sessionId={id} />
      </SpellingProvider>,
    );
    expect(await screen.findByText("spelling fixed")).toBeTruthy();
    expect(screen.getByText(/Design a fridge by Google/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show original" }));
    expect(screen.getByText(/Typed: Desing a fridge by Gogle/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const after = (await app.inject({ method: "GET", url: `/api/sessions/${id}` })).json() as SessionView;
    expect(after.session.trigger).toBe("Desing a fridge by Gogle");
  });
});
