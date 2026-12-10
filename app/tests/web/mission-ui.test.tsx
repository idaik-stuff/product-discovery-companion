// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { STEPS } from "../../src/shared/steps.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-017: Mission and vision, step tips and the one-line story on screen. Test names carry the spec's AC ids. */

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

const options = () => within(screen.getByRole("list", { name: "Options" })).getAllByRole("listitem");
const tree = () => screen.getByRole("complementary", { name: "Session tree" });

async function openStep1() {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "Design a fridge by Google", entryBlock: "A" } })).json() as SessionView;
  const user = userEvent.setup();
  render(<SessionPage sessionId={s.session.id} />);
  await waitFor(() => expect(options()).toHaveLength(4));
  await user.click(screen.getByRole("button", { name: "Skip this step" }));
  expect(await screen.findByText("Step 1 · Mission and vision")).toBeTruthy();
  await waitFor(() => expect(screen.getByText("If they have none, pick one:")).toBeTruthy());
  return user;
}

describe("Mission and vision screen (CHG-017)", () => {
  it("AC-03: the question comes first, then the missions indented under it", async () => {
    await openStep1();
    const [question, lead, ...missions] = options();
    expect(question!.querySelector(".option-text")!.textContent).toBe("What is the mission, in your own words?");
    expect(question!.classList.contains("fallback")).toBe(false);
    expect(lead!.textContent).toBe("If they have none, pick one:");
    expect(missions).toHaveLength(2);
    for (const m of missions) {
      expect(m.classList.contains("fallback")).toBe(true);
      expect(within(m).getByText("proposal")).toBeTruthy();
      expect(m.querySelector(".why")).not.toBeNull();
    }
    expect(screen.queryByRole("list", { name: "Open question" })).toBeNull();
  });

  it("AC-04 (CHG-032): a ticked mission is added with the stakeholder's answer", async () => {
    const user = await openStep1();
    const mission = options()[2]!;
    const text = mission.querySelector(".option-text")!.textContent!;
    await user.click(within(mission).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const card = (await within(tree()).findByText(`Proposed: ${text}`)).closest("article")!;
    expect(within(card).getByText("Asked: What is the mission, in your own words?")).toBeTruthy(); // CHG-018
    expect(within(card).getByText("Agreed")).toBeTruthy();
  });

  it("once the mission question is answered, the missions under it are covered and cannot be ticked", async () => {
    const user = await openStep1();
    await user.click(within(options()[0]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "To make life at home easier");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    await waitFor(() => expect(within(options()[2]!).getByText("covered")).toBeTruthy());
    for (const m of options().slice(2)) expect((within(m).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  });

  it("AC-05: the step's tip is one line under the title, with a light bulb", async () => {
    await openStep1();
    const tip = screen.getByText(STEPS[1]!.tip!);
    expect(tip.closest(".step-header")).not.toBeNull();
    expect(tip.querySelector(".tip-icon")!.textContent).toBe("💡");
    expect(tip.getAttribute("title")).toBe(STEPS[1]!.tip);
    // CHG-029: the skill's Block B steps have tips too; the Block B steps from before have none.
    expect(STEPS.filter((s) => s.block === "B" && s.retired).every((s) => !s.tip)).toBe(true);
  });

  it("AC-06: the story so far is one line, with the full text in its tooltip", async () => {
    const user = await openStep1();
    await user.click(within(options()[0]!).getByRole("checkbox"));
    await user.type(screen.getByLabelText("Their answer"), "We make everyday life at home easier for everyone who lives there");
    await user.click(screen.getByRole("button", { name: "Add answer" }));
    const banner = await within(tree()).findByRole("region", { name: "Story so far" });
    const line = await waitFor(() => {
      const el = banner.querySelector(".banner-text");
      expect(el).not.toBeNull();
      return el!;
    }, { timeout: 4000 });
    expect(line.classList.contains("one-line")).toBe(true);
    expect(line.getAttribute("title")).toBe(line.textContent);
  }, 10_000);
});
