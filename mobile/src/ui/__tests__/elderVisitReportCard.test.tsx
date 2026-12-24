// @vitest-environment jsdom
/** The family reads the visit report whatever happens to the booking; the nurse writes it only during or after the visit. */
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ data: null as unknown, isLoading: false, isError: false }));
type HostProps = { children?: ReactNode; testID?: string };
const host = (p: HostProps) => createElement("div", { "data-testid": p.testID }, p.children);
vi.mock("react-native", () => ({ View: host }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("lucide-react-native", () => ({ ClipboardList: () => null, Pencil: () => null }));
vi.mock("@/lib/elderVisitReportQueries", () => ({
  useElderVisitReport: (_id: string, enabled: boolean) =>
    enabled
      ? { ...state, refetch: vi.fn() }
      : { data: undefined, isLoading: false, isError: false, refetch: vi.fn() },
  useSubmitElderVisitReport: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/ui/Text", () => ({ Text: host }));
vi.mock("@/ui/Button", () => ({
  Button: (p: { label: string }) => createElement("button", {}, p.label),
}));
vi.mock("@/ui/Page", () => ({
  Field: () => createElement("input"),
  Choices: () => null,
  ui: {},
}));
vi.mock("@/ui/Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/ui/customer/Primitives", () => ({ customerStyle: {} }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, space: {} }));

const urgent = { id: "r1", general_condition: "needs_doctor", notes: "note" };
let root: Root;
let el: HTMLElement;
beforeEach(() => {
  Object.assign(state, { data: null, isLoading: false, isError: false });
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(() => {
  root.unmount();
  el.remove();
});
async function draw(bookingStatus: string, viewerRole: "customer" | "provider") {
  const { ElderVisitReportCard } = await import("../elder/ElderVisitReportCard");
  flushSync(() =>
    root.render(
      createElement(ElderVisitReportCard, {
        bookingId: "b1",
        bookingStatus,
        categorySlug: "elderly-care",
        viewerRole,
      }),
    ),
  );
}

it.each(["confirmed", "in_progress", "completed", "disputed", "cancelled", "no_show"])(
  "shows the family an existing report when the booking is %s",
  async (status) => {
    state.data = urgent;
    await draw(status, "customer");
    expect(el.textContent).toContain("elderVisitReport.conditions.needs_doctor");
    expect(el.querySelector("input")).toBeNull();
  },
);

it("promises a report only while one can still come", async () => {
  await draw("completed", "customer");
  expect(el.textContent).toContain("elderVisitReport.waiting");
  for (const status of ["confirmed", "disputed", "cancelled"]) {
    await draw(status, "customer");
    expect(el.textContent, status).toBe("");
  }
});

it("does not flash a loading card where no report is expected", async () => {
  state.isLoading = true;
  for (const status of ["confirmed", "cancelled", "disputed", "no_show"]) {
    await draw(status, "customer");
    expect(el.textContent, status).toBe("");
  }
  await draw("completed", "customer");
  expect(el.textContent).toContain("common.loading");
});

it("offers the family another try when a disputed booking's report could not be read", async () => {
  state.isError = true;
  await draw("disputed", "customer");
  expect(el.textContent).toContain("elderVisitReport.loadError");
  expect(el.textContent).toContain("common.tryAgain");
});

it("still opens the nurse's form only during or after the visit", async () => {
  for (const status of ["confirmed", "disputed", "cancelled"]) {
    await draw(status, "provider");
    expect(el.textContent, status).toBe("");
  }
  await draw("in_progress", "provider");
  expect(el.querySelector("input")).toBeTruthy();
});
