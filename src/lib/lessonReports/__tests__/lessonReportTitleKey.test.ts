import { describe, expect, it } from "vitest";
import { lessonReportTitleKey } from "../lessonReports";

describe("lessonReportTitleKey", () => {
  it("names a Quran report «تقرير الحفظ», never a lesson", () => {
    expect(lessonReportTitleKey("quran", "view")).toBe("lessonReport.quranReportTitle");
    expect(lessonReportTitleKey("quran", "write")).toBe("lessonReport.write.quranTitle");
    expect(lessonReportTitleKey("quran", "edit")).toBe("lessonReport.write.quranEditTitle");
  });

  it("keeps the lesson wording for music and school lessons", () => {
    expect(lessonReportTitleKey("music", "view")).toBe("lessonReport.title");
    expect(lessonReportTitleKey("tutoring", "write")).toBe("lessonReport.write.title");
    expect(lessonReportTitleKey(null, "edit")).toBe("lessonReport.write.editTitle");
  });
});
