import { describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";

vi.mock("@/lib/supabase", () => ({
  appConfig: {
    webOrigin: "https://example.com",
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "test-anon-key",
  },
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));
vi.mock("@/lib/auth/firebasePhone", () => ({}));

const i18n = createInstance();
await i18n.init({
  lng: "en",
  resources: { en: { translation: en }, ar: { translation: ar } },
});

const { contactPhoneErrorMessage } = await import("@/lib/auth/contactPhoneVerify");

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
