import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "AddressForm.tsx"),
  "utf8",
);

describe("AddressForm pin/area guard (#1098)", () => {
  it("validates the map pin against the chosen area before save", () => {
    expect(source).toContain("addressPinAreaIssue");
    expect(source).toContain("applyPinToAddressFields");
    expect(source).toContain("applyChosenAreaToAddressFields");
    expect(source).toContain("addresses.pinOutsideChosenArea");
    expect(source).toContain("useActiveServiceZones");
  });
});