import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import { BookingWhen } from "../BookingWhen";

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

describe("BookingWhen empty day at 390px", () => {
  it("shows minimum-notice copy and nearest-day action without horizontal overflow", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const day = new Date(2030, 5, 10);
    const next = new Date(2030, 5, 11);
    const onNearest = vi.fn();
    const { container } = render(
      <BookingWhen
        providerId="p"
        serviceId="s"
        addressId={null}
        service={{} as never}
        durationMinutes={90}
        maxAdvanceDays={14}
        cairoTime
        locale="ar-EG-u-nu-latn"
        date={day}
        time={null}
        slots={[]}
        loading={false}
        error={false}
        onRetry={() => {}}
        onDateChange={() => {}}
        onTimeChange={() => {}}
        slotEmptyReason={{ kind: "min_notice", noticeHours: 4 }}
        nearestBookableDay={next}
        onOpenNearestDay={onNearest}
      />,
    );
    const note = screen.getByTestId("booking-empty-day");
    expect(note.textContent).toContain("4 ساعات");
    expect(note.textContent).toContain("أقرب موعد متاح");
    expect(container.scrollWidth).toBeLessThanOrEqual(390);
  });
});
