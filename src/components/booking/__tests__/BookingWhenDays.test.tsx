import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createAppQueryClient } from "@/lib/query/appQueryClient";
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
let useSlots: () => Query = () => query;
vi.mock("@/lib/db/queries", () => ({ useAvailableSlots: () => useSlots() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const start = new Date("2030-01-01T10:00:00Z");
const free = [{ start, end: new Date(+start + 3_600_000), label: "10:00" }];
const onDateChange = vi.fn();
const when = (error = false, onRetry = () => {}) => (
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
    error={error}
    onRetry={onRetry}
    onDateChange={onDateChange}
    onTimeChange={() => {}}
  />
);
const day = () => document.querySelectorAll<HTMLButtonElement>("#booking-date button")[2]!;

beforeEach(() => {
  onDateChange.mockClear();
  useSlots = () => query;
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

it("a failed refresh keeps the last answer: a day off stays off, a free day stays open", () => {
  query = { data: [], isSuccess: false, isError: true, isFetching: false };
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
  useSlots = () => useQuery({ queryKey: ["slots"], queryFn: read }) as unknown as Query;
  const Page = () => {
    const slots = useSlots() as Query & { refetch: () => void };
    return when(slots.isError, () => slots.refetch());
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
