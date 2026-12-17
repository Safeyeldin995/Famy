import { describe, expect, it } from "vitest";
// D1: the app and the web share one cancel-fee rule (src/lib/booking/cancelConfirm.ts).
import { cancelBlockReason, cancelFeeState } from "@shared/booking/cancelConfirm";

describe("shared cancel confirm rule (mobile import, #741)", () => {
  it("blocks confirm while the fee loads or failed, allows it once known", () => {
    const loading = cancelFeeState({
      status: "confirmed",
      feeLoading: true,
      feeError: false,
      feeLoaded: false,
    });
    const failed = cancelFeeState({
      status: "confirmed",
      feeLoading: false,
      feeError: true,
      feeLoaded: false,
    });
    const known = cancelFeeState({
      status: "confirmed",
      feeLoading: false,
      feeError: false,
      feeLoaded: true,
    });
    expect([loading, failed, known]).toEqual(["loading", "error", "known"]);
    for (const feeState of [loading, failed]) {
      expect(
        cancelBlockReason({ feeState, reasonSelected: true, requiresNote: false, note: "" }),
      ).toBe("fee");
    }
    expect(
      cancelBlockReason({ feeState: known, reasonSelected: true, requiresNote: false, note: "" }),
    ).toBeNull();
  });

  it("a pending request has no fee to wait for", () => {
    expect(
      cancelFeeState({ status: "pending", feeLoading: true, feeError: false, feeLoaded: false }),
    ).toBe("free");
  });
});
