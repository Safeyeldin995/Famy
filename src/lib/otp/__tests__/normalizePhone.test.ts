import { describe, expect, it } from "vitest";
import {
  egyptMobileE164,
  egyptMobileNationalDigits,
  isValidE164Phone,
  isValidEgyptMobile,
  normalizeDigitsToWestern,
  normalizePhoneE164,
} from "../normalizePhone";
import { normalizePhone } from "../OtpService";

const CANONICAL = "+201221000633";
const LOCAL_WESTERN = "01221000633";

function toArabicIndic(western: string): string {
  return western.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
}

function toPersian(western: string): string {
  return western.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d)));
}

describe("normalizeDigitsToWestern", () => {
  it("maps Arabic-Indic and Persian digits to Western digits", () => {
    expect(normalizeDigitsToWestern(toArabicIndic("0123"))).toBe("0123");
    expect(normalizeDigitsToWestern(toPersian("0123"))).toBe("0123");
  });
});

describe("normalizePhoneE164", () => {
  it("normalizes equivalent Egyptian formats to the same E.164 value", () => {
    expect(normalizePhoneE164("+201221000633")).toBe(CANONICAL);
    expect(normalizePhoneE164("00201221000633")).toBe(CANONICAL);
    expect(normalizePhoneE164("201221000633")).toBe(CANONICAL);
    expect(normalizePhoneE164(LOCAL_WESTERN)).toBe(CANONICAL);
    expect(isValidE164Phone(CANONICAL)).toBe(true);
  });

  it("normalizes Arabic-Indic and Persian local numbers like Western digits", () => {
    expect(normalizePhoneE164(toArabicIndic(LOCAL_WESTERN))).toBe(CANONICAL);
    expect(normalizePhoneE164(toPersian(LOCAL_WESTERN))).toBe(CANONICAL);
    expect(isValidE164Phone(normalizePhoneE164(toArabicIndic(LOCAL_WESTERN)))).toBe(true);
  });

  it("rejects invalid lengths after normalization", () => {
    expect(isValidE164Phone(normalizePhoneE164("123"))).toBe(false);
    expect(isValidE164Phone(normalizePhoneE164(toArabicIndic("123")))).toBe(false);
  });
});

describe("normalizePhone (OtpService re-export)", () => {
  it("preserves Western-digit login behavior", () => {
    expect(normalizePhone("01012345678")).toBe("+201012345678");
  });

  it("normalizes OTP/login input with Arabic-Indic digits", () => {
    expect(normalizePhone(toArabicIndic("01012345678"))).toBe("+201012345678");
    expect(normalizePhone(toPersian("01012345678"))).toBe("+201012345678");
  });
});

describe("egyptMobileE164", () => {
  it("accepts every common way of typing an Egyptian mobile", () => {
    for (const raw of [
      "01005522352",
      "1005522352",
      "+201005522352",
      "00201005522352",
      "201005522352",
      "010 0552 2352",
      "٠١٠٠٥٥٢٢٣٥٢",
    ]) {
      expect(egyptMobileE164(raw)).toBe("+201005522352");
      expect(isValidEgyptMobile(raw)).toBe(true);
    }
    expect(egyptMobileNationalDigits("01005522352")).toBe("1005522352");
  });

  it("rejects numbers that are not Egyptian mobiles", () => {
    for (const raw of [
      "",
      "0100552235",
      "010055223521",
      "01305522352",
      "0225551234",
      "+441005522352",
    ]) {
      expect(egyptMobileE164(raw)).toBeNull();
      expect(isValidEgyptMobile(raw)).toBe(false);
    }
  });
});

describe("+20 phone field (PO: people type a leading 0)", () => {
  const SHAPES = [
    "01012345678",
    "1012345678",
    "+201012345678",
    "+20 01012345678",
    "+2001012345678",
    "00201012345678",
    "002001012345678",
    "201012345678",
    "2001012345678",
    "010-1234-5678",
    "(010) 1234 5678",
    " 010 1234 5678 ",
    "٠١٠١٢٣٤٥٦٧٨",
    "۰۱۰۱۲۳۴۵۶۷۸",
  ];

  it("keeps only the 10 national digits for every typed or pasted shape", async () => {
    const { egyptPhoneInputDigits } = await import("../normalizePhone");
    for (const raw of SHAPES) expect(egyptPhoneInputDigits(raw), raw).toBe("1012345678");
  });

  it("drops a leading 0 typed first and caps at 10 digits", async () => {
    const { egyptPhoneInputDigits } = await import("../normalizePhone");
    expect(egyptPhoneInputDigits("0")).toBe("");
    expect(egyptPhoneInputDigits("01")).toBe("1");
    expect(egyptPhoneInputDigits("2")).toBe("2");
    expect(egyptPhoneInputDigits("10123456789999")).toBe("1012345678");
    expect(egyptPhoneInputDigits("abc")).toBe("");
  });

  it("shows the number as 10 1234 5678", async () => {
    const { formatEgyptPhoneDisplay } = await import("../normalizePhone");
    expect(formatEgyptPhoneDisplay("1012345678")).toBe("10 1234 5678");
    expect(formatEgyptPhoneDisplay("01012345678")).toBe("10 1234 5678");
    expect(formatEgyptPhoneDisplay("101")).toBe("10 1");
    expect(formatEgyptPhoneDisplay("")).toBe("");
    const { formatEgyptPhoneInternationalDisplay } = await import("../normalizePhone");
    expect(formatEgyptPhoneInternationalDisplay("+201012345678")).toBe("+20 10 1234 5678");
    expect(formatEgyptPhoneInternationalDisplay("201000000101")).toBe("+20 10 0000 0101");
  });

  it("sends the same E.164 value for every shape, client and server", () => {
    for (const raw of SHAPES) {
      expect(normalizePhoneE164(raw), raw).toBe("+201012345678");
      expect(egyptMobileE164(raw), raw).toBe("+201012345678");
      expect(isValidEgyptMobile(raw), raw).toBe(true);
    }
  });

  it("keeps non-Egyptian international numbers as they are", () => {
    expect(normalizePhoneE164("+14155550123")).toBe("+14155550123");
    expect(normalizePhoneE164("+44 7700 900123")).toBe("+447700900123");
    expect(isValidEgyptMobile("+441012345678")).toBe(false);
  });
});
