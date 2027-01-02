import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import { BookingWhen } from "../BookingWhen";
import type { SlotDayEmptyReason } from "@/lib/booking/slotDayPresentation";

vi.mock("@/lib/db/queries", () => ({
  useAvailableSlots: () => ({ data: [], isSuccess: true, isError: false, isFetching: false }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => {
    const i18n = createInstance();
    i18n.init({ lng: "ar", resources: { ar: { translation: ar } } });
    return { t: i18n.t.bind(i18n), i18n };
  },
}));

afterEach(() => cleanup());

const locale = "ar-EG-u-nu-latn";
const baseProps = {
  providerId: "p",
  serviceId: "s",
  addressId: null,
  service: {} as never,
  durationMinutes: 90,
  maxAdvanceDays: 14,
  cairoTime: true,
  locale,
  date: new Date(2030, 5, 10),
  time: null,
  slots: [],
  loading: false,
  error: false,
  onRetry: () => {},
  onDateChange: () => {},
  onTimeChange: () => {},
};

describe("BookingWhen empty day at 390px (Arabic)", () => {
  const cases: {
    name: string;
    reason: SlotDayEmptyReason;
    contains: string[];
    noNearest?: boolean;
    useTodayAsDate?: boolean;
  }[] = [
    {
      name: "too late for today (minimum notice)",
      reason: { kind: "min_notice", noticeHours: 4 },
      contains: ["4 ساعات", "اليوم"],
      useTodayAsDate: true as const,
    },
    {
      name: "hours ended for today",
      reason: { kind: "hours_ended" },
      contains: ["انتهت مواعيد اليوم"],
    },
    {
      name: "service duration does not fit the day",
      reason: { kind: "duration_fit" },
      contains: ["لا يوجد في هذا اليوم وقت يكفي مدة الخدمة"],
    },
    { name: "day off", reason: { kind: "day_off" }, contains: ["إجازة"] },
    { name: "vacation", reason: { kind: "vacation" }, contains: ["لا يستقبل"] },
    { name: "fully booked", reason: { kind: "fully_booked" }, contains: ["محجوز"] },
    {
      name: "no day in range",
      reason: { kind: "fully_booked" },
      contains: ["محجوز"],
      noNearest: true as const,
    },
  ];

  it.each(cases)("shows $name copy without horizontal overflow", ({
    reason,
    contains,
    noNearest,
    useTodayAsDate,
  }) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const next = new Date(2030, 5, 11);
  const testDate = useTodayAsDate ? new Date() : baseProps.date;
    const { container } = render(
      <BookingWhen
        {...baseProps}
        date={testDate}
        slotEmptyReason={reason}
        nearestBookableDay={noNearest ? null : next}
        onOpenNearestDay={noNearest ? undefined : vi.fn()}
      />,
    );
    const note = screen.getByTestId("booking-empty-day");
    for (const text of contains) {
      expect(note.textContent).toContain(text);
    }
    if (noNearest) {
      expect(note.textContent).toContain("لا توجد مواعيد");
    }
    if (reason.kind === "min_notice") {
      expect(note.textContent).toContain("أقرب موعد متاح");
    }
    expect(container.scrollWidth).toBeLessThanOrEqual(390);
  });

  it("shows the nearest-day button with Cairo weekday wording", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const next = new Date(Date.UTC(2030, 5, 11, 10, 0, 0));
    const { container } = render(
      <BookingWhen
        {...baseProps}
        slotEmptyReason={{ kind: "min_notice", noticeHours: 2 }}
        nearestBookableDay={next}
        onOpenNearestDay={vi.fn()}
      />,
    );
    const note = screen.getByTestId("booking-empty-day");
    expect(note.querySelector("button.booking-add")?.textContent).toContain("أقرب موعد متاح");
    expect(container.scrollWidth).toBeLessThanOrEqual(390);
  });
});