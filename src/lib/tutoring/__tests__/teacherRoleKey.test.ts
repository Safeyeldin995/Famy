import { describe, expect, it } from "vitest";
import { teacherRoleKey } from "../teachingCapabilities";
import { customerRoleLabel } from "@/components/famio/customerProviders";

describe("teacher labels per section", () => {
  it("names Quran and music teachers by their section", () => {
    expect(teacherRoleKey("quran")).toBe("roles.quranTeacher");
    expect(teacherRoleKey("music")).toBe("roles.musicTeacher");
    expect(teacherRoleKey("tutoring")).toBe("roles.teacher");
    expect(teacherRoleKey("babysitting")).toBeNull();
    expect(teacherRoleKey(null)).toBeNull();
  });

  it("joins a babysitter who also teaches Quran without duplicates", () => {
    const t = (key: string) => key;
    expect(customerRoleLabel(["babysitting", "quran", "quran"], t)).toBe(
      "roles.babysitter · roles.quranTeacher",
    );
  });
});
