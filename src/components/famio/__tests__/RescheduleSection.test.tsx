import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RescheduleSection } from "../RescheduleSection";

const state = vi.hoisted(() => ({
  requests: [] as { id: string; status: string; requested_by: string; proposed_start_at: string; proposed_end_at: string }[],
  slots: [] as { label: string; start: Date; end: Date }[],
  emptyReason: { kind: "day_off" as const },
  requestMutate: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/booking/BookingWhen", () => ({
  BookingWhen: (props: {
    slotEmptyReason?: { kind: string } | null;
    loading?: boolean;
    onDateChange?: (d: Date) => void;
  }) => (
    <div data-testid="booking-when-mock">
      {props.loading ? <span>loading</span> : null}
      {props.slotEmptyReason && props.slotEmptyReason.kind !== "has_slots" ? (
        <div data-testid="booking-empty-day">empty:{props.slotEmptyReason.kind}</div>
      ) : null}
    </div>
  ),
}));
vi.mock("@/lib/db/queries", () => ({
  useRescheduleRequests: () => ({ data: state.requests }),
  useRequestReschedule: () => ({ mutate: state.requestMutate, isPending: false }),
  useRespondReschedule: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelRescheduleRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useAvailableSlots: () => ({
    data: state.slots,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useBookingSchedulingSettings: () => ({ data: { max_advance_days: 14 } }),
  useSlotDayEmptyReason: () => ({
    data: null,
    reason: state.emptyReason,
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
  useNearestBookableDayAfter: () => ({
    data: null,
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
}));

afterEach(() => {
  cleanup();
  state.requests = [];
  state.slots = [];
  state.emptyReason = { kind: "day_off" };
  state.requestMutate.mockClear();
});

const base = {
  bookingId: "b1",
  viewer: "customer" as const,
  customerId: "c1",
  status: "confirmed",
  currentStart: "2030-06-10T10:00:00.000Z",
  currentEnd: "2030-06-10T11:00:00.000Z",
  providerId: "p1",
  serviceId: "s1",
  serviceMode: "online",
  service: { duration_min: 60 },
};

describe("RescheduleSection online modification (#1089) and empty day (#1076)", () => {
  it("hides the picker once an online lesson can no longer be rescheduled", () => {
    const { container } = render(
      <RescheduleSection {...base} onlineModificationClosed serviceMode="online" />,
    );
    expect(container.innerHTML).toBe("");
    expect(screen.queryByTestId("booking-when-mock")).toBeNull();
    expect(state.requestMutate).not.toHaveBeenCalled();
  });

  it("shows empty-day reason on the picker before the lesson starts", () => {
    state.slots = [];
    render(<RescheduleSection {...base} onlineModificationClosed={false} />);
    fireEvent.click(screen.getByRole("button", { name: /requestButton|طلب موعد آخر/i }));
    expect(screen.getByTestId("booking-empty-day").textContent).toContain("day_off");
    expect(state.requestMutate).not.toHaveBeenCalled();
  });

  it("keeps the #1064 history arrow between actor and proposed time", () => {
    state.requests = [
      {
        id: "r1",
        status: "accepted",
        requested_by: "c1",
        proposed_start_at: "2030-06-11T10:00:00.000Z",
        proposed_end_at: "2030-06-11T11:00:00.000Z",
      },
    ];
    const { container } = render(<RescheduleSection {...base} serviceMode="at_home" />);
    expect(container.querySelector(".rtl-flip")).toBeTruthy();
  });
});