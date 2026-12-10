// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import type { ProviderCallOptions } from "../../src/server/providers/types.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";
import { RecordingProvider } from "../helpers.ts";

class Speller extends RecordingProvider {
  async fixSpelling(texts: string[], _o: ProviderCallOptions): Promise<string[]> {
    return texts.map((t) => t.replace("wnat", "want").replace("mony", "money"));
  }
}

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new Speller("speller")], logLevel: "silent" });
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

describe("spelling fix in the tree", () => {
  it("AC-01, AC-05: the answer gets fixed with a tag; the original can be shown; Undo restores it", async () => {
    const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "P" } })).json() as { id: string };
    const s = (
      await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "O", trigger: "T", entryBlock: "A" } })
    ).json() as SessionView;
    const user = userEvent.setup();
    render(<SessionPage sessionId={s.session.id} />);
    await screen.findByText(/Step 0/);

    await user.type(screen.getByLabelText(/^Or write your own question/), "Why?");
    await user.type(screen.getByLabelText("Their answer"), "We wnat to make mony");
    await user.click(screen.getByRole("button", { name: "Add answer" }));

    const tree = screen.getByRole("complementary", { name: "Session tree" });
    expect(await within(tree).findByText("We want to make money", {}, { timeout: 4000 })).toBeTruthy();
    expect(within(tree).getByText("spelling fixed")).toBeTruthy();

    await user.click(within(tree).getByRole("button", { name: "Show original" }));
    expect(within(tree).getByText("Typed: We wnat to make mony")).toBeTruthy();

    await user.click(within(tree).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(tree).getByText("We wnat to make mony")).toBeTruthy());
    expect(within(tree).queryByText("spelling fixed")).toBeNull();
  }, 15_000);
});
