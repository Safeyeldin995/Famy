import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import { formatOtpExpiryClock, formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";

describe("otpCountdown", () => {
  it("formats resend seconds fully in Arabic", async () => {
    await i18n.changeLanguage("ar");
    const label = formatOtpSecondsDuration(28, i18n.t.bind(i18n));
    expect(label).toContain("ثانية");
    expect(label).not.toContain("s");
    expect(label).toMatch(/28/);
  });

  it("formats resend seconds fully in English", async () => {
    await i18n.changeLanguage("en");
    const label = formatOtpSecondsDuration(28, i18n.t.bind(i18n));
    expect(label).toContain("28 seconds");
  });

  it("switches to minutes and hours for long waits in Arabic", async () => {
    await i18n.changeLanguage("ar");
    const t = i18n.t.bind(i18n);
    expect(formatOtpSecondsDuration(3017, t)).toBe("51 دقيقة");
    expect(formatOtpSecondsDuration(120, t)).toBe("دقيقتين");
    expect(formatOtpSecondsDuration(300, t)).toBe("5 دقايق");
    expect(formatOtpSecondsDuration(3600, t)).toBe("ساعة");
    expect(formatOtpSecondsDuration(7500, t)).toBe("ساعتين و5 دقايق");
    expect(formatOtpSecondsDuration(5, t)).toBe("5 ثواني");
    expect(formatOtpSecondsDuration(1, t)).toBe("ثانية");
  });

  it("switches to minutes and hours for long waits in English", async () => {
    await i18n.changeLanguage("en");
    const t = i18n.t.bind(i18n);
    expect(formatOtpSecondsDuration(3017, t)).toBe("51 minutes");
    expect(formatOtpSecondsDuration(60, t)).toBe("1 minute");
    expect(formatOtpSecondsDuration(3660, t)).toBe("1 hour 1 minute");
    expect(formatOtpSecondsDuration(1, t)).toBe("1 second");
  });

  it("formats expiry clock with locale numerals", async () => {
    await i18n.changeLanguage("ar");
    expect(formatOtpExpiryClock(305)).toMatch(/5:05/);
    await i18n.changeLanguage("en");
    expect(formatOtpExpiryClock(305)).toBe("5:05");
  });
});
