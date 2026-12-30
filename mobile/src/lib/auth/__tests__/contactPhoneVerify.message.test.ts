import { describe, expect, it } from "vitest";
import { createInstance } from "i18next";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";
import { contactPhoneErrorMessage } from "@/lib/auth/contactPhoneVerify";

const i18n = createInstance();
await i18n.init({
  lng: "en",
  resources: { en: { translation: en }, ar: { translation: ar } },
});

describe("contactPhoneErrorMessage", () => {
  it("maps Firebase -39 to the shared number-refused copy", async () => {
    await i18n.changeLanguage("en");
    const msg = contactPhoneErrorMessage(
      i18n.t.bind(i18n),
      "send_failed",
      undefined,
      "auth/error-code:-39",
    );
    expect(msg).toContain("We can't send a code to this number right now");
  });

  it("keeps the generic send_failed message without a Firebase code", async () => {
    await i18n.changeLanguage("ar");
    const msg = contactPhoneErrorMessage(i18n.t.bind(i18n), "send_failed");
    expect(msg).toBe(i18n.t("auth.sendFailed"));
  });
});
