import { describe, expect, it } from "vitest";
import { bookingBackAction, isUserBackAction } from "../bookingBack";

describe("booking back button (#793)", () => {
  it("goes one step back on steps 2-4 and keeps the flow", () => {
    expect(bookingBackAction(3, true)).toEqual({ type: "step", to: 2 });
    expect(bookingBackAction(1, false)).toEqual({ type: "step", to: 0 });
  });

  it("asks before leaving step 1 with choices made", () => {
    expect(bookingBackAction(0, true)).toEqual({ type: "confirmExit" });
  });

  it("leaves step 1 straight away when nothing was chosen", () => {
    expect(bookingBackAction(0, false)).toEqual({ type: "exit" });
  });

  it("only treats back/pop as the user going back, never replace after booking", () => {
    expect(isUserBackAction("GO_BACK")).toBe(true);
    expect(isUserBackAction("POP")).toBe(true);
    expect(isUserBackAction("REPLACE")).toBe(false);
    expect(isUserBackAction("NAVIGATE")).toBe(false);
    expect(isUserBackAction(undefined)).toBe(false);
  });
});
