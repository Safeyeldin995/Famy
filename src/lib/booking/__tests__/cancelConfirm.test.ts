import { describe, expect, it } from "vitest";
import { cancelBlockReason, cancelFeeState } from "../cancelConfirm";

describe("cancel confirm waits for the fee (#741)", () => {
  it("a pending request is free and never waits", () => {
    expect(
      cancelFeeState({ status: "pending", feeLoading: true, feeError: false, feeLoaded: false }),
    ).toBe("free");
  });

  it("blocks confirm while the fee loads or failed", () => {
    for (const s of [
      { feeLoading: true, feeError: false, feeLoaded: false },
      { feeLoading: false, feeError: false, feeLoaded: false },
      { feeLoading: false, feeError: true, feeLoaded: false },
    ]) {
      const feeState = cancelFeeState({ status: "confirmed", ...s });
      expect(feeState === "loading" || feeState === "error").toBe(true);
      expect(
        cancelBlockReason({ feeState, reasonSelected: true, requiresNote: false, note: "" }),
      ).toBe("fee");
    }
  });

  it("allows confirm once the fee is known and a reason is chosen", () => {
    const feeState = cancelFeeState({
      status: "confirmed",
      feeLoading: false,
      feeError: false,
      feeLoaded: true,
    });
    expect(feeState).toBe("known");
    expect(cancelBlockReason({ feeState, reasonSelected: false, requiresNote: false, note: "" })).toBe(
      "reason",
    );
    expect(cancelBlockReason({ feeState, reasonSelected: true, requiresNote: true, note: "  " })).toBe(
      "note",
    );
    expect(cancelBlockReason({ feeState, reasonSelected: true, requiresNote: true, note: "x" })).toBeNull();
  });
});
