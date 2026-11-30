import { describe, expect, it } from "vitest";
import {
  discoveryLessonGroupTagKey,
  discoveryLessonGroupTitleKey,
} from "../discoveryLessonGroupCopy";

describe("discoveryLessonGroupCopy", () => {
  it("maps each launch lesson group to its own title and subtitle keys", () => {
    expect(discoveryLessonGroupTitleKey("quran-lessons")).toBe("home.doors.quranTitle");
    expect(discoveryLessonGroupTagKey("quran-lessons")).toBe("home.doors.quranBody");
    expect(discoveryLessonGroupTitleKey("language-learning")).toBe("home.doors.languagesTitle");
    expect(discoveryLessonGroupTagKey("language-learning")).toBe("home.doors.languagesBody");
    expect(discoveryLessonGroupTitleKey("music-lessons")).toBe("home.doors.musicTitle");
    expect(discoveryLessonGroupTagKey("music-lessons")).toBe("home.doors.musicBody");
  });

  it("does not fall through to music keys for languages", () => {
    expect(discoveryLessonGroupTitleKey("language-learning")).not.toBe("home.musicTitle");
    expect(discoveryLessonGroupTagKey("language-learning")).not.toBe("home.musicTag");
  });
});