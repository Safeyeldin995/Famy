import i18next from "i18next";
import { describe, expect, it } from "vitest";
import ar from "../locales/ar";
import en from "../locales/en";

const KEY = "providerApply.wizard.missingCount";

async function instanceFor(lng: "ar" | "en") {
  const instance = i18next.createInstance();
  await instance.init({
    lng,
    fallbackLng: "en",
    resources: { ar: { translation: ar }, en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return instance;
}

describe("provider application missing-items copy", () => {
  it.each([
    [1, "ينقص طلبك شيء واحد"],
    [2, "ينقص طلبك شيئان"],
    [3, "ينقص طلبك 3 عناصر"],
    [10, "ينقص طلبك 10 عناصر"],
    [11, "ينقص طلبك 11 عنصرا"],
  ])("uses the correct Arabic plural form for count %i", async (count, expected) => {
    const i18n = await instanceFor("ar");
    expect(i18n.t(KEY, { count })).toBe(expected);
  });

  it("keeps English singular and plural forms", async () => {
    const i18n = await instanceFor("en");
    expect(i18n.t(KEY, { count: 1 })).toBe("One thing is missing from your application");
    expect(i18n.t(KEY, { count: 3 })).toBe("3 things are missing from your application");
  });
});
