// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionView } from "../../src/shared/types.ts";
import { buildServer } from "../../src/server/server.ts";
import { SimulatedProvider } from "../../src/server/providers/simulated.ts";
import { ProviderError } from "../../src/server/providers/types.ts";
import { MergeReviewPage } from "../../src/web/pages/MergeReview.tsx";

/** CHG-040b on screen: the merge board's two tabs, the model's pick ticked, and Finish → solutions. */

const STORY = "Last Sunday I did the big shop and put the new things at the front. On Wednesday I opened the fridge and saw nothing quick, so I ordered a takeaway. Then on Friday I found two yoghurts gone off at the back and threw them out.";

let app: FastifyInstance;
const call = async <T,>(method: "GET" | "POST" | "PUT", url: string, payload?: object): Promise<T> => {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  if (res.statusCode >= 400) throw new Error(`${url}: ${res.body}`);
  return res.json() as T;
};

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

async function closedBoardSession(): Promise<string> {
  const p = await call<{ id: string }>("POST", "/api/products", { name: "Fridge" });
  const s = await call<SessionView>("POST", `/api/products/${p.id}/sessions`, { person: "Ana", trigger: "A smart fridge", entryBlock: "B" });
  const id = s.session.id;
  await call("POST", `/api/sessions/${id}/answers`, { answer: STORY, ownQuestion: "Tell me about the last time?" });
  await call("POST", `/api/sessions/${id}/next`);
  await call("POST", `/api/sessions/${id}/suggestions`);
  await call("POST", `/api/sessions/${id}/next`);
  const v = await call<SessionView>("POST", `/api/sessions/${id}/suggestions`);
  const [a, b] = v.board!.opps;
  await call("POST", `/api/sessions/${id}/board`, { op: "tick", oppId: a!.id, ticked: true });
  await call("POST", `/api/sessions/${id}/board`, { op: "tick", oppId: b!.id, ticked: true });
  // CHG-041: a second opportunity in the ★ top's stage, so that moment has two to compare.
  await call("POST", `/api/sessions/${id}/board`, { op: "addOpp", stageId: b!.stageId, text: "They need to know what is left before dinner" });
  await new Promise((r) => setTimeout(r, 50));
  await call("POST", `/api/sessions/${id}/board`, { op: "setTop", oppId: b!.id, covers: [] });
  await call("POST", `/api/sessions/${id}/board/finish`);
  await call("POST", `/api/sessions/${id}/close`);
  return id;
}

describe("the merge board on screen (CHG-040b, CHG-041)", () => {
  it("AC-01 to AC-05, AC-07: three tabs, the moment ticked on the Merged board, the target matrix, and Finish opens the search for solutions", async () => {
    const id = await closedBoardSession();
    const user = userEvent.setup();
    window.location.hash = "";
    render(<MergeReviewPage sessionId={id} />);
    await screen.findByRole("table", { name: "By interview" });
    // Owner 2026-11-17: a button below goes back to its own session (to go back to a step there).
    expect(screen.queryByRole("link", { name: "← Back to the session" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "← Back to the session" }));
    expect(window.location.hash).toBe(`#/sessions/${id}`);
    window.location.hash = "";
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["By interview", "Merged board", "Target"]);
    expect(within(screen.getByLabelText("What you see here")).getByText("Said")).toBeTruthy();
    expect(screen.queryByText("What the merge changed")).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Merged board" }));
    const merged = await screen.findByRole("table", { name: "Merged board" });
    // No checks on the opportunities; one moment ticked, the model's pick.
    for (const o of within(merged).getAllByLabelText(/^Merged opportunity: /)) expect(within(o).queryByRole("checkbox")).toBeNull();
    const moments = within(merged).getAllByRole("checkbox", { name: /^Work on / }) as HTMLInputElement[];
    expect(moments.filter((m) => m.checked)).toHaveLength(1);
    expect(within(merged).getByText("Model's pick")).toBeTruthy();
    expect(screen.getByText("What the merge changed")).toBeTruthy();
    const legend = screen.getByLabelText("What you see here");
    expect(legend.textContent).toContain("Worst severity");
    expect(legend.textContent).not.toContain("Customer");

    await user.click(screen.getByRole("tab", { name: "Target" }));
    const matrix = await screen.findByRole("table", { name: "Target" });
    const targets = within(matrix).getAllByRole("checkbox") as HTMLInputElement[];
    expect(targets).toHaveLength(2);
    expect(targets.filter((t) => t.checked)).toHaveLength(1);
    // CHG-051: the selects come with the model's levels, marked "suggested", where the column has data.
    expect((within(matrix).getAllByRole("combobox")[0] as HTMLSelectElement).value).not.toBe("");
    expect(within(matrix).getAllByText("suggested").length).toBeGreaterThan(0);
    expect((screen.getByLabelText("Why the trio chose it") as HTMLTextAreaElement).value).not.toBe("");
    expect(screen.getByLabelText("What you see here").textContent).toContain("Shown per user, never combined.");

    // Another target: only one ticked, why empty until written; a factor set by the trio.
    await user.click(targets.find((t) => !t.checked)!);
    await waitFor(() => expect((screen.getByLabelText("Why the trio chose it") as HTMLTextAreaElement).value).toBe(""));
    expect((screen.getByRole("button", { name: "Finish merge → find solutions" }) as HTMLButtonElement).disabled).toBe(true);
    await user.selectOptions(within(screen.getByRole("table", { name: "Target" })).getAllByRole("combobox")[4]!, "high");
    await user.type(screen.getByLabelText("Why the trio chose it"), "It happens every week.");
    await user.click(screen.getByRole("button", { name: "Finish merge → find solutions" }));
    // CHG-049: a popup says what gets fixed and where it leads before the merge is finished.
    const confirm = await screen.findByRole("dialog", { name: "Finish the merge" });
    expect(confirm.textContent).toContain("It happens every week.");
    expect(confirm.textContent).toContain("C3 Solutions");
    await user.click(within(confirm).getByRole("button", { name: "Finish merge" }));
    await waitFor(() => expect(screen.queryByRole("alert")?.textContent ?? window.location.hash).toMatch(/#\/products\/.+\/ideate$/));
  });

  it("Finish merge shows only once a target is ticked (testing 2026-11-14)", async () => {
    // A model that cannot pick: nothing comes ticked, so there is no target yet.
    await app.close();
    class NoPick extends SimulatedProvider {
      override async pickMoment(): Promise<never> {
        throw new ProviderError("invalid-output", "no pick");
      }
    }
    app = await buildServer({ dbPath: ":memory:", providers: [new NoPick()], logLevel: "silent" });
    const id = await closedBoardSession();
    window.location.hash = "";
    render(<MergeReviewPage sessionId={id} />);
    await screen.findByRole("table", { name: "By interview" });
    await waitFor(() => expect(screen.getByText("Tick a moment on the Merged board.")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Finish merge → find solutions" })).toBeNull();
  });
});
