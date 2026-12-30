import { describe, expect, it } from "vitest";
import { MY_PROVIDER_SCALAR_COLUMNS, MY_PROVIDER_SELECT } from "@/lib/provider/myProviderSelect";

describe("my-provider select contract", () => {
  it("loads booking rules columns in the real provider query", () => {
    for (const column of ["buffer_minutes", "min_notice_hours", "max_advance_days"] as const) {
      expect(MY_PROVIDER_SCALAR_COLUMNS).toContain(column);
      expect(MY_PROVIDER_SELECT).toContain(column);
    }
  });

  it("loads max_children_per_booking for profile babysitting UI", () => {
    expect(MY_PROVIDER_SCALAR_COLUMNS).toContain("max_children_per_booking");
    expect(MY_PROVIDER_SELECT).toContain("max_children_per_booking");
  });
});
