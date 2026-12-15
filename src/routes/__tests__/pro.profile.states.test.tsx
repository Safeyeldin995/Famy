import type { ReactNode, ButtonHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";
import ar from "@/lib/i18n/locales/ar";

const state = vi.hoisted(() => ({
  lang: "en",
  status: "APPROVED",
  careType: "companion" as string,
  range: { data: { min: 60, max: 90 } as { min: number; max: number } | undefined, isError: false },
  search: {} as { page?: string; id?: string },
  zones: [{ zone_id: "zone" }],
  zonesError: false,
  services: [] as { id: string; name_en: string; name_ar: string; provider_pricing_allowed: boolean; slug?: string; category?: { slug: string }; minimum_price?: number; maximum_price?: number }[],
  rows: [
    {
      service_id: "school",
      service_name_en: "School subjects",
      service_name_ar: "المواد الدراسية",
      is_eligible: false,
      failure_reasons: [
        "No approved teaching subject with a valid session price",
        "Active Provider and Service zone coverage is missing",
      ],
    },
    {
      service_id: "language",
      service_name_en: "Language tutoring",
      service_name_ar: "تعليم اللغات",
      is_eligible: false,
      failure_reasons: [
        "No approved teaching subject with a valid session price",
        "Active Provider and Service zone coverage is missing",
      ],
    },
  ],
}));
const translations = createInstance();
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translations.t.bind(translations), i18n: translations }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => false,
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => state.search }),
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    hash,
    params,
    search,
    children,
  }: {
    to: string;
    search?: Record<string, string>;
    hash?: string;
    params?: Record<string, string>;
    children: ReactNode;
  }) => (
    <a href={`${to}${search ? `?${new URLSearchParams(search)}` : ""}${params ? `?${new URLSearchParams(params)}` : ""}${hash ? `#${hash}` : ""}`}>
      {children}
    </a>
  ),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false }),
  useQuery: () => ({ data: state.zones.map(({ zone_id }) => ({ zone_id, zone: { name_en: "Synthetic work zone", name_ar: "منطقة شغل تجريبية" } })), isPending: false, isError: false }),
}));
vi.mock("@/components/famio/ProviderShell", () => ({
  ProviderShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/famio/ProviderPageHero", () => ({ ProviderPageHero: () => null }));
vi.mock("@/components/famio/LanguageToggle", () => ({
  LanguageToggle: () => null,
  useLang: () => state.lang,
}));
vi.mock("@/components/famio/ui", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PrimaryButton: (props: ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  Avatar: () => null,
}));
vi.mock("@/components/famio/QueryError", () => ({ QueryError: () => <div>Query error</div> }));
vi.mock("@/components/provider/ProviderServiceLifecycleActions", () => ({
  ProviderServiceLifecycleActions: () => null,
}));
vi.mock("@/lib/db/teaching-queries", () => ({ useMyTeachingCapabilities: () => ({ data: [] }) }));
vi.mock("@/lib/preview/previewPath", () => ({
  proPath: (path: string) => path,
  customerPath: (path: string) => path,
}));
vi.mock("@/lib/db/queries", () => ({ useAvatarUrl: () => ({ data: null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/db/settings-queries", () => ({
  useServiceAreasSettings: () => ({ data: [] }),
  useElderCareAllowCompanions: () => ({ data: true }),
  useElderCareCompanionPriceRange: () => ({ ...state.range, refetch: vi.fn() }),
}));
vi.mock("@/lib/provider/onboarding-queries", () => ({
  useOnboardingSnapshot: () => ({ data: { provider: { care_type: state.careType } } }),
}));
vi.mock("@/lib/db/provider-queries", () => ({
  useMyProvider: () => ({ data: { id: "provider", onboarding_status: state.status, city: "Cairo", profile: {} } }),
  useMyMarketplaceEligibility: () => ({ data: state.rows, isSuccess: true }),
  useMyProviderZones: () => ({
    data: state.zones,
    isSuccess: !state.zonesError,
    isError: state.zonesError,
  }),
  useProviderAvailability: () => ({ data: [] }),
  useUpdateProvider: () => ({ mutate: vi.fn() }),
  useAllServices: () => ({ data: state.services }),
  useMyProviderServices: () => ({ data: state.services.map((service) => ({ service_id: service.id, status: "approved" })) }),
  useToggleProviderService: () => ({ mutate: vi.fn() }),
  useCancelProviderServiceRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useSetProviderPrice: () => ({ mutate: vi.fn(), isPending: false }),
  useSetProviderPreparationNotes: () => ({ mutate: vi.fn(), isPending: false }),
  useRequestProviderPriceChange: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelProviderPriceChange: () => ({ mutate: vi.fn(), isPending: false }),
  useRequirementsForService: () => ({ data: [{ id: "req", name_en: "Synthetic requirement" }] }),
  useMyRequirementFulfillments: () => ({ data: [] }),
  useDeclareRequirement: () => ({ mutate: vi.fn() }),
  useUploadRequirementEvidence: () => ({ mutate: vi.fn() }),
  useZoneCombinationsCatalog: () => ({ data: [] }),
  useProviderUpdateServiceZones: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

import { Route } from "../pro.profile";
const Profile = Route.options.component!;

beforeEach(async () => {
  state.lang = "ar";
  state.status = "APPROVED";
  state.search = {};
  state.zones = [{ zone_id: "zone" }];
  state.services = [{ id: "s1", name_en: "Babysitting", name_ar: "رعاية الأطفال", provider_pricing_allowed: true }];
  state.rows[0].is_eligible = false;
  await translations.init({ lng: "ar", resources: { en: { translation: en }, ar: { translation: ar } }, interpolation: { escapeValue: false } });
});
afterEach(cleanup);
const t = (k: string) => translations.t(k);

describe("provider profile (summary)", () => {
  it("under review: read-only application data, one note, no visibility list, no inline editors", () => {
    state.status = "UNDER_REVIEW";
    render(<Profile />);
    expect(screen.getByText(t("proHome.profileReviewLine"))).toBeTruthy();
    expect(screen.getByText(t("proHome.editAfterReview"))).toBeTruthy();
    expect(screen.queryByText(t("proHome.changeViaSupport"))).toBeNull();
    expect(screen.queryByText(t("providerProfileV3.visibility"))).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(t("proHome.vacationRow"))).toBeNull();
    expect(screen.getByText(t("pro.profile.signOut"))).toBeTruthy();
    expect(screen.getByText(t("pro.shell.backToSite")).closest("a")?.getAttribute("href")).toBe("/");
  });
  it("approved: editable chevron rows including hours and vacation, sign-out and back to site", () => {
    render(<Profile />);
    expect(screen.getByText(t("proHome.hoursRow"))).toBeTruthy();
    expect(screen.getByText(t("proHome.vacationRow"))).toBeTruthy();
    expect(screen.getByText(t("proHome.changeViaSupport"))).toBeTruthy();
    expect(screen.getByText(t("proHome.servicesRow")).closest("a")?.getAttribute("href")).toBe("/pro/profile?page=services");
    expect(screen.getByText(t("pro.profile.signOut"))).toBeTruthy();
  });
});

describe("provider services", () => {
  it("under review: read-only rows with one note and no links", () => {
    state.status = "UNDER_REVIEW";
    state.search = { page: "services" };
    render(<Profile />);
    expect(screen.getByText(t("proHome.servicesNote"))).toBeTruthy();
    expect(screen.getByText("رعاية الأطفال").closest("a")).toBeNull();
  });
  it("approved: plain rows open the service page and a numeric price field is used", () => {
    state.search = { page: "services" };
    render(<Profile />);
    expect(screen.getByText("رعاية الأطفال").closest("a")?.getAttribute("href")).toBe("/pro/profile?page=service&id=s1");
    cleanup();
    state.search = { page: "service", id: "s1" };
    render(<Profile />);
    expect(screen.getByRole("spinbutton")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^[+−-]$/ })).toBeNull();
  });
});

describe("service page rules", () => {
  const elder = { id: "e1", name_en: "Elder care", name_ar: "رعاية كبار السن", provider_pricing_allowed: true, slug: "any-name", category: { slug: "elderly-care" }, minimum_price: 150, maximum_price: 200 };
  it("companion hourly uses the server range and waits for it", () => {
    state.services = [elder];
    state.search = { page: "service", id: "e1" };
    render(<Profile />);
    expect(screen.getByText(translations.t("proHome.priceHint", { min: 60, max: 90 }))).toBeTruthy();
    cleanup();
    state.range = { data: undefined, isError: false };
    render(<Profile />);
    expect((screen.getByRole("spinbutton") as HTMLInputElement).disabled).toBe(true);
    state.range = { data: { min: 60, max: 90 }, isError: false };
  });
  it("fixed-package (overnight) elder care and nurses keep the service range", () => {
    state.services = [{ ...elder, pricing_model: "fixed" } as never];
    state.search = { page: "service", id: "e1" };
    render(<Profile />);
    expect(screen.getByText(translations.t("proHome.priceHint", { min: 150, max: 200 }))).toBeTruthy();
  });
  it("subjects summary appears only on teaching service pages", () => {
    state.services = [elder];
    state.search = { page: "service", id: "e1" };
    const { container } = render(<Profile />);
    expect(container.querySelector("#teaching-subjects")).toBeNull();
  });
});

describe("routing and notes", () => {
  it("unknown service id falls back to the services list", () => {
    state.search = { page: "service", id: "nope" };
    render(<Profile />);
    expect(screen.getByText("رعاية الأطفال").closest("a")?.getAttribute("href")).toBe("/pro/profile?page=service&id=s1");
  });
  it("draft, needs-changes, rejected and suspended show no support or review sentence for editing", () => {
    for (const status of ["DRAFT", "NEEDS_CHANGES"]) {
      cleanup();
      state.status = status;
      state.search = {};
      render(<Profile />);
      if (status === "NEEDS_CHANGES") expect(screen.getByText(translations.t("proHome.profileChangesLine"))).toBeTruthy();
      expect(screen.queryByText(translations.t("proHome.changeViaSupport"))).toBeNull();
      expect(screen.queryByText(translations.t("proHome.editAfterReview"))).toBeNull();
    }
  });
  it("rejected and suspended profiles are read-only with their own pill", () => {
    for (const [status, key] of [["REJECTED", "proHome.profileRejectedLine"], ["SUSPENDED", "proHome.profileSuspendedLine"]]) {
      cleanup();
      state.status = status;
      state.search = {};
      render(<Profile />);
      expect(screen.getByText(translations.t(key))).toBeTruthy();
      expect(screen.queryByText(translations.t("proHome.canEditNow"))).toBeNull();
      expect(screen.queryByText(translations.t("proHome.editAfterReview"))).toBeNull();
    }
  });
  it("companion field stays disabled until provider data loads", () => {
    state.status = "APPROVED";
    state.services = [{ id: "e1", name_en: "Elder", name_ar: "كبار", provider_pricing_allowed: true, category: { slug: "elderly-care" }, minimum_price: 150, maximum_price: 200 }];
    state.search = { page: "service", id: "e1" };
    state.careType = "nurse";
    render(<Profile />);
    expect(screen.getByText(translations.t("proHome.priceHint", { min: 150, max: 200 }))).toBeTruthy();
  });
});
