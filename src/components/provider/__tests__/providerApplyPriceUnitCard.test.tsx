import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import i18n from "@/lib/i18n";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { ProviderApplyFlow } from "../ProviderApplyFlow";
import type { ApplyDraft } from "@/lib/provider/applyDraft";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => <a href="/">{children as never}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock("@/lib/provider/useProviderSignOut", () => ({ useProviderSignOut: () => vi.fn() }));
vi.mock("@/components/famio/LanguageToggle", () => ({ LanguageToggle: () => null }));
vi.mock("../ApplyTeachingSetup", () => ({
  ApplyTeachingSetup: () => null,
  applyTeachingServiceRows: () => [],
}));

const empty: ApplyDraft = {
  name: "Test",
  mode: "in_person",
  governorate: "cairo",
  zones: ["z"],
  services: [],
  prices: {},
  front: true,
  back: true,
  agreed: true,
  nursingSyndicate: false,
  nursingQualification: false,
  careType: null,
  birthDate: "1990-01-01",
  hasPhoto: true,
  maxChildren: null,
  ageGroups: [],
  gender: "",
};

const hourlyBabysitting = {
  id: "baby-hour",
  slug: "hourly-babysitting",
  name_en: "Hourly babysitting",
  name_ar: "جليسة أطفال بالساعة",
  pricing_model: "hourly",
  duration_min: 60,
  fixed_start_time: null,
  category: { slug: "babysitting" },
  provider_pricing_allowed: true,
  minimum_price: 100,
  maximum_price: 500,
};

const elderOvernight = {
  id: "elder-night",
  slug: "elderly-overnight-assistance",
  name_en: "Overnight elder assistance",
  name_ar: "رعاية ليلية لكبار السن",
  pricing_model: "fixed",
  duration_min: 720,
  fixed_start_time: "18:00:00",
  category: { slug: "elderly-care" },
  provider_pricing_allowed: true,
  minimum_price: 900,
  maximum_price: 3500,
};

const baseProps = {
  zones: [{ id: "z", name_en: "Zayed", name_ar: "زايد" }],
  providerId: "provider-test",
  onCapture: vi.fn(),
  onPhoto: vi.fn(),
  loadMissing: vi.fn().mockResolvedValue([]),
  onSave: vi.fn().mockResolvedValue(undefined),
};

function stepperUnit() {
  return document.querySelector(".apply-service-card.on .apply-stepper span")?.textContent ?? "";
}

beforeAll(async () => {
  await i18n.init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
});
afterEach(cleanup);

describe("provider apply service card price units", () => {
  it.each([
    ["ar", hourlyBabysitting, "ساعة", "الحصة"],
    ["en", hourlyBabysitting, "hour", "session"],
    ["ar", elderOvernight, "ليلة", "الحصة"],
    ["en", elderOvernight, "night", "session"],
  ] as const)("renders %s unit on the real apply card", async (language, service, needle, avoid) => {
    await i18n.changeLanguage(language);
    const draft = {
      ...empty,
      services: [service.id],
      prices: { [service.id]: service.minimum_price ?? 100 },
      careType: service.category.slug === "elderly-care" ? ("nurse" as const) : null,
    };
    render(
      <ProviderApplyFlow
        {...baseProps}
        services={[service]}
        initial={draft}
        initialStep={2}
      />,
    );
    expect(document.querySelector(".apply-service-card.on")).toBeTruthy();
    const unit = stepperUnit();
    expect(unit.toLowerCase()).toContain(needle);
    expect(unit).not.toContain(avoid);
  });

});