import { describe, expect, it } from "vitest";
import {
  capabilityOnlineAllowed,
  onlineTeachingCapabilities,
} from "../teachingCapabilities";

describe("capabilityOnlineAllowed (#641)", () => {
  it("is false for music, whose category is at home only", () => {
    expect(
      capabilityOnlineAllowed({
        online_allowed: true,
        category: { online_allowed: false },
      }),
    ).toBe(false);
  });

  it("is true for Quran and languages, whose category and service allow online", () => {
    expect(
      capabilityOnlineAllowed({ online_allowed: true, category: { online_allowed: true } }),
    ).toBe(true);
  });

  it("is false when the service itself has online off", () => {
    expect(
      capabilityOnlineAllowed({ online_allowed: false, category: { online_allowed: true } }),
    ).toBe(false);
  });

  it("fails closed when the category or service can't be read", () => {
    expect(capabilityOnlineAllowed({ online_allowed: true, category: null })).toBe(false);
    expect(capabilityOnlineAllowed(null)).toBe(false);
    expect(capabilityOnlineAllowed(undefined)).toBe(false);
  });
});

describe("onlineTeachingCapabilities (#641)", () => {
  it("drops capabilities that can't be taught online and keeps the rest in order", () => {
    const caps = [
      { id: "quran", onlineAllowed: true },
      { id: "music", onlineAllowed: false },
      { id: "lang", onlineAllowed: true },
    ];
    expect(onlineTeachingCapabilities(caps).map((c) => c.id)).toEqual(["quran", "lang"]);
  });

  it("keeps rows whose online flag wasn't loaded (fixtures, previews)", () => {
    const rows: { id: string; onlineAllowed?: boolean }[] = [{ id: "x" }];
    expect(onlineTeachingCapabilities(rows).map((c) => c.id)).toEqual(["x"]);
  });
});
