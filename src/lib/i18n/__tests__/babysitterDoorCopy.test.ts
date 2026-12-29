import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const overnightAr = /ليلا|يوم كامل|كامل/;
const overnightEn = /full day|overnight/i;

describe("babysitting door copy (issue 1050)", () => {
  it("does not promise full day or overnight in Arabic", () => {
    expect(ar.home.doors.babysitterBody).not.toMatch(overnightAr);
    expect(ar.home.doors.babysitterShort).not.toMatch(overnightAr);
    expect(ar.home.doors.babysitterBody).toMatch(/بالساعة/);
    expect(ar.home.doors.babysitterShort).toMatch(/بالساعة/);
  });

  it("does not promise full day or overnight in English", () => {
    expect(en.home.doors.babysitterBody).not.toMatch(overnightEn);
    expect(en.home.doors.babysitterShort).not.toMatch(overnightEn);
    expect(en.home.doors.babysitterBody).toMatch(/by the hour/i);
    expect(en.home.doors.babysitterShort).toMatch(/By the hour/i);
  });
});