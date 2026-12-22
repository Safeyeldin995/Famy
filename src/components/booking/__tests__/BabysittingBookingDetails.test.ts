import { describe, expect, it } from "vitest";
import { babysittingPickerMembers, toggleBabysittingChild } from "../BabysittingBookingDetails";
import { walletCheckoutInfo } from "@/lib/payments/walletCheckoutInfo";
import { upcomingPaymentLine } from "@/lib/booking/upcomingNextSteps";

const start = new Date("2026-12-20T10:00:00+02:00");

describe("web babysitting picker", () => {
  it("offers children only: a 76-year-old family member is not shown", () => {
    const members = [
      { id: "kid", full_name: "ليلى", date_of_birth: "2021-05-01" },
      { id: "grandma", full_name: "سناء", date_of_birth: "1950-01-01" },
      { id: "nodob", full_name: "عمر", date_of_birth: null },
    ];
    expect(babysittingPickerMembers(members, start, []).map((m) => m.id)).toEqual(["kid", "nodob"]);
  });

  it("selects several children up to the sitter's maximum", () => {
    let ids: string[] = [];
    ids = toggleBabysittingChild(ids, "a", 2);
    ids = toggleBabysittingChild(ids, "b", 2);
    ids = toggleBabysittingChild(ids, "c", 2);
    expect(ids).toEqual(["a", "b"]);
    expect(toggleBabysittingChild(ids, "a", 2)).toEqual(["b"]);
  });
});

describe("wallet payment label", () => {
  const meta = {
    wallet_checkout: {
      applied: true,
      wallet_spent: 937,
      card_amount: 0,
      paid_via_wallet_only: true,
    },
  };
  it("reads a wallet-only payment from the payment row", () => {
    expect(walletCheckoutInfo(meta)).toEqual({ walletSpent: 937, cardAmount: 0, walletOnly: true });
    expect(walletCheckoutInfo({})).toBeNull();
  });
  it("a wallet-paid booking never reads «paid by card»", () => {
    const line = upcomingPaymentLine(
      { status: "captured", payment_method_type: "online", amount: 937, metadata: meta },
      (n) => String(n),
    );
    expect(line?.key).toBe("bookingDetail.paidFromWallet");
  });
});
