import { describe, expect, it, vi } from "vitest";
import {
  BOOKING_CLOSED_MESSAGE,
  BOOKING_NOT_PAYABLE_YET_MESSAGE,
  paymentBlockMessage,
} from "../paymentBlockMessage";
import { mapPaymentInsertError } from "@/lib/db/payment-queries";

vi.mock("@/lib/paymob.functions", () => ({
  createPaymobCheckoutFn: vi.fn(async () => {
    throw new Error("BOOKING_NOT_PAYABLE_YET");
  }),
}));

describe("paymentBlockMessage", () => {
  it("maps the teacher-not-accepted refusal from every source", () => {
    expect(paymentBlockMessage(new Error("BOOKING_NOT_PAYABLE_YET"))).toBe(BOOKING_NOT_PAYABLE_YET_MESSAGE);
    // Supabase / PostgREST errors are plain objects, not Error instances.
    expect(paymentBlockMessage({ message: "BOOKING_NOT_PAYABLE_YET", code: "P0001" })).toBe(
      BOOKING_NOT_PAYABLE_YET_MESSAGE,
    );
    expect(paymentBlockMessage("BOOKING_NOT_PAYABLE_YET")).toBe(BOOKING_NOT_PAYABLE_YET_MESSAGE);
  });

  it("maps a closed booking from the database and the checkout server", () => {
    expect(paymentBlockMessage({ message: "BOOKING_CLOSED" })).toBe(BOOKING_CLOSED_MESSAGE);
    expect(paymentBlockMessage(new Error("This booking is closed."))).toBe(BOOKING_CLOSED_MESSAGE);
  });

  it("leaves other errors and empty values alone", () => {
    expect(paymentBlockMessage(new Error("network down"))).toBeNull();
    expect(paymentBlockMessage(undefined)).toBeNull();
    expect(paymentBlockMessage("1")).toBeNull();
  });

  it("copy uses the app's word for teacher and has no trailing period", () => {
    for (const m of [BOOKING_NOT_PAYABLE_YET_MESSAGE, BOOKING_CLOSED_MESSAGE]) {
      expect(m.endsWith(".")).toBe(false);
    }
    expect(BOOKING_NOT_PAYABLE_YET_MESSAGE).toContain("المدرس");
  });

  it("payment insert errors use matching i18n keys", () => {
    expect(mapPaymentInsertError({ message: "BOOKING_NOT_PAYABLE_YET" })).toBe(
      "bookFlow.paymentNotPayableYet",
    );
    expect(mapPaymentInsertError({ message: "BOOKING_CLOSED" })).toBe("bookFlow.paymentBookingClosed");
  });

  it("web Paymob checkout shows customer copy, not the raw code", async () => {
    vi.stubGlobal("window", { location: { assign: vi.fn() } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { redirectToPaymobCheckout } = await import("@/lib/paymob/paymobRedirect");
    await expect(redirectToPaymobCheckout("b1", "p1")).resolves.toEqual({
      ok: false,
      message: BOOKING_NOT_PAYABLE_YET_MESSAGE,
    });
    vi.unstubAllGlobals();
  });
});
