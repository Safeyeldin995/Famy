import { describe, expect, it } from "vitest";
import { bookingBackAction, isUserBackAction } from "../bookingBack";

describe("booking back (#1096)", () => {
  it("steps back while step > 0", () => {
    expect(bookingBackAction(3, true)).toEqual({ type: "step", to: 2 });
    expect(bookingBackAction(1, false)).toEqual({ type: "step", to: 0 });
  });

  it("confirms before leaving step 0 with choices", () => {
    expect(bookingBackAction(0, true)).toEqual({ type: "confirmExit" });
  });

  it("exits step 0 when nothing was chosen", () => {
    expect(bookingBackAction(0, false)).toEqual({ type: "exit" });
  });

  it("recognises user-initiated history pops", () => {
    expect(isUserBackAction("POP")).toBe(true);
    expect(isUserBackAction("REPLACE")).toBe(false);
  });
});