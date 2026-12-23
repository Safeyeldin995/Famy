import { createInstance, type i18n } from "i18next";
import { beforeAll, describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { systemMessageText } from "../systemMessage";

const instance: i18n = createInstance();
beforeAll(async () => {
  await instance.init({
    lng: "ar",
    fallbackLng: "en",
    resources: { ar: { translation: ar }, en: { translation: en } },
  });
});

describe("systemMessageText", () => {
  it("translates every key the database writes, in both languages", () => {
    // The keys inserted by the booking triggers in supabase/migrations.
    const keys = [
      "booking_confirmed",
      "on_the_way",
      "service_started",
      "completion_requested",
      "booking_completed",
      "booking_cancelled",
      "booking_expired",
    ];
    for (const lng of ["ar", "en"] as const) {
      const t = instance.getFixedT(lng);
      const system = (lng === "ar" ? ar : en).bookingChat.system as Record<string, string>;
      for (const key of keys) expect(systemMessageText(t, key)).toBe(system[key]);
    }
  });

  it("shows a neutral line for a key this version does not know, never the key or the raw text", () => {
    expect(systemMessageText(instance.getFixedT("ar"), "brand_new_event")).toBe("تحديث على الحجز");
    expect(systemMessageText(instance.getFixedT("en"), "brand_new_event")).toBe("Booking update");
    expect(systemMessageText(instance.getFixedT("ar"), null)).toBe("تحديث على الحجز");
  });
});
