import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const guardMigration = readFileSync(
  new URL(
    "../../../../supabase/migrations/20261230120000_address_pin_area_guard.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("address pin area guard migration (#1098)", () => {
  it("rejects saves when resolve_zone does not match the address area", () => {
    expect(guardMigration).toContain("ADDRESS_PIN_OUTSIDE_CHOSEN_AREA");
    expect(guardMigration).toContain("resolve_zone(NEW.lat, NEW.lng)");
    expect(guardMigration).toContain("trg_validate_address_pin_area");
  });
});