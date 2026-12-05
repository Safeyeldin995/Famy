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
});
