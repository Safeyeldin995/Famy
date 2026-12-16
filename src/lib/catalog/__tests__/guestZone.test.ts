// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { readGuestZoneId, writeGuestZoneId } from "../guestZone";

describe("guest browsing area", () => {
  beforeEach(() => window.localStorage.clear());

  it("remembers and clears the picked area", () => {
    expect(readGuestZoneId()).toBeNull();
    writeGuestZoneId("zone-1");
    expect(readGuestZoneId()).toBe("zone-1");
    writeGuestZoneId(null);
    expect(readGuestZoneId()).toBeNull();
  });
});
