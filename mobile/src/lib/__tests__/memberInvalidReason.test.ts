import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));

import { emptyMember, memberInvalidReason } from "../familyForm";

const today = "2026-12-05";

describe("memberInvalidReason", () => {
  it("names the missing age, not a date format", () => {
    const value = { ...emptyMember(), full_name: "Kid", relationship: "son" } as never;
    expect(memberInvalidReason(value, false, today)).toBe("age");
  });
  it("asks for the name first", () => {
    expect(memberInvalidReason({ ...emptyMember(), full_name: " " } as never, false, today)).toBe(
      "name",
    );
  });
  it("is null when the child is complete", () => {
    const value = {
      ...emptyMember(),
      full_name: "Kid",
      relationship: "son",
      date_of_birth: "2021-06-01",
    } as never;
    expect(memberInvalidReason(value, false, today)).toBeNull();
  });
  it("requires consent when medications are filled", () => {
    const value = {
      ...emptyMember(),
      full_name: "Parent",
      relationship: "mother",
      date_of_birth: "1965-06-01",
      medications: "insulin",
    } as never;
    expect(memberInvalidReason(value, false, today)).toBe("consent");
    expect(memberInvalidReason(value, true, today)).toBeNull();
  });
  it("allows editing the name when legacy health data already has consent", () => {
    const value = {
      ...emptyMember(),
      full_name: "New name",
      relationship: "son",
      date_of_birth: "2018-01-01",
      allergies: "nuts",
    } as never;
    expect(memberInvalidReason(value, false, today, "2025-01-01T00:00:00.000Z")).toBeNull();
  });
});
