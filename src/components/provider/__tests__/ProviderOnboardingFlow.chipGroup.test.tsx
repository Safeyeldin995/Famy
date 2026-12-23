import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  empty: [],
  provider: { id: "fixture-provider", onboarding_status: "DRAFT", profile: {} },
  snapshot: { exists: false },
  services: [
    {
      id: "fixture-babysitting",
      name_en: "Babysitting",
      name_ar: "جليسة أطفال",
      category: { slug: "babysitting", name_en: "Babysitting", name_ar: "جليسة أطفال" },
    },
  ],
  savedSelections: {
    isSuccess: true,
    isError: false,
    data: {
      services: [{ service_id: "fixture-babysitting", status: "pending", price_override: null }],
      zones: [],
    },
  },
}));
vi.mock("react-i18next", async () => {
  const { default: en } = await import("@/lib/i18n/locales/en");
  const lookup = (key: string) => {
    const value = key
      .split(".")
      .reduce<unknown>(
        (node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined),
        en,
      );
    return typeof value === "string" ? value : key;
  };
  return { useTranslation: () => ({ t: lookup }) };
});
vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: "/pro" } }),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/components/famio/LanguageToggle", () => ({ useLang: () => "en" }));
vi.mock("@/components/famio/ProviderPageHero", () => ({ ProviderPageHero: () => null }));
vi.mock("@/components/famio/ProviderFloatingPanel", () => ({
  ProviderFloatingPanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/famio/ui", () => ({
  PhoneFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  PrimaryButton: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/db/queries", () => ({ useAvatarUrl: () => ({ data: undefined }) }));
vi.mock("@/lib/db/provider-queries", () => ({
  useMyProvider: () => ({ data: mocks.provider }),
  useProviderDocuments: () => ({ data: mocks.empty }),
  useSetProviderPrice: () => ({}),
  useZoneCombinationsCatalog: () => ({ data: mocks.empty }),
}));
vi.mock("@/lib/provider/onboarding-queries", () => ({
  onboardingEditable: () => true,
  useOnboardingSnapshot: () => ({ data: mocks.snapshot }),
  useSaveOnboardingSection: () => ({ mutateAsync: vi.fn() }),
  useSubmitOnboarding: () => ({}),
  useSecureUploadDocument: () => ({}),
  usePhase1Services: () => ({ data: mocks.services }),
  useActiveZones: () => ({ data: mocks.empty }),
  useMyReferences: () => ({ data: mocks.empty }),
  useMySavedSelections: () => mocks.savedSelections,
}));
vi.mock("@/components/provider/TeachingCapabilitiesEditor", () => ({
  TeachingCapabilitiesEditor: () => null,
}));

import { ProviderOnboardingFlow } from "../ProviderOnboardingFlow";

afterEach(cleanup);

const CHIPS = ["Infants", "Toddlers", "Kids", "Teens"];

it("names each age-group chip by its own text and the group by the field label", () => {
  render(<ProviderOnboardingFlow initialSection="experience" />);

  const group = screen.getByRole("group", { name: "Child age groups accepted" });
  for (const name of CHIPS) {
    expect(within(group).getByRole("button", { name })).toBeTruthy();
  }
  // No chip borrows the field label as part of its accessible name.
  expect(screen.queryByRole("button", { name: /Child age groups accepted/ })).toBeNull();
  // The label text is no longer a <label> wrapping the chips.
  expect(screen.getByText("Child age groups accepted").closest("label")).toBeNull();
});

it("does not toggle the first chip when the label text is clicked", () => {
  render(<ProviderOnboardingFlow initialSection="experience" />);

  const infants = screen.getByText("Infants").closest("button")!;
  expect(infants.className).toContain("border-border");

  fireEvent.click(screen.getByText("Child age groups accepted"));
  expect(infants.className).toContain("border-border");
  expect(infants.className).not.toContain("bg-brand ");

  // The chip itself still toggles, so the assertion above is meaningful.
  fireEvent.click(infants);
  expect(infants.className).toContain("bg-brand text-brand-foreground");
});

it("keeps single inputs labelled by their field label", () => {
  render(<ProviderOnboardingFlow initialSection="experience" />);
  expect(screen.getByRole("spinbutton", { name: "Maximum children per booking" })).toBeTruthy();
});
