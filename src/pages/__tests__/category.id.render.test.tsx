import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { consumeNeedsNursing, writeNeedsNursing } from "@/lib/booking/elderCareDetails";

const calls = vi.hoisted(() => ({
  providers: [] as Record<string, unknown>[],
  categoryId: "quran",
  services: [{ id: "svc-quran", slug: "quran-lessons", name_en: "Quran", name_ar: "قرآن" }] as {
    id: string;
    slug: string;
    name_en: string;
    name_ar: string;
    pricing_model?: string;
    duration_min?: number;
  }[],
  isGuest: true,
  guestZoneId: "z1" as string | null,
  addresses: [] as { id: string; area: string; lat: number; lng: number; is_default?: boolean }[],
  defaultAddress: null as { area: string; lat?: number; lng?: number } | null,
  providerError: null as Error | null,
  onlineSessions: false,
  pinMismatch: false,
}));

const query = <T,>(data: T) => ({
  data,
  isLoading: false,
  isSuccess: true,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
});

vi.mock("@/lib/auth/useAuth", () => ({
  useAuth: () => ({
    loading: false,
    isAuthenticated: !calls.isGuest,
    user: calls.isGuest ? null : { id: "u1" },
  }),
}));
vi.mock("@/lib/catalog/guestZone", () => ({
  useGuestZoneId: () =>
    [
      calls.guestZoneId,
      (id: string | null) => {
        calls.guestZoneId = id;
      },
    ] as const,
}));
vi.mock("@/lib/db/queries", () => ({
  useCategories: () =>
    query([
      {
        slug: calls.categoryId,
        name_en: "Category",
        name_ar: "فئة",
        description_en: "",
        description_ar: "",
        online_allowed: true,
      },
    ]),
  useMarketplaceServices: () => query(calls.services),
  useProviders: (opts: Record<string, unknown>) => {
    calls.providers.push(opts);
    if (calls.providerError) {
      return {
        data: undefined,
        isLoading: false,
        isSuccess: false,
        isFetching: false,
        isError: true,
        error: calls.providerError,
        refetch: vi.fn(),
      };
    }
    return query([]);
  },
  useMyProfile: () => query({ full_name: "Guest" }),
  useAddresses: () => query(calls.addresses),
  useDefaultAddress: () => query(calls.defaultAddress ?? { area: "زايد" }),
}));
vi.mock("@/lib/geo/activeServiceZones", () => ({
  useActiveServiceZones: () =>
    query([{ id: "zone-a", name_en: "Sheikh Zayed", name_ar: "الشيخ زايد", polygon: [] }]),
}));
vi.mock("@/lib/online/useOnlineSessionsAvailable", () => ({
  useOnlineSessionsAvailable: () => query({ onlineSessions: calls.onlineSessions }),
}));
vi.mock("@/lib/db/family-members-queries", () => ({ useActiveFamilyMembers: () => query([]) }));
vi.mock("@/lib/db/student-education-queries", () => ({
  useCustomerEducationProfile: () => query(null),
}));
vi.mock("@/lib/db/teaching-queries", () => ({
  useApprovedTeachingCapabilitiesForProviders: () => query([]),
}));
vi.mock("@/lib/db/elder-care-queries", () => ({ useElderCareProviderTypes: () => query({}) }));
vi.mock("@/lib/geo/addressPinArea", () => ({
  addressHasPinAreaMismatch: () => calls.pinMismatch,
}));
vi.mock("@/components/famio/LanguageToggle", () => ({ useLang: () => "ar" }));
vi.mock("react-i18next", () => {
  const i18n = createInstance();
  void i18n.init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
  return { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
  getRouteApi: () => ({
    useParams: () => ({ id: calls.categoryId }),
    useSearch: () => ({}),
  }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/home/GuestZonePicker", () => ({ GuestZonePicker: () => null }));

import { CategoryPageContent } from "../category.id";

describe("category page browsing", () => {
  beforeEach(() => {
    sessionStorage.clear();
    calls.providers = [];
    calls.categoryId = "quran";
    calls.services = [
      { id: "svc-quran", slug: "quran-lessons", name_en: "Quran", name_ar: "قرآن" },
    ];
    calls.isGuest = true;
    calls.guestZoneId = "z1";
    calls.addresses = [];
    calls.defaultAddress = { area: "زايد" };
    calls.providerError = null;
    calls.onlineSessions = false;
    calls.pinMismatch = false;
  });
  afterEach(() => cleanup());

  it("auto-picks the only service and hides an empty summary card", async () => {
    render(<CategoryPageContent categoryId="quran" />);
    expect(screen.queryByTestId("category-service-summary-card")).toBeNull();
    await vi.waitFor(() =>
      expect(calls.providers.some((c) => c.serviceId === "svc-quran")).toBe(true),
    );
  });

  it("re-runs default service pick when the guest area changes", async () => {
    const { rerender } = render(<CategoryPageContent categoryId="quran" />);
    await vi.waitFor(() =>
      expect(
        calls.providers.some((c) => c.guestZoneId === "z1" && c.serviceId === "svc-quran"),
      ).toBe(true),
    );
    const before = calls.providers.length;
    calls.guestZoneId = "z2";
    rerender(<CategoryPageContent categoryId="quran" />);
    await vi.waitFor(() =>
      expect(
        calls.providers.some(
          (c, i) =>
            i >= before &&
            c.guestZoneId === "z2" &&
            c.categorySlug === "quran" &&
            c.serviceId === "svc-quran",
        ),
      ).toBe(true),
    );
  });

  it("shows one service list when several services exist", () => {
    calls.services = [
      {
        id: "s1",
        slug: "hourly-babysitting",
        name_en: "Hourly",
        name_ar: "بالساعة",
        pricing_model: "hourly",
      },
      {
        id: "s2",
        slug: "full-day",
        name_en: "Day",
        name_ar: "يوم",
        pricing_model: "fixed",
        duration_min: 600,
      },
    ];
    calls.categoryId = "babysitting";
    render(<CategoryPageContent categoryId="babysitting" />);
    expect(document.querySelectorAll(".customer-filter-picker").length).toBe(1);
  });

  it("records nursing answers for booking and orders nursing before sort chips", () => {
    writeNeedsNursing(true, Date.now() - 1000);
    calls.categoryId = "elderly-care";
    calls.services = [
      {
        id: "s-elder",
        slug: "elderly-companionship",
        name_en: "Visit",
        name_ar: "زيارة",
        pricing_model: "hourly",
      },
    ];
    calls.isGuest = false;
    render(<CategoryPageContent categoryId="elderly-care" />);
    expect(consumeNeedsNursing()).toBeNull();
    const nursing = screen.getByTestId("elder-needs-nursing");
    const sort = screen.getByText(ar.category.sortTop);
    expect(nursing.compareDocumentPosition(sort) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByText(ar.elderCareBooking.needsNursingYes));
    expect(consumeNeedsNursing()).toBe(true);
    expect(consumeNeedsNursing()).toBeNull();
    fireEvent.click(screen.getByText(ar.elderCareBooking.needsNursingNo));
    expect(consumeNeedsNursing()).toBe(false);
  });

  it("sends caregiver gender preference to search for signed-in customers, not guests", async () => {
    calls.categoryId = "elderly-care";
    calls.services = [
      {
        id: "s-elder",
        slug: "elderly-companionship",
        name_en: "Visit",
        name_ar: "زيارة",
        pricing_model: "hourly",
      },
    ];
    calls.isGuest = false;
    render(<CategoryPageContent categoryId="elderly-care" />);
    await vi.waitFor(() => expect(calls.providers.length).toBeGreaterThan(0));
    expect(calls.providers.some((c) => c.caregiverGenderPreference === "any")).toBe(true);
    fireEvent.click(screen.getByText(ar.elderCareBooking.caregiverGender.female));
    await vi.waitFor(() =>
      expect(calls.providers.some((c) => c.caregiverGenderPreference === "female")).toBe(true),
    );
    calls.isGuest = true;
    calls.providers = [];
    cleanup();
    render(<CategoryPageContent categoryId="elderly-care" />);
    expect(screen.queryByTestId("elder-caregiver-gender")).toBeNull();
  });

  it("shows pin mismatch for in-home browse, not for online mode", () => {
    calls.isGuest = false;
    calls.onlineSessions = true;
    calls.pinMismatch = true;
    calls.addresses = [{ id: "a1", area: "Sheikh Zayed", lat: 30, lng: 31, is_default: true }];
    render(<CategoryPageContent categoryId="quran" initialMode="in_person" />);
    expect(screen.getByText(ar.addresses.pinOutsideChosenTitle)).toBeTruthy();
    expect(screen.queryByText(ar.category.tryOnlineTitle)).toBeNull();
    cleanup();
    calls.providers = [];
    render(<CategoryPageContent categoryId="quran" initialMode="online" />);
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
    expect(screen.getByText(ar.category.noOnlineTitle)).toBeTruthy();
  });

  it("asks for a home address before listing in-home providers", () => {
    calls.isGuest = false;
    calls.onlineSessions = false;
    calls.providerError = new Error("A Customer-owned address is required");
    render(<CategoryPageContent categoryId="quran" initialMode="in_person" />);
    expect(screen.getByText(ar.category.addAddressTitle)).toBeTruthy();
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
  });

  it("suggests online lessons when in-home has no tutors but online is available", () => {
    calls.isGuest = false;
    calls.onlineSessions = true;
    calls.defaultAddress = { area: "زايد" };
    render(<CategoryPageContent categoryId="quran" initialMode="in_person" />);
    expect(screen.getByText(ar.category.tryOnlineTitle)).toBeTruthy();
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
    expect(screen.queryByText(ar.category.noOnlineTitle)).toBeNull();
  });

  it("shows the online empty state when browse mode is online and no tutor matches", () => {
    calls.isGuest = false;
    calls.onlineSessions = true;
    render(<CategoryPageContent categoryId="quran" initialMode="online" />);
    expect(screen.getByText(ar.category.noOnlineTitle)).toBeTruthy();
    expect(screen.queryByText(ar.category.tryOnlineTitle)).toBeNull();
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
  });
});
