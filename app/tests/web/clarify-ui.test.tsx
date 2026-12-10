// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-016: Clarify the request on screen. Test names carry the spec's AC ids. */

const TIP = "Ask one; their answer brings a second round. If they have none, go on with your assumption.";
let app: FastifyInstance;
let sessionId = "";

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

async function openStep0() {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "Design a fridge by Google", entryBlock: "A" } })).json() as SessionView;
  const user = userEvent.setup();
  sessionId = s.session.id;
  render(<SessionPage sessionId={s.session.id} />);
  await waitFor(() => expect(pairs()).toHaveLength(4));
  return user;
}

const pairs = () => within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");
const tree = () => screen.getByRole("complementary", { name: "Session tree" });

describe("Clarify the request screen (CHG-016)", () => {
  it("AC-03: one-line tip under the title, each fallback under its question, the open question apart", async () => {
    await openStep0();
    const tip = screen.getByText(TIP);
    expect(tip.closest(".step-header")).not.toBeNull();
    const [q1, f1, q2, f2] = pairs();
    for (const question of [q1!, q2!]) {
      expect(question.classList.contains("fallback")).toBe(false);
      expect(within(question).queryByText("If no answer:")).toBeNull();
    }
    for (const fallback of [f1!, f2!]) {
      expect(fallback.classList.contains("fallback")).toBe(true);
      expect(within(fallback).getByText("If no answer:")).toBeTruthy();
      expect(fallback.querySelector(".why")).not.toBeNull();
    }
    const open = within(screen.getByRole("list", { name: "To close" })).getAllByRole("listitem");
    expect(open).toHaveLength(1);
    expect(open[0]!.textContent).toContain("call this done");
  });

  it("AC-04 (CHG-032): a fallback is added with the stakeholder's answer", async () => {
    const user = await openStep0();
    const text = pairs()[1]!.querySelector(".option-text")!.textContent!;
    await user.click(within(pairs()[1]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    // CHG-018: the question stays as asked; the fallback sits where the answer goes.
    const question = pairs()[0]!.querySelector(".option-text")!.textContent!;
    const card = (await within(tree()).findByText(`Proposed: ${text}`)).closest("article")!;
    expect(within(card).getByText(`Asked: ${question}`)).toBeTruthy();
    expect(within(card).getByText("Agreed")).toBeTruthy();
    // CHG-018 AC-07: the edit form shows the question but only lets the fallback and answer change.
    await user.click(within(card).getByRole("button", { name: "Edit card" }));
    const form = within(tree()).getByRole("article", { name: "Editing card" });
    expect(within(form).getByText(`Asked: ${question}`)).toBeTruthy();
    expect((within(form).getByLabelText("Proposed") as HTMLInputElement).value).toBe(text);
    expect(within(form).getAllByRole("textbox")).toHaveLength(2);
  });

  it("AC-05: a question is added with the stakeholder's answer; the open question can be ticked too", async () => {
    const user = await openStep0();
    const text = pairs()[0]!.querySelector(".option-text")!.textContent!;
    await user.click(within(pairs()[0]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "A smart layer, with a partner");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    expect(await within(tree()).findByText(`Asked: ${text}`)).toBeTruthy();

    const open = within(screen.getByRole("list", { name: "To close" })).getByRole("listitem");
    await user.click(within(open).getByRole("checkbox"));
    await waitFor(() => expect(screen.getByText("You'll say:").parentElement!.textContent).toContain("call this done"));
  });

  it("AC-08: the next Block A step shows its own tip and no open-question section", async () => {
    const user = await openStep0();
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    expect(await screen.findByText("Step 1 · Mission and vision")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("list", { name: "Options" })).toBeTruthy());
    expect(screen.queryByText(TIP)).toBeNull();
    expect(screen.queryByRole("list", { name: "To close" })).toBeNull();
  });

  it("once a fallback is added, its question is not used and can no longer be ticked; CHG-044: neither can the other pair", async () => {
    const user = await openStep0();
    await user.click(within(pairs()[0]!).getByRole("checkbox")); // the question is ticked first
    await user.click(within(pairs()[1]!).getByRole("checkbox"));
    // The question is "asking now"; untick it so the fallback is the one asked.
    await user.click(within(pairs()[0]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect((within(pairs()[0]!).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true));
    expect(within(pairs()[0]!).getByText("not used")).toBeTruthy();
    // CHG-044: round 1 is one choice: the other pair is not used, and round 2 opens with its own questions.
    expect((within(pairs()[2]!).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    expect((within(pairs()[3]!).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    const round2 = await screen.findByRole("list", { name: "Round 2 options" });
    expect(within(round2).getAllByRole("checkbox").every((c) => !(c as HTMLInputElement).disabled)).toBe(true);
  });

  it("answering a question releases its ticked fallback, and the server refuses to tick it again", async () => {
    const user = await openStep0();
    await user.click(within(pairs()[0]!).getByRole("checkbox"));
    await user.click(within(pairs()[1]!).getByRole("checkbox")); // fallback waits as "next"
    await user.type(screen.getByLabelText("Their answer"), "Both, designed together");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(pairs()[1]!).getByText("not used")).toBeTruthy());
    expect((within(pairs()[1]!).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("You'll say:").parentElement!.textContent).toContain("tick an option");
    const res = await app.inject({ method: "POST", url: `/api/sessions/${sessionId}/ticks`, payload: { index: 1 } });
    expect(res.statusCode).toBe(409);
  });

  it("CHG-044 AC-02, AC-03, AC-04: after the first answer, round 2 shows under round 1 and both its questions can be asked", async () => {
    const user = await openStep0();
    expect(screen.getByText("Round 1: pick one to ask")).toBeTruthy();
    expect(screen.queryByText("Round 2: with what they just said")).toBeNull();
    await user.click(within(pairs()[0]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "The appliance");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const round2 = await screen.findByRole("list", { name: "Round 2 options" });
    expect(screen.getByText("Round 2: with what they just said")).toBeTruthy();
    expect(screen.getByText("Ask one, both or none.")).toBeTruthy();
    expect(within(pairs()[2]!).getByText("not used")).toBeTruthy();
    const [q1, , q2] = within(round2).getAllByRole("listitem");
    await user.click(within(q1!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "A partner builds it");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(within(screen.getByRole("list", { name: "Round 2 options" })).getAllByRole("listitem")[0]!).getByText("answered")).toBeTruthy());
    await user.click(within(within(screen.getByRole("list", { name: "Round 2 options" })).getAllByRole("listitem")[2]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "It stands alone");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(tree()).getAllByRole("article")).toHaveLength(3));
    expect(q2).toBeTruthy();
  });
});
