import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const paymentState: { data: unknown } = { data: null };
vi.mock("@/lib/db/payment-queries", () => ({
  useBookingPayment: () => paymentState,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import {
  ClosedBookingWalletRefund,
  closedBookingRefundedToWallet,
} from "@/components/booking/ClosedBookingWalletRefund";

// Same shape as a wallet-paid in-home booking after a free customer cancel (#917).
const walletRefunded = {
  status: "captured",
  metadata: {
    wallet_checkout: { applied: 937 },
    refund_settled_via_wallet: true,
    wallet_refund_portion: 937,
  },
};

describe("ClosedBookingWalletRefund", () => {
  afterEach(() => {
    cleanup();
    paymentState.data = null;
  });

  it("derives the notice for a captured payment refunded to the wallet", () => {
    expect(closedBookingRefundedToWallet(walletRefunded, "cancelled")).toBe(true);
    expect(closedBookingRefundedToWallet(walletRefunded, "completed")).toBe(false);
    expect(
      closedBookingRefundedToWallet({ status: "captured", metadata: {} }, "cancelled"),
    ).toBe(false);
    expect(closedBookingRefundedToWallet(null, "cancelled")).toBe(false);
  });

  it("renders the notice with its test id on a cancelled booking", () => {
    paymentState.data = walletRefunded;
    render(<ClosedBookingWalletRefund bookingId="b1" bookingStatus="cancelled" />);
    const notice = screen.getByTestId("closed-booking-wallet-refund");
    expect(notice.textContent).toContain("payment.refundedToWallet");
  });

  it("renders nothing when the refund is not settled in the wallet", () => {
    paymentState.data = { status: "captured", metadata: { wallet_checkout: { applied: 937 } } };
    render(<ClosedBookingWalletRefund bookingId="b1" bookingStatus="cancelled" />);
    expect(screen.queryByTestId("closed-booking-wallet-refund")).toBeNull();
  });
});
