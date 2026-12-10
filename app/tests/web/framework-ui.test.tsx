// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { FRAMEWORK_LABEL, FRAMEWORK_SCREENS, FRAMEWORK_STEPS, type FrameworkScreen } from "../../src/shared/framework.ts";
import { STEPS } from "../../src/shared/steps.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { FrameworkLine } from "../../src/web/framework.tsx";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-045: the framework line on every step and Block C screen. Test names carry the spec's AC ids. */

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

async function sessionAt(step: number): Promise<string> {
  const p = (await app.inject({ method: "POST", url: "/api/products", payload: { name: "Fridge" } })).json() as { id: string };
  const s = (await app.inject({ method: "POST", url: `/api/products/${p.id}/sessions`, payload: { person: "Owner", trigger: "Design a fridge", entryBlock: "A" } })).json() as SessionView;
  let v = s;
  while (v.currentStep < step) v = (await app.inject({ method: "POST", url: `/api/sessions/${s.session.id}/next` })).json() as SessionView;
  return s.session.id;
}

describe("the framework line (CHG-045)", () => {
  it("AC-06: every step that is run today and every Block C screen has a text; retired and note steps have none", () => {
    for (const def of STEPS) {
      const runs = !def.retired && def.mode !== "note";
      expect(!!FRAMEWORK_STEPS[def.id], `step ${def.id} ${def.name}`).toBe(runs);
    }
    const screens: FrameworkScreen[] = ["wall", "prioritize", "ideate", "solution", "assumptions", "map", "tests", "intent"];
    for (const s of screens) expect(FRAMEWORK_SCREENS[s].text.length).toBeGreaterThan(10);
  });

  it("AC-01, AC-03: a step shows its tip and, under it, the tree icon and the framework's text, with its time horizon on the goal steps", async () => {
    render(<SessionPage sessionId={await sessionAt(2)} />);
    expect(await screen.findByText("Step 2 · Business goal")).toBeTruthy();
    const line = screen.getByLabelText("What the framework recommends");
    expect(line.textContent).toBe("One business outcome at a time: a result the business can measure (medium term: 1 year).");
    expect(within(line).getByRole("img", { name: FRAMEWORK_LABEL })).toBeTruthy();
    expect(line.getAttribute("title")).toBe(FRAMEWORK_LABEL);
    expect(line.previousElementSibling?.classList.contains("step-tip")).toBe(true);
  });

  it("AC-02: a step with a departure says it after This app:", async () => {
    render(<SessionPage sessionId={await sessionAt(0)} />);
    const line = await screen.findByLabelText("What the framework recommends");
    expect(line.textContent).toBe("Start from the outcome they want, not from the solution they asked for. This app: starts from their request and clarifies it first.");
  });

  it("AC-02: the Block B steps remind to keep the user's words and say a translation is the PM's", () => {
    for (const id of [15, 18]) {
      expect(FRAMEWORK_STEPS[id]!.text).toContain("Keep their words.");
      expect(FRAMEWORK_STEPS[id]!.app).toContain("translate their words; what you keep is yours.");
    }
    // CHG-040a: steps 16 and 17 are the trio's board: the model proposes, the trio ticks or changes.
    expect(FRAMEWORK_STEPS[16]!.text).toContain("The trio maps the moments of the story");
    expect(FRAMEWORK_STEPS[17]!.text).toContain("Choose the one with the biggest impact on the product goal");
    for (const id of [16, 17]) expect(FRAMEWORK_STEPS[id]!.app).toBe("proposes; the trio ticks or changes.");
  });

  it("AC-04: a Block C screen shows its line", () => {
    render(<FrameworkLine screen="map" />);
    expect(screen.getByLabelText("What the framework recommends").textContent).toBe("Test first what matters most and has the least evidence.");
  });

  it("AC-05: a step with no text (a retired one) shows nothing", () => {
    const { container } = render(<FrameworkLine step={6} />);
    expect(container.textContent).toBe("");
  });
});
