import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bookingDisabledReason } from "@shared/booking/disabledReason";

describe("booking schedule slot errors", () => {
  it("prefers retry copy over empty-day when slots failed", () => {
    expect(
      bookingDisabledReason({
        step: "schedule",
        allowed: false,
        submitting: false,
        hasDate: true,
        hasSlots: false,
        error: true,
      }),
    ).toBe("bookingUx.retryLoad");
  });

  it("wires slot load failure into the sticky bottom bar on the when step", () => {
    const screen = readFileSync(
      path.join(import.meta.dirname, "../../app/(customer)/book/[providerId].tsx"),
      "utf8",
    );
    expect(screen).toMatch(/const slotsLoadFailed = onScheduleStep && readFailed\(slots\)/);
    expect(screen).toMatch(/error: !!blocked \|\| slotsLoadFailed/);
  });
});
