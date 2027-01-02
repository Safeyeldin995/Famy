import type React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const state = vi.hoisted(() => ({
  authLoading: false,
  isAuthenticated: false,
  blocking: false,
  guestZoneId: null as string | null,
  setGuestZone: vi.fn(),
  address: null as { area: string } | null,
  zones: [{ id: "z1", name_en: "Maadi", name_ar: "المعادي" }],
}));

vi.mock("@/lib/auth/useAuth", () => ({
  useAuth: () => ({
    loading: state.authLoading,
    isAuthenticated: state.isAuthenticated,
    user: state.isAuthenticated ? { id: "u1" } : null,
  }),
}));
vi.mock("@/lib/catalog/guestZone", () => ({
  useGuestZoneId: () => [state.guestZoneId, state.setGuestZone] as const,
}));
vi.mock("@/lib/provider/onboarding-queries", () => ({
  useActiveZones: () => ({
    data: state.zones,
    isLoading: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/auth/providerOnlyCustomerGuard", () => ({
  useProviderOnlyCustomerRedirect: () => ({ blocking: state.blocking }),
}));
vi.mock("@/lib/online/useOnlineSessionsAvailable", () => ({
  useOnlineSessionsAvailable: () => ({
    data: { onlineSessions: false },
    isLoading: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/components/home/GuestZonePicker", () => ({
  GuestZonePicker: () => <div data-testid="guest-zone-picker" />,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: unknown }) => opts,
  useNavigate: () => vi.fn(),
  useRouterState: () => ({}),
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/famio/ui", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/lessons/LessonIllustration", () => ({
  LessonIllustration: () => <div data-testid="lesson-illustration" />,
}));
vi.mock("@/components/home/CategoryIllustration", () => ({
  CategoryIllustration: () => <div data-testid="category-illustration" />,
}));
vi.mock("react-i18next", () => {
  const i18n = createInstance();
  void i18n.init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
  return { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) };
});

const query = <T,>(data: T) => ({
  data,
  isLoading: false,
  isSuccess: true,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
});

vi.mock("@/lib/db/queries", () => ({
  useMyProfile: () => query({ full_name: "سارة" }),
  useDefaultAddress: () => query(state.address),
  useCategories: () => query([{ slug: "babysitting" }, { slug: "quran" }]),
  useUnreadNotificationCount: () => query(0),
  useMyBookings: () => query([]),
}));
vi.mock("@/lib/db/promo-codes-queries", () => ({
  useFeaturedPromoCodes: () => query([]),
}));
vi.mock("@/lib/i18n", () => ({ currentLang: () => "ar" }));
vi.mock("@/components/home/HomePromoStrip", () => ({ HomePromos: () => null }));
vi.mock("@/components/home/HomeActiveBookingCard", () => ({ HomeActiveBookingCard: () => null }));
vi.mock("@/components/home/HomeRebookRow", () => ({ HomeRebookRow: () => null }));
vi.mock("@/components/home/HomeTrustLine", () => ({ HomeTrustLine: () => null }));

import { Route } from "../home";

const Home = (Route as unknown as { component: React.ComponentType }).component;

describe("customer home guest area (issue 1050)", () => {
  afterEach(() => {
    cleanup();
    state.authLoading = false;
    state.isAuthenticated = false;
    state.guestZoneId = null;
    state.address = null;
    state.zones = [{ id: "z1", name_en: "Maadi", name_ar: "المعادي" }];
  });

  it("renders nothing while customer guard blocks, then shows doors", () => {
    state.blocking = true;
    const blocked = render(<Home />);
    expect(blocked.container.firstChild).toBeNull();
    blocked.unmount();
    state.blocking = false;
    render(<Home />);
    expect(screen.getByTestId("guest-zone-picker")).toBeTruthy();
  });

  it("shows the picked guest area in the header and the zone picker card", () => {
    state.guestZoneId = "z1";
    render(<Home />);
    expect(screen.getByRole("button", { name: /المعادي/ })).toBeTruthy();
    expect(screen.getByTestId("guest-zone-picker")).toBeTruthy();
    expect(screen.queryByText("addresses.addAddress")).toBeNull();
  });

  it("asks to choose an area when the guest has none or an inactive zone", () => {
    render(<Home />);
    expect(screen.getAllByText("اختر منطقتك").length).toBeGreaterThan(0);

    state.guestZoneId = "gone";
    cleanup();
    render(<Home />);
    expect(screen.getAllByText("اختر منطقتك").length).toBeGreaterThan(0);
    expect(screen.getByTestId("guest-zone-picker")).toBeTruthy();
  });

  it("scrolls to the picker when the header chip is pressed", () => {
    state.guestZoneId = "z1";
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    render(<Home />);
    fireEvent.click(screen.getByRole("button", { name: /المعادي/ }));
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("signed-in customers see the saved address link, not the guest picker, even with a stored visitor zone", () => {
    state.isAuthenticated = true;
    state.guestZoneId = "z1";
    state.address = { area: "Maadi" };
    render(<Home />);
    const link = screen.getByRole("link", { name: /المعادي/ });
    expect(link.getAttribute("href")).toBe("/addresses");
    expect(screen.queryByTestId("guest-zone-picker")).toBeNull();
  });

  it("hides guest header state while auth is loading", () => {
    state.authLoading = true;
    state.guestZoneId = "z1";
    render(<Home />);
    expect(screen.queryByRole("button", { name: /المعادي/ })).toBeNull();
    expect(screen.queryByTestId("guest-zone-picker")).toBeNull();
  });
});