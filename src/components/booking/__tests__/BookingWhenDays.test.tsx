import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BookingWhen } from "../BookingWhen";

// A day was tappable while its free times were still loading, then turned into a day off under
// the customer's finger. It opens only once its times are known (or failed, to offer a retry).
type Query = {
  data?: { start: Date; end: Date; label: string }[];
  isSuccess: boolean;
  isError: boolean;
  isFetching: boolean;
};
let query: Query;
vi.mock("@/lib/db/queries", () => ({ useAvailableSlots: () => query }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const start = new Date("2030-01-01T10:00:00Z");
const free = [{ start, end: new Date(+start + 3_600_000), label: "10:00" }];
const onDateChange = vi.fn();
const when = () => (
  <BookingWhen
    providerId="p"
    serviceId="s"
    addressId={null}
    service={{} as never}
    durationMinutes={60}
    maxAdvanceDays={5}
    cairoTime
    locale="en"
    date={null}
    time={null}
    slots={[]}
    loading={false}
    error={false}
    onRetry={() => {}}
    onDateChange={onDateChange}
    onTimeChange={() => {}}
  />
);
const day = () => document.querySelectorAll<HTMLButtonElement>("#booking-date button")[2]!;

beforeEach(() => onDateChange.mockClear());
afterEach(cleanup);

it("a day cannot be picked until its times are loaded", () => {
  query = { isSuccess: false, isError: false, isFetching: true };
  const { rerender } = render(when());
  expect(day().disabled).toBe(true);
  expect(day().getAttribute("aria-busy")).toBe("true");
  fireEvent.click(day());
  expect(onDateChange).not.toHaveBeenCalled();

  query = { data: free, isSuccess: true, isError: false, isFetching: false };
  rerender(when());
  expect(day().getAttribute("aria-busy")).toBe("false");
  fireEvent.click(day());
  expect(onDateChange).toHaveBeenCalledTimes(1);
});

it("a known day off stays off while its times are refreshed", () => {
  query = { data: [], isSuccess: true, isError: false, isFetching: true };
  render(when());
  expect(day().disabled).toBe(true);
  expect(day().getAttribute("aria-busy")).toBe("false");
});

it("a free day stays open while its times are refreshed, and a failed one opens for a retry", () => {
  query = { data: free, isSuccess: true, isError: false, isFetching: true };
  const { rerender } = render(when());
  expect(day().disabled).toBe(false);
  query = { isSuccess: false, isError: true, isFetching: false };
  rerender(when());
  expect(day().disabled).toBe(false);
  expect(screen.getByLabelText("bookFlow.datesLabel")).toBeTruthy();
});
