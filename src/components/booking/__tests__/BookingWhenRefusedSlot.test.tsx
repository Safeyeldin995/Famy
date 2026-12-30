// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BookingWhen } from "../BookingWhen";

const start = new Date("2030-01-01T10:00:00.000Z");
const end = new Date(+start + 3_600_000);
const slots = [{ start, end, label: "10:00 AM" }];
const refusedAt = 5_000;

vi.mock("@/lib/db/queries", () => ({
  useAvailableSlots: () => ({
    isSuccess: false,
    data: undefined,
    isError: false,
    isFetching: true,
  }),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const onTimeChange = vi.fn();

beforeEach(() => {
  onTimeChange.mockClear();
});
afterEach(() => cleanup());

function renderWhen(
  refusedSlots: { start: Date; end: Date; refusedAt?: number }[] = [],
  slotsDataUpdatedAt = 0,
) {
  return render(
    <BookingWhen
      providerId="p"
      serviceId="s"
      addressId={null}
      service={{} as never}
      durationMinutes={60}
      maxAdvanceDays={14}
      cairoTime={false}
      locale="en"
      date={start}
      time="10:00 AM"
      slots={slots}
      loading={false}
      error={false}
      onRetry={() => {}}
      onDateChange={() => {}}
      onTimeChange={onTimeChange}
      refusedSlots={refusedSlots.map((row) => ({ ...row, refusedAt: row.refusedAt ?? refusedAt }))}
      slotsDataUpdatedAt={slotsDataUpdatedAt}
    />,
  );
}

it("crosses out a refused time while the on-screen list is older than the refusal", () => {
  renderWhen([{ start, end }], refusedAt - 1);
  const chip = screen.getByRole("button", { name: /10:00/i });
  expect((chip as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(chip);
  expect(onTimeChange).not.toHaveBeenCalled();
});

it("enables the chip after a successful reload moves slots data past the refusal", () => {
  renderWhen([{ start, end }], refusedAt + 1);
  fireEvent.click(screen.getByRole("button", { name: /10:00/i }));
  expect(onTimeChange).toHaveBeenCalledTimes(1);
});

it("allows the time when nothing is actively refused", () => {
  renderWhen([], refusedAt + 1);
  fireEvent.click(screen.getByRole("button", { name: /10:00/i }));
  expect(onTimeChange).toHaveBeenCalledTimes(1);
});
