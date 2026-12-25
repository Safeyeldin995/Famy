import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createAppQueryClient } from "@/lib/query/appQueryClient";
import { BookingWhen } from "../BookingWhen";
import type { AvailableSlotsWindowBundle } from "@/lib/booking/availableSlotsWindow";

type Query = {
  data?: { start: Date; end: Date; label: string }[];
  isSuccess: boolean;
  isError: boolean;
  isFetching: boolean;
  /** When set, the cached window has no bookable times (day off). */
  emptyWindow?: boolean;
};

const provider = {
  vacation_mode: false,
  min_notice_hours: 0,
  max_advance_days: 30,
  buffer_minutes: 0,
} as const;

const fullWindow = (): AvailableSlotsWindowBundle => ({
  provider,
  rules: Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    start_time: "09:00",
    end_time: "18:00",
  })),
  vacations: [],
  exceptions: [],
  booked: [],
  expiryValue: null,
});

const emptyWindow = (): AvailableSlotsWindowBundle => ({
  provider,
  rules: [],
  vacations: [],
  exceptions: [],
  booked: [],
  expiryValue: null,
});

let query: Query;

const start = new Date("2030-01-01T10:00:00Z");
const free = [{ start, end: new Date(+start + 3_600_000), label: "10:00" }];
const onDateChange = vi.fn();

const windowFromQuery = (): AvailableSlotsWindowBundle | undefined => {
  if (query.isError && query.data == null && !query.isSuccess) return undefined;
  if (query.emptyWindow) return emptyWindow();
  if (query.isSuccess || query.data != null) return fullWindow();
  return undefined;
};

const when = (error = false, onRetry = () => {}) => (
  <BookingWhen
    providerId="p"
    serviceId="s"
    addressId={null}
    service={{ fixed_start_time: null } as never}
    durationMinutes={60}
    maxAdvanceDays={5}
    cairoTime
    locale="en"
    date={null}
    time={null}
    slots={query.data ?? []}
    loading={false}
    error={error}
    onRetry={onRetry}
    onDateChange={onDateChange}
    onTimeChange={() => {}}
    schedulePage={0}
    onSchedulePageChange={() => {}}
    slotWindow={{
      data: windowFromQuery(),
      isFetching: query.isFetching,
      isError: query.isError,
      isSuccess: query.isSuccess,
      refetch: onRetry,
    }}
    slotLoadOpts={{ cairoTime: true }}
  />
);

const day = () => document.querySelectorAll<HTMLButtonElement>("#booking-date button")[2]!;

beforeEach(() => {
  onDateChange.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
  query = { data: [], isSuccess: true, isError: false, isFetching: true, emptyWindow: true };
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
  expect(document.getElementById("booking-date")).toBeTruthy();
});

it("a failed refresh keeps the last answer: a day off stays off, a free day stays open", () => {
  query = {
    data: [],
    isSuccess: false,
    isError: true,
    isFetching: false,
    emptyWindow: true,
  };
  const { rerender } = render(when());
  expect(day().disabled).toBe(true);
  expect(day().getAttribute("aria-busy")).toBe("false");
  query = { data: free, isSuccess: false, isError: true, isFetching: false };
  rerender(when());
  expect(day().disabled).toBe(false);
});

it("offline on the first read: the day opens and shows the retry, it is not stuck loading", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const read = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const Page = () => {
    const windowQuery = useQuery({ queryKey: ["slots-window"], queryFn: read });
    return (
      <BookingWhen
        providerId="p"
        serviceId="s"
        addressId={null}
        service={{ fixed_start_time: null } as never}
        durationMinutes={60}
        maxAdvanceDays={5}
        cairoTime
        locale="en"
        date={null}
        time={null}
        slots={[]}
        loading={false}
        error={readFailed(windowQuery)}
        onRetry={() => windowQuery.refetch()}
        onDateChange={onDateChange}
        onTimeChange={() => {}}
        schedulePage={0}
        onSchedulePageChange={() => {}}
        slotWindow={{
          data: windowQuery.data,
          isFetching: windowQuery.isFetching,
          isError: windowQuery.isError,
          isSuccess: windowQuery.isSuccess,
          refetch: () => windowQuery.refetch(),
        }}
        slotLoadOpts={{ cairoTime: true }}
      />
    );
  };
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  expect(day().getAttribute("aria-busy")).toBe("true");
  await waitFor(() => expect(day().disabled).toBe(false));
  expect(day().getAttribute("aria-busy")).toBe("false");
  const asked = read.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: /retry/i }));
  await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(asked));
});

function readFailed(query: { isError: boolean; data?: unknown }) {
  return query.isError && query.data == null;
}