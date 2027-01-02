import { describe, expect, it } from "vitest";
import { onlineTutoringServicesBookableNow } from "../onlineTutorRequestEligibility";

describe("onlineTutoringServicesBookableNow", () => {
  const row = (id: string, slug: string) => ({
    service: { id, category: { slug } },
  });

  it("returns tutoring services that are bookable online now", () => {
    const bookable = new Map([
      ["a", 300],
      ["b", 200],
    ]);
    expect(
      onlineTutoringServicesBookableNow(
        [row("a", "languages"), row("b", "babysitting"), row("c", "quran")],
        bookable,
      ).map((r) => r.service?.id),
    ).toEqual(["a"]);
  });

  it("is empty when bookable map is unknown", () => {
    expect(onlineTutoringServicesBookableNow([row("a", "languages")], null)).toEqual([]);
    expect(onlineTutoringServicesBookableNow([row("a", "languages")], undefined)).toEqual([]);
  });
});