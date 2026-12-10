// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-039 on screen: the story so far, its four parts, and follow-ups for the missing ones. */

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new SimulatedProvider()], logLevel: "silent" });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const res = await app.inject({ method: (init.method ?? "GET") as "GET", url, headers: init.headers as Record<string, string>, ...(typeof init.body === "string" ? { payload: init.body } : {}) });
    return new Response(res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
  });
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await app.close();
});

describe("the story so far on screen (CHG-039)", () => {
  it("AC-04, AC-05: the chips show the parts judged; a click corrects one; a follow-up goes into the question box", async () => {
    const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
    const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Ana", trigger: "A smart fridge", entryBlock: "B" } })).json() as SessionView;
    await app.inject({ method: "POST", url: `/api/sessions/${s.session.id}/suggestions` });
    await app.inject({ method: "POST", url: `/api/sessions/${s.session.id}/answers`, payload: { answer: "On Sunday I found yoghurts gone off and threw them out.", ownQuestion: "Tell me about the last time you threw food away?" } });
    const user = userEvent.setup();
    render(<SessionPage sessionId={s.session.id} />);
    const panel = await screen.findByRole("region", { name: "The story so far" });
    const chip = (name: RegExp) => within(panel).getByRole("button", { name });
    await waitFor(() => expect(chip(/What happened/).getAttribute("aria-pressed")).toBe("true"));
    expect(chip(/Frictions/).getAttribute("aria-pressed")).toBe("true");
    expect(chip(/Step by step/).getAttribute("aria-pressed")).toBe("false");
    const followUps = within(panel).getByRole("list", { name: "Follow-up questions" });
    expect(within(followUps).getAllByRole("listitem")).toHaveLength(2);
    expect(followUps.textContent).toContain("What did you do first? And after that?");

    await user.click(chip(/Alternatives/));
    await waitFor(() => expect(chip(/Alternatives/).getAttribute("aria-pressed")).toBe("true"));
    expect(within(within(panel).getByRole("list", { name: "Follow-up questions" })).getAllByRole("listitem")).toHaveLength(1);

    await user.click(within(panel).getByRole("button", { name: "Ask this" }));
    expect((screen.getByLabelText("Or write your own question or statement") as HTMLInputElement).value).toBe("What did you do first? And after that?");
  });
});
