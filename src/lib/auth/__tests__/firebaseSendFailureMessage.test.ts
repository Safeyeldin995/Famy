import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import { firebaseSendFailureMessage } from "@/lib/auth/firebaseSendFailureMessage";

describe("firebaseSendFailureMessage", () => {
  it.each([
    ["auth/too-many-requests", "en", "Too many attempts from this device"],
    ["auth/quota-exceeded", "en", "SMS service is busy"],
    ["auth/app-not-authorized", "en", "Could not verify this device"],
    ["auth/missing-client-identifier", "ar", "تعذر التحقق من الجهاز"],
  ] as const)("maps %s (%s)", async (code, lang, fragment) => {
    await i18n.changeLanguage(lang);
    const msg = firebaseSendFailureMessage(i18n.t.bind(i18n), code);
    expect(msg).toContain(fragment);
  });

  it.each([
    ["auth/error-code:-39", "en", "We can't send a code to this number right now"],
    ["auth/error-code:39", "en", "Try again later or use another number"],
    ["auth/error-code:-39", "ar", "تعذر إرسال الرمز إلى هذا الرقم الآن"],
    ["auth/error-code:39", "ar", "حاول لاحقا أو استخدم رقما آخر"],
  ] as const)("maps Firebase number-refused code %s (%s)", async (code, lang, fragment) => {
    await i18n.changeLanguage(lang);
    const msg = firebaseSendFailureMessage(i18n.t.bind(i18n), code);
    expect(msg).toContain(fragment);
  });

  it("keeps the generic message for other Firebase auth codes", async () => {
    await i18n.changeLanguage("en");
    const msg = firebaseSendFailureMessage(i18n.t.bind(i18n), "auth/internal-error");
    expect(msg).toBe(i18n.t("auth.firebaseSendFailed"));
  });
});
