// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuideStep, ProviderInput, SessionView } from "../../src/shared/types.ts";
import { TARGET_STEP } from "../../src/shared/steps.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { type ProviderCallOptions, checkGuideStep } from "../../src/server/providers/types.ts";
import { SessionPage } from "../../src/web/pages/Session.tsx";

/** CHG-037: Segments and target as a matrix. Test names carry the spec's AC ids. */

const CRITERIA = { goal: "Moves the goal.", size: "Many.", whyUs: "Fits the company.", strength: "Felt often.", learnSoon: "Easy to find." };
const cell = (how: string, who: string) => ({ primary: { dimension: "Who manages the food", segment: who }, secondary: { dimension: "How they decide what to cook", segment: how } });

/** The simulated provider, but step 7 is cut 2×3 (three ways of deciding, two of managing). */
class TwoByThree extends SimulatedProvider {
  override async guideStep(input: ProviderInput, options: ProviderCallOptions): Promise<GuideStep> {
    if (input.step.id !== TARGET_STEP) return super.guideStep(input, options);
    const p = (text: string, why: string, how: string, who: string, pick?: "model" | "runner-up") => ({
      kind: "proposal" as const,
      text,
      why,
      meta: { cell: cell(how, who), criteria: CRITERIA, ...(pick ? { pick, ...(pick === "model" ? { wrongIf: "They do not lose track of food." } : {}) } : {}) },
    });
    return checkGuideStep(
      {
        say: "Needs change with who manages the food and how they decide, so let's cut on those two.",
        options: [
          p("Shared households who improvise", "Nobody sees the whole fridge", "Improvise", "Several people share", "model"),
          p("Shared households who plan", "Shoppers still clash", "Plan ahead", "Several people share"),
          p("Shared households who follow recipes", "Buy for recipes, waste the rest", "Follow recipes", "Several people share"),
          p("One manager who improvises", "Leftovers get lost", "Improvise", "One person manages", "runner-up"),
          p("One manager who plans", "Wastes the least", "Plan ahead", "One person manages"),
          p("One manager who follows recipes", "Half packs left over", "Follow recipes", "One person manages"),
          { kind: "question", text: "Which of these households should we target first?", why: null },
        ],
      },
      input,
    );
  }
}

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildServer({ dbPath: ":memory:", providers: [new TwoByThree()], logLevel: "silent" });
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

async function api<T>(method: "GET" | "POST" | "PUT", url: string, payload?: object): Promise<T> {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return res.json() as T;
}

/** A session at step 7 (stored 10), its player chosen at step 6. */
async function atStep7(): Promise<string> {
  const p = await api<{ id: string }>("POST", "/api/products", { name: "Fridge" });
  const id = (await api<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Owner", trigger: "A smart fridge", entryBlock: "A" })).session.id;
  let v = await api<SessionView>("GET", `/api/sessions/${id}`);
  while (v.currentStep < TARGET_STEP) {
    if (v.currentStep === 9) {
      v = await api<SessionView>("POST", `/api/sessions/${id}/suggestions`);
      const first = v.steps[9]!.suggestions!.find((o) => o.kind === "hypothesis")!;
      await api("POST", `/api/sessions/${id}/ticks`, { index: first.index });
      await api("POST", `/api/sessions/${id}/answers`, { answer: "Agreed" });
    }
    v = await api<SessionView>("POST", `/api/sessions/${id}/next`);
  }
  return id;
}

const cells = (table: HTMLElement) => within(table).getAllByRole("cell").filter((c) => c.classList.contains("segment-cell"));

describe("Segments and target as a matrix (CHG-037)", () => {
  it("AC-02: a 2×3 cut shows three columns, two rows and six cells", async () => {
    render(<SessionPage sessionId={await atStep7()} />);
    const table = await screen.findByRole("table", { name: "Segments" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["How they decide what to cook →", "Improvise", "Plan ahead", "Follow recipes"]);
    expect(within(table).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["Who manages the food →", "Several people share", "One person manages"]);
    expect(cells(table)).toHaveLength(6);
    expect(within(cells(table)[3]!).getByText("One manager who improvises")).toBeTruthy();
    expect(within(cells(table)[3]!).getByText("Runner-up")).toBeTruthy();
  });

  it("AC-03: the pick's Why? shows the five criteria and Could be wrong if", async () => {
    const user = userEvent.setup();
    render(<SessionPage sessionId={await atStep7()} />);
    const table = await screen.findByRole("table", { name: "Segments" });
    await user.click(within(cells(table)[0]!).getByRole("button", { name: "Why?" }));
    expect(within(cells(table)[0]!).getByText("Could be wrong if")).toBeTruthy();
    expect(within(cells(table)[0]!).getByText("Easy to find.")).toBeTruthy();
  });

  it("AC-05: in a new round, the segment chosen before is explored and cannot be ticked", async () => {
    const user = userEvent.setup();
    const first = await atStep7();
    await api("POST", `/api/sessions/${first}/suggestions`);
    await api("POST", `/api/sessions/${first}/ticks`, { index: 0 });
    await api("POST", `/api/sessions/${first}/answers`, { answer: "Agreed" });
    const round = await api<SessionView>("POST", `/api/sessions/${first}/new-round`, { person: "Owner", trigger: "A smart fridge" });
    render(<SessionPage sessionId={round.session.id} />);
    const table = await screen.findByRole("table", { name: "Segments" });
    await waitFor(() => expect(within(cells(table)[0]!).getByText("explored")).toBeTruthy());
    const box = within(cells(table)[0]!).getByRole("checkbox") as HTMLInputElement;
    expect(box.disabled).toBe(true);
    await user.click(within(cells(table)[1]!).getByRole("checkbox"));
    await waitFor(() => expect(within(cells(table)[1]!).getByText("asking now")).toBeTruthy());
    const refused = await app.inject({ method: "POST", url: `/api/sessions/${round.session.id}/ticks`, payload: { index: 0 } });
    expect(refused.statusCode).toBe(409);
  });
});
