/** The website card where the family reads the visit report that a notification opens. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { ElderVisitReportSection } from "../ElderVisitReportSection";

const report = {
  id: "r1",
  booking_id: "b1",
  family_member_id: null,
  blood_pressure_systolic: 190,
  blood_pressure_diastolic: 110,
  blood_sugar: 210,
  temperature_c: 38.5,
  pulse: 96,
  medications_given: [],
  medications_other: "مسكن",
  general_condition: "needs_doctor",
  notes: "ألم في الصدر منذ الصباح",
  created_at: "2026-12-20T10:00:00Z",
  updated_at: "2026-12-20T10:00:00Z",
};
const ALL_STATUSES = [
  "pending",
  "confirmed",
  "on_the_way",
  "arrived",
  "arrival_confirmed",
  "in_progress",
  "completion_requested",
  "completed",
  "disputed",
  "cancelled",
  "no_show",
];

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
});
beforeEach(async () => {
  rpc.mockReset();
  await i18n.changeLanguage("ar");
});
afterEach(cleanup);

const show = (status: string, categorySlug: string | null = "elderly-care") =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ElderVisitReportSection bookingId="b1" bookingStatus={status} categorySlug={categorySlug} />
    </QueryClientProvider>,
  );

describe("ElderVisitReportSection", () => {
  it.each(ALL_STATUSES)("shows an urgent report when the booking is %s", async (status) => {
    rpc.mockResolvedValue({ data: report, error: null });
    show(status);
    const urgent = await screen.findByTestId("elder-visit-report-urgent");
    expect(urgent.textContent).toContain("تحتاج طبيبا");
    expect(urgent.className).toMatch(/border-2 border-destructive/);
    const card = screen.getByRole("region", { name: "تقرير الزيارة" });
    for (const text of ["190/110", "210", "38.5", "96", "مسكن", "ألم في الصدر منذ الصباح"])
      expect(card.textContent).toContain(text);
    expect(rpc).toHaveBeenCalledWith("get_elder_visit_report", { p_booking_id: "b1" });
  });

  it("reads in English too, and leaves out what was not measured", async () => {
    await i18n.changeLanguage("en");
    rpc.mockResolvedValue({
      data: { ...report, blood_sugar: null, notes: null, general_condition: "stable" },
      error: null,
    });
    show("completed");
    const card = await screen.findByRole("region", { name: en.elderVisitReport.viewTitle });
    await waitFor(() => expect(card.textContent).toContain(en.elderVisitReport.conditions.stable));
    expect(card.textContent).not.toContain(en.elderVisitReport.sugar);
    expect(card.textContent).not.toContain(en.elderVisitReport.notes);
    expect(screen.queryByTestId("elder-visit-report-urgent")).toBeNull();
  });

  it("says it is loading, then says the report comes after the visit", async () => {
    let answer!: (value: unknown) => void;
    rpc.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    show("in_progress");
    expect(screen.getByRole("status").textContent).toBe(ar.common.loading);
    answer({ data: null, error: null });
    expect(await screen.findByText(ar.elderVisitReport.waiting)).toBeTruthy();
  });

  it.each(["confirmed", "cancelled", "disputed", "no_show"])(
    "does not flash a loading card on a %s booking",
    (status) => {
      rpc.mockReturnValue(new Promise(() => {}));
      const { container } = show(status);
      expect(rpc).toHaveBeenCalled();
      expect(container.innerHTML).toBe("");
    },
  );

  it("says when the report could not be read, and reads it again on request", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    rpc.mockResolvedValue({ data: report, error: null });
    show("disputed");
    expect((await screen.findByRole("alert")).textContent).toContain(ar.elderVisitReport.loadError);
    fireEvent.click(screen.getByRole("button", { name: ar.common.tryAgain }));
    expect(await screen.findByTestId("elder-visit-report-urgent")).toBeTruthy();
  });

  it.each(["confirmed", "disputed", "cancelled"])(
    "shows nothing when a %s booking has no report",
    async (status) => {
      rpc.mockResolvedValue({ data: null, error: null });
      const { container } = show(status);
      await waitFor(() => expect(rpc).toHaveBeenCalled());
      await waitFor(() => expect(container.innerHTML).toBe(""));
    },
  );

  it("is only for elder care bookings", () => {
    const { container } = show("completed", "tutoring");
    expect(container.innerHTML).toBe("");
    expect(rpc).not.toHaveBeenCalled();
  });
});
