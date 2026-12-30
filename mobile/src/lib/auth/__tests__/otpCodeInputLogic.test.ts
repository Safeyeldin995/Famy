import { describe, expect, it, vi } from "vitest";
import { OTP_LENGTH, applyOtpBackspace, applyOtpDigitInput } from "../otpCodeInputLogic";

/** Mirrors OtpCodeInput cellsRef + onComplete-once wiring. */
function otpInputHarness() {
  const cellsRef = { current: Array.from({ length: OTP_LENGTH }, () => "") };
  const lastCompleteRef = { current: "" };
  const onComplete = vi.fn<(code: string) => void>();
  const handleInput = (index: number, raw: string) => {
    const result = applyOtpDigitInput(cellsRef.current, index, raw);
    cellsRef.current = result.next;
    if (result.complete) {
      const code = result.next.join("");
      if (code !== lastCompleteRef.current) {
        lastCompleteRef.current = code;
        onComplete(code);
      }
    }
    return result;
  };
  const handleBackspace = (index: number) => {
    const result = applyOtpBackspace(cellsRef.current, index);
    cellsRef.current = result.next;
    return result;
  };
  const syncFromOutside = (next: string[]) => {
    cellsRef.current = next;
    if (!next.some((digit) => digit.length > 0)) lastCompleteRef.current = "";
  };
  return { handleInput, handleBackspace, syncFromOutside, onComplete, cells: () => [...cellsRef.current] };
}

describe("mobile otp input logic", () => {
  it("fills digits sequentially and marks complete at six digits", () => {
    let cells = Array.from({ length: OTP_LENGTH }, () => "");
    const first = applyOtpDigitInput(cells, 0, "12");
    cells = first.next;
    expect(cells.slice(0, 2)).toEqual(["1", "2"]);
    expect(first.complete).toBe(false);

    const pasted = applyOtpDigitInput(cells, 2, "345678");
    expect(pasted.complete).toBe(true);
    expect(pasted.next.join("")).toBe("123456");
  });

  it("accepts Arabic-Indic OTP digits", () => {
    const arabicSix = "١٢٣٤٥٦";
    const pasted = applyOtpDigitInput(Array.from({ length: OTP_LENGTH }, () => ""), 0, arabicSix);
    expect(pasted.complete).toBe(true);
    expect(pasted.next.join("")).toBe("123456");
  });

  it("replaces a filled box instead of shifting the code", () => {
    const cells = ["1", "2", "3", "4", "5", "6"];
    const typedAfter = applyOtpDigitInput(cells, 2, "39");
    expect(typedAfter.next.join("")).toBe("129456");
    expect(typedAfter.focusIndex).toBe(3);
    const typedBefore = applyOtpDigitInput(cells, 0, "71");
    expect(typedBefore.next.join("")).toBe("723456");
    expect(typedBefore.complete).toBe(true);
  });

  it("moves focus back on backspace", () => {
    const cells = ["1", "2", "", "", "", ""];
    const cleared = applyOtpBackspace(cells, 2);
    expect(cleared.next[1]).toBe("");
    expect(cleared.focusIndex).toBe(1);
  });

  it("harness keeps rapid digits in order (237514)", () => {
    const { handleInput, cells, onComplete } = otpInputHarness();
    "237514".split("").forEach((digit, index) => handleInput(index, digit));
    expect(cells().join("")).toBe("237514");
    expect(onComplete).toHaveBeenCalledOnce();
    expect(onComplete).toHaveBeenCalledWith("237514");
  });

  it("harness allows typing again after an external clear", () => {
    const harness = otpInputHarness();
  harness.handleInput(0, "237514");
    harness.syncFromOutside(Array.from({ length: OTP_LENGTH }, () => ""));
    harness.handleInput(0, "1");
    harness.handleInput(1, "2");
    expect(harness.cells().slice(0, 2)).toEqual(["1", "2"]);
  });

  it("harness handles backspace after rapid entry", () => {
    const harness = otpInputHarness();
    harness.handleInput(0, "23");
    harness.handleBackspace(2);
    expect(harness.cells().slice(0, 3)).toEqual(["2", "", ""]);
  });

  it("chains rapid digit applies through a ref (stale render safe)", () => {
    let cells = Array.from({ length: OTP_LENGTH }, () => "");
    const apply = (index: number, raw: string) => {
      const result = applyOtpDigitInput(cells, index, raw);
      cells = result.next;
      return result;
    };
    apply(0, "2");
    apply(1, "3");
    apply(2, "7");
    apply(3, "5");
    apply(4, "1");
    const last = apply(5, "4");
    expect(cells.join("")).toBe("237514");
    expect(last.complete).toBe(true);
  });
});
