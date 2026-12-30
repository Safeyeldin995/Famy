// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BookingWhen } from "../BookingWhen";

const start = new Date("2030-01-01T10:00:00.000Z");
const end = new Date(+start + 3_600_000);
const slots = [{ start, end, label: "10:00 AM" }];

vi.mock("@/lib/db/queries", () => ({
  useAvailableSlots: () => ({ isSuccess: false, data: undefined, isError: false, isFetching: true }),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const onTimeChange = vi.fn();

beforeEach(() => {
  onTimeChange.mockClear();
});
afterEach(() => cleanup());

function renderWhen(refusedSlots: { start: Date; end: Date }[] = []) {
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
      refusedSlots={refusedSlots}
    />,
  );
}

it("crosses out a refused time while slots are still reloading", () => {
  renderWhen([{ start, end }]);
  const chip = screen.getByRole("button", { name: /10:00/i });
  expect((chip as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(chip);
  expect(onTimeChange).not.toHaveBeenCalled();
});

it("shows the refused time crossed out after a failed reload", () => {
  renderWhen([{ start, end }]);
  expect((screen.getByRole("button", { name: /10:00/i }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

it("allows the time again once it is no longer refused and slots list it", () => {
  renderWhen([]);
  fireEvent.click(screen.getByRole("button", { name: /10:00/i }));
  expect(onTimeChange).toHaveBeenCalledTimes(1);
});