import { describe, expect, it } from "vitest";
import { memberAgeToDate, memberToday } from "@/lib/familyMemberAge";
import {
  ONLINE_PARENT_SUPERVISION_MODE,
  onlineBookingLearnerAgeIssue,
  onlineBookingSupervisionMode,
  onlineLearnerReady,
} from "@/lib/online/onlineBookingLearnerAge";

const bornYearsAgo = (years: number) => memberAgeToDate({ years, months: 0 });

describe("the account holder booking an online lesson for themselves", () => {
  it("needs their date of birth", () => {
    expect(onlineBookingLearnerAgeIssue("myself", null, [])).toBe("birth_date_required");
  });

  it("is refused under 18, whatever is confirmed", () => {
    for (const years of [2, 11, 12, 15, 17]) {
      const issue = onlineBookingLearnerAgeIssue("myself", bornYearsAgo(years), []);
      expect(issue, `${years}`).toBe("age_minimum");
      expect(onlineLearnerReady(issue, true)).toBe(false);
      expect(onlineBookingSupervisionMode(issue, true)).toBeNull();
    }
  });

  it("is allowed from the 18th birthday", () => {
    const [year, month, day] = memberToday().split("-");
    // 1 March stands in for a 29 February birthday in a year without one.
    const birthday = month === "02" && day === "29" ? "03-01" : `${month}-${day}`;
    expect(
      onlineBookingLearnerAgeIssue("myself", `${Number(year) - 18}-${birthday}`, []),
    ).toBeNull();
    expect(onlineBookingLearnerAgeIssue("myself", bornYearsAgo(40), [])).toBeNull();
  });
});

describe("a child booked by the account holder", () => {
  it("keeps the same rule at every age, whoever the account holder is", () => {
    for (const holder of [null, bornYearsAgo(40), bornYearsAgo(15)]) {
      for (let years = 0; years <= 18; years += 1) {
        const child = { id: "child", date_of_birth: bornYearsAgo(years) };
        const issue = onlineBookingLearnerAgeIssue("child", holder, [child]);
        expect(issue, `${years}`).toBe(years < 12 ? "parent_supervision_required" : null);
        expect(onlineLearnerReady(issue, true)).toBe(true);
        expect(onlineBookingSupervisionMode(issue, true)).toBe(
          years < 12 ? ONLINE_PARENT_SUPERVISION_MODE : null,
        );
      }
    }
  });

  it("is ready only after the parent confirms", () => {
    expect(onlineLearnerReady("parent_supervision_required", false)).toBe(false);
    expect(onlineBookingSupervisionMode("parent_supervision_required", false)).toBeNull();
    expect(onlineLearnerReady(null, false)).toBe(true);
    expect(onlineBookingSupervisionMode(null, true)).toBeNull();
  });
});
