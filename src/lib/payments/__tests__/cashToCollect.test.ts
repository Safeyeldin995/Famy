import { describe, expect, it } from "vitest";
import { cashToCollect } from "@/lib/payments/cashToCollect";

describe("cashToCollect", () => {
  it("is the cash payment amount (total with fee and VAT), not the booking value", () => {
    expect(cashToCollect({ methodType: "cash", paymentStatus: "pending", paymentAmount: 1165 }, "confirmed", 1165)).toBe(1165);
    expect(cashToCollect({ methodType: "cash", paymentStatus: "pending", paymentAmount: "1165.00" }, "completed")).toBe(1165);
  });
  it("falls back to the booking total when the payment has no amount", () => {
    expect(cashToCollect({ methodType: "cash", paymentStatus: "pending", paymentAmount: null }, "confirmed", 1165)).toBe(1165);
  });
  it("is null when there is nothing to collect", () => {
    expect(cashToCollect({ methodType: "online", paymentStatus: "pending", paymentAmount: 1165 }, "confirmed")).toBeNull();
    expect(cashToCollect({ methodType: "cash", paymentStatus: "captured", paymentAmount: 1165 }, "completed")).toBeNull();
    expect(cashToCollect({ methodType: "cash", paymentStatus: "pending", paymentAmount: 1165 }, "cancelled")).toBeNull();
    expect(cashToCollect(null, "confirmed")).toBeNull();
  });
});
