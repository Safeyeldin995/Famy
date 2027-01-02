import { describe, expect, it } from "vitest";
import { onlineLessonJourneyIndex } from "../onlineLessonJourney";

describe("onlineLessonJourneyIndex", () => {
  it("freezes progress when the lesson is cancelled", () => {
    const start = "2030-06-01T14:00:00.000Z";
    const end = "2030-06-01T15:00:00.000Z";
    expect(
      onlineLessonJourneyIndex("cancelled", true, Date.parse("2030-06-01T13:50:00.000Z"), start, end),
    ).toBe(-1);
  });
});