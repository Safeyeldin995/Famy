import { describe, expect, it } from "vitest";
import i18next from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { providerPriceLabel, toUIProvider } from "@/lib/db/adapters";
import { arabicMinutesLabel } from "@/lib/auth/waitDuration";
import { babysittingSpecialNeedsLabelKey } from "@/lib/booking/babysittingDetails";
import { isBabysittingCategorySlug } from "@/lib/booking/babysittingRecipient";

async function arT() {
  const i = i18next.createInstance();
  await i.init({
    lng: "ar",
    resources: { ar: { translation: ar as never }, en: { translation: en as never } },
  });
  return i.t.bind(i);
}

describe("issue #1108 — provider count on category", () => {
  it("uses real Arabic plurals for «متاح … مقدم خدمة»", async () => {
    const t = await arT();
    const line = (n: number) => t("customerRound2.results", { count: n });
    expect(line(1)).toBe("متاح مقدم خدمة واحد");
    expect(line(2)).toBe("متاح مقدما خدمة");
    expect(line(4)).toBe("متاح 4 مقدمي خدمة");
    expect(line(11)).toBe("متاح 11 مقدم خدمة");
  });
});

describe("issue #1108 — lesson countdown minutes", () => {
  it("uses «دقيقة واحدة» instead of «1 دقيقة» in Arabic hub countdown parts", async () => {
    const t = await arT();
    expect(t("onlineWeb.hub.cdMinutes", { count: 1 })).toBe("دقيقة واحدة");
    expect(t("onlineWeb.hub.cdMinutes", { count: 2 })).toBe("دقيقتين");
    expect(t("onlineWeb.hub.cdMinutes", { count: 5 })).toBe("5 دقائق");
    expect(t("onlineWeb.hub.cdMinutes", { count: 11 })).toBe("11 دقيقة");
    expect(t("onlineWeb.hub.startsIn", { value: t("onlineWeb.hub.cdMinutes", { count: 1 }) })).toBe(
      "تبدأ بعد دقيقة واحدة",
    );
    expect(t("onlineWeb.hub.startsIn", { value: t("onlineWeb.hub.cdMinutes", { count: 2 }) })).toBe(
      "تبدأ بعد دقيقتين",
    );
    const joinParts = (days: number, hours: number, minutes: number) => {
      const parts: string[] = [];
      if (days > 0) parts.push(t("onlineWeb.hub.cdDays", { count: days }));
      if (hours > 0) parts.push(t("onlineWeb.hub.cdHours", { count: hours }));
      if (days === 0 && minutes > 0) parts.push(t("onlineWeb.hub.cdMinutes", { count: minutes }));
      return parts.join(" و ");
    };
    expect(joinParts(1, 2, 0)).toBe("يوم واحد و ساعتين");
    expect(t("onlineWeb.hub.startsIn", { value: joinParts(1, 2, 0) })).toBe(
      "تبدأ بعد يوم واحد و ساعتين",
    );
    expect(joinParts(0, 2, 2)).toBe("ساعتين و دقيقتين");
    expect(t("onlineWeb.hub.startsIn", { value: joinParts(0, 2, 2) })).toBe(
      "تبدأ بعد ساعتين و دقيقتين",
    );
  });

  it("matches OTP wait minute wording", () => {
    expect(arabicMinutesLabel(1)).toBe("دقيقة واحدة");
    expect(arabicMinutesLabel(2)).toBe("دقيقتين");
  });
});

describe("issue #1108 — tutor category card price unit", () => {
  it("shows «/ الحصة» on category cards for tutoring services", async () => {
    const t = await arT();
    const ui = toUIProvider({
      id: "p1",
      hourly_rate: 250,
      profile: { full_name: "Tutor" },
      services: [
        {
          status: "approved",
          service: {
            slug: "quran-lessons",
            pricing_model: "hourly",
            category: { slug: "quran" },
          },
        },
      ],
    });
    const lesson = { slug: "quran-lessons", pricing_model: "hourly", category: { slug: "quran" } };
    expect(providerPriceLabel(ui, t, lesson)).toContain("/ الحصة");
    expect(providerPriceLabel(ui, t, lesson)).not.toContain("/ الساعة");
  });
});

describe("issue #1108 — babysitting special-needs gender", () => {
  it("picks the child's gender form or neutral copy", () => {
    expect(babysittingSpecialNeedsLabelKey("female")).toBe("babysittingBooking.specialYesFemale");
    expect(babysittingSpecialNeedsLabelKey("male")).toBe("babysittingBooking.specialYesMale");
    expect(babysittingSpecialNeedsLabelKey(null)).toBe("babysittingBooking.specialYes");
  });
});

describe("issue #1108 — babysitting for-whom row", () => {
  it("does not show the legacy party first name for babysitting bookings", () => {
    expect(isBabysittingCategorySlug("babysitting")).toBe(true);
    const showPartyChildLine = (
      categorySlug: string | null | undefined,
      memberFirstName: string | null,
    ) => !!memberFirstName && !isBabysittingCategorySlug(categorySlug);
    expect(showPartyChildLine("babysitting", "Sara")).toBe(false);
    expect(showPartyChildLine("tutoring-math", "Sara")).toBe(true);
  });
});
