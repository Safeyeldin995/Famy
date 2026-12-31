import { describe, expect, it, vi } from "vitest";

const fromMock = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: unknown[]) => fromMock(...args),
  },
}));

describe("bookingHasRecordedPayment", () => {
  it("returns true when a payment row exists for the booking", async () => {
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      in: vi.fn(() => builder),
      limit: vi.fn(async () => ({ data: [{ id: "pay-1" }], error: null })),
    };
    fromMock.mockReturnValue(builder);
    const { bookingHasRecordedPayment } = await import("../bookingPaymentVerify");
    await expect(bookingHasRecordedPayment("booking-1")).resolves.toBe(true);
    expect(builder.eq).toHaveBeenCalledWith("booking_id", "booking-1");
  });

  it("returns false when duplicate insert fired but no row belongs to this booking", async () => {
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      in: vi.fn(() => builder),
      limit: vi.fn(async () => ({ data: [], error: null })),
    };
    fromMock.mockReturnValue(builder);
    const { bookingHasRecordedPayment } = await import("../bookingPaymentVerify");
    await expect(bookingHasRecordedPayment("booking-2")).resolves.toBe(false);
  });
});