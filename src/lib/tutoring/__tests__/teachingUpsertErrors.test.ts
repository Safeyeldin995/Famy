import { describe, expect, it } from "vitest";
import {
  teachingGroupSaveErrorKey,
  teachingUpsertErrorKey,
} from "@/lib/tutoring/teachingUpsertErrors";

describe("teachingUpsertErrorKey", () => {
  it("maps known TEACHING_* prefixes to i18n keys", () => {
    expect(teachingUpsertErrorKey("TEACHING_INVALID_PRICE: Session price must be whole EGP")).toBe(
      "teaching.errors.invalidPrice",
    );
    expect(teachingUpsertErrorKey("TEACHING_SUBJECT_NOT_LINKED: Level is not active.")).toBe(
      "teaching.errors.subjectNotLinked",
    );
  });

  it("falls back to generic for unknown TEACHING codes and non-teaching text", () => {
    expect(teachingUpsertErrorKey("TEACHING_FUTURE_CODE: secret sql detail")).toBe(
      "teaching.errors.generic",
    );
    expect(teachingUpsertErrorKey("duplicate key value violates unique constraint")).toBe(
      "teaching.errors.generic",
    );
  });
});

describe("teachingGroupSaveErrorKey (#652)", () => {
  it("names the audience and switched-off section reasons", () => {
    expect(teachingGroupSaveErrorKey({ message: "TEACHING_AUDIENCE_REQUIRED" }, "fallback")).toBe(
      "teaching.errors.audienceRequired",
    );
    expect(
      teachingGroupSaveErrorKey(
        { message: "TEACHING_SERVICE_INACTIVE: This section is not available right now." },
        "fallback",
      ),
    ).toBe("teaching.errors.serviceInactive");
    expect(teachingUpsertErrorKey("TEACHING_SERVICE_INACTIVE: off")).toBe(
      "teaching.errors.serviceInactive",
    );
  });

  it("keeps the screen's own message for anything else", () => {
    expect(teachingGroupSaveErrorKey({ message: "TEACHING_INVALID_PRICE: x" }, "fallback")).toBe(
      "fallback",
    );
    expect(teachingGroupSaveErrorKey(new Error("network"), "fallback")).toBe("fallback");
    expect(teachingGroupSaveErrorKey(null, "fallback")).toBe("fallback");
  });
});
