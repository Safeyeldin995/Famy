import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";

const i18n = createInstance();
const query = <T,>(data: T) => ({
  data,
  isSuccess: true,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
});
const state = vi.hoisted(() => ({
  bookable: null as Map<string, number | null> | null,
  verified: true,
  navigate: vi.fn(),
  historyBack: vi.fn(),
  storage: new Map<string, string>(),
}));

const service = (
  id: string,
  slug: string,
  category: string,
  extra: Record<string, unknown> = {},
) => ({
  price_override: null,
  service: {
    id,
    slug,
    name_en: `${slug} name`,
    name_ar: `${slug} name`,
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    category: {
      slug: category,
      name_en: category === "tutoring" ? "Tutoring" : "Babysitting",
      name_ar: "x",
    },
    ...extra,
  },
});
const services = [
  service("s-hourly", "hourly-babysitting", "babysitting"),
  service("s-language", "language-tutoring", "tutoring"),
  service("s-subject", "school-subject-tutoring", "tutoring"),
];
const capabilities = [
  {
    id: "c1",
    serviceId: "s-subject",
    subjectCode: "math",
    subjectNameEn: "Math",
    subjectNameAr: "x",
    curriculumCode: "eg",
    curriculumNameEn: "Egyptian",
    curriculumNameAr: "x",
    levelCode: "g1",
    levelNameEn: "Grade 1",
    levelNameAr: "x",
    durationMin: 60,
    price: 400,
  },
  {
    id: "c2",
    serviceId: "s-subject",
    subjectCode: "math",
    subjectNameEn: "Math",
    subjectNameAr: "x",
    curriculumCode: "eg",
    curriculumNameEn: "Egyptian",
    curriculumNameAr: "x",
    levelCode: "g2",
    levelNameEn: "Grade 2",
    levelNameAr: "x",
    durationMin: 60,
    price: 400,
  },
];

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) }));
vi.mock("@/lib/i18n", () => ({ currentLang: () => "en" }));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useParams: () => ({}), useSearch: () => ({}), useRouteContext: () => ({}) }),
  useRouterState: () => false,
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => state.navigate,
  useRouter: () => ({ history: { back: state.historyBack } }),
  Link: ({
    to,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/famio/ui", () => ({
  PhoneFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  EmptyState: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock("@/components/provider/ProfileAvatar", () => ({
  ProfileAvatar: ({ name }: { name: string }) => <span>{name.slice(0, 1)}</span>,
}));
const card = {
  id: "p1",
  full_name: "Mona Adel",
  profile: { full_name: "Mona Adel", avatar_url: null },
  hourly_rate: 250,
  services: [{ status: "approved", service: { category: { slug: "babysitting" } } }],
};
type FakeQuery = {
  data: unknown;
  isSuccess: boolean;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};
const guest: { zoneId: string | null; publicCard: FakeQuery; zoneProvider: FakeQuery | null } = {
  zoneId: null,
  publicCard: query(card),
  zoneProvider: null,
};
const authState = { loading: false, isAuthenticated: true };
const enabledCalls: { bookable: unknown[]; policy: unknown[] } = { bookable: [], policy: [] };
vi.mock("@/lib/auth/useAuth", () => ({ useAuth: () => authState }));
vi.mock("@/components/home/GuestZonePicker", () => ({
  GuestZonePicker: () => <div data-testid="guest-zone-picker" />,
}));
vi.mock("@/lib/catalog/guestZone", () => ({ useGuestZoneId: () => [guest.zoneId, vi.fn()] }));
vi.mock("@/components/site/SiteLayout", () => ({
  SiteLayout: ({ children }: { children: ReactNode }) => (
    <div>
      <header data-testid="site-header" />
      {children}
    </div>
  ),
}));
vi.mock("@/lib/auth/providerOnlyCustomerGuard", () => ({
  useProviderOnlyCustomerRedirect: () => ({ blocking: false }),
}));
vi.mock("@/lib/db/elder-care-queries", () => ({
  useElderCareProviderTypes: () => ({ data: {} }),
}));

vi.mock("@/lib/db/queries", () => ({
  useDefaultAddress: () => query({ id: "addr" }),
  useGuestPublicProvider: () => guest.publicCard,
  useProvider: (...args: unknown[]) =>
    guest.zoneProvider && args[3] !== null ? guest.zoneProvider : query({
      id: "p1",
      full_name: "Mona Adel",
      profile: { full_name: "Mona Adel", avatar_url: null },
      hourly_rate: 250,
      is_verified: state.verified,
      years_experience: 3,
      city: "Zayed",
      languages: ["ar"],
      services: [{ status: "approved", service: { category: { slug: "babysitting" } } }],
      ratings: { rating_avg: 0, rating_count: 0 },
    }),
  useProviderReviews: () => query([]),
  useProviderServices: () => query(services),
  useBookableServiceIds: (...args: unknown[]) => {
    enabledCalls.bookable.push(args[3]);
    return query(state.bookable);
  },
  useProviderBookingSettings: () =>
    query({
      max_advance_days: 12,
      min_notice_hours: 4,
      buffer_minutes: 30,
      vacation_mode: false,
    }),
  useAvailableSlots: () => query([]),
  useFavoriteIds: () => query([]),
  useToggleFavorite: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/lib/db/credential-queries", () => ({
  usePublicCredentials: () => ({ data: undefined }),
}));
vi.mock("@/lib/db/teaching-queries", () => ({
  useApprovedTeachingCapabilities: () => query(capabilities),
}));
vi.mock("@/lib/db/launch-offers-queries", () => ({
  useMyLaunchCommission: () => ({ data: undefined }),
  useFirstLessonGuaranteeSettings: () => ({ data: undefined }),
}));
vi.mock("@/lib/db/student-match-queries", () => ({
  useCurriculaWithStyle: () => query([{ code: "eg", level_label_style: "plain" }]),
}));
vi.mock("@/lib/translation/useTextTranslations", () => ({
  translationKey: (id: string, field: string) => `${id}:${field}`,
  useTextTranslations: () => ({ data: new Map<string, string>() }),
}));
vi.mock("@/lib/db/trust-queries", () => ({
  useProviderTrustStats: () =>
    query({
      provider_id: "p1",
      is_verified: state.verified,
      completed_bookings: 0,
      completed_lessons: 0,
      never_cancels: null,
      offers_online: false,
      offers_in_person: true,
    }),
  usePublicProviderReviews: () => ({ ...query({ pages: [[]] }), hasNextPage: false }),
}));
vi.mock("@/lib/db/useCancellationPolicyForMode", () => ({
  useCancellationPolicyForMode: (...args: unknown[]) => {
    enabledCalls.policy.push(args[1]);
    return query({ fee_mode: "fixed", fee_value: 50, free_cancel_hours: 1 });
  },
}));
vi.mock("@/lib/db/provider-queries", () => ({
  useProviderAvailability: () =>
    query([{ weekday: 0, start_time: "09:00:00", end_time: "17:00:00" }]),
}));

const { ProviderProfileContent } = await import("@/pages/provider.id");

beforeEach(async () => {
  state.bookable = null;
  state.verified = true;
  authState.isAuthenticated = true;
  authState.loading = false;
  guest.zoneId = null;
  guest.publicCard = query(card);
  guest.zoneProvider = null;
  enabledCalls.bookable = [];
  enabledCalls.policy = [];
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});
afterEach(cleanup);

describe("a guest on a provider link", () => {
  const NOT_FOUND = "Professional not found";
  beforeEach(() => {
    authState.isAuthenticated = false;
  });

  it("sees the site header and the provider's name before choosing an area", () => {
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.getByTestId("site-header")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Mona Adel" })).toBeTruthy();
    expect(screen.getByTestId("guest-zone-picker")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /book with/i })).toBeNull();
  });

  it("is told when the provider does not serve the chosen area, and can change it", () => {
    guest.zoneId = "z-far";
    guest.zoneProvider = query(null);
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.getByRole("heading", { name: "Mona Adel" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/Mona does not serve this area/);
    expect(screen.getByTestId("guest-zone-picker")).toBeTruthy();
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
  });

  it("sees the full profile with the header in an area the provider serves", () => {
    guest.zoneId = "z-near";
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.getByTestId("site-header")).toBeTruthy();
    expect(screen.getByRole("button", { name: /book with/i })).toBeTruthy();
  });

  it.each([null, "z-near"])("gets the same 'not found' for a missing or hidden provider (area %s)", (zone) => {
    guest.zoneId = zone;
    guest.publicCard = query(null);
    guest.zoneProvider = query(null);
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.getByTestId("site-header")).toBeTruthy();
    expect(screen.getAllByText(NOT_FOUND).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("guest-zone-picker")).toBeNull();
  });

  it("gets an error with retry, not 'not found', when the lookup fails", () => {
    guest.publicCard = { ...query(undefined), isSuccess: false, isError: true };
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeTruthy();
  });
});

describe("customer provider page", () => {
  it("does not call customer-only lookups for signed-out guests", () => {
    authState.isAuthenticated = false;
    render(<ProviderProfileContent providerId="p1" />);
    expect(enabledCalls.bookable.length).toBeGreaterThan(0);
    expect(enabledCalls.bookable.every((v) => v === false)).toBe(true);
    expect(enabledCalls.policy.every((v) => v === false)).toBe(true);
    // No area picked yet: the guest sees the area picker (mocked), not an error.
    expect(screen.queryByText(/something went wrong/i)).toBeNull();
  });

  it("never renders stock gallery photos or unverified badges", () => {
    const { container } = render(<ProviderProfileContent providerId="p1" />);
    expect(container.querySelector('img[src*="picsum"]')).toBeNull();
    expect(screen.queryByText(/background check/i)).toBeNull();
    expect(screen.queryByText(/first aid/i)).toBeNull();
    expect(screen.getByText("ID verified")).toBeTruthy();
  });

  it("hides the ID badge when the provider is not verified", () => {
    state.verified = false;
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.queryByText("ID verified")).toBeNull();
  });

  it("shows only services the customer can actually book", () => {
    state.bookable = new Map([
      ["s-hourly", 200],
      ["s-subject", 400],
    ]);
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.getByText("hourly-babysitting name")).toBeTruthy();
    expect(screen.getByText("Math · Egyptian")).toBeTruthy();
    expect(screen.getByText("Grade 1 to Grade 2")).toBeTruthy();
    expect(screen.queryByText("language-tutoring name")).toBeNull();
  });

  it("uses browser history when back is pressed inside the site", () => {
    vi.stubGlobal("window", { history: { length: 2 } });
    render(<ProviderProfileContent providerId="p1" />);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(state.historyBack).toHaveBeenCalledOnce();
    expect(state.navigate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("goes home when back is pressed without prior in-app history", () => {
    vi.stubGlobal("window", { history: { length: 1 } });
    render(<ProviderProfileContent providerId="p1" />);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(state.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: "/home" }));
    vi.unstubAllGlobals();
  });

  it("hides booking when nothing is bookable", () => {
    state.bookable = new Map();
    render(<ProviderProfileContent providerId="p1" />);
    expect(screen.queryByRole("button", { name: /book with/i })).toBeNull();
    expect(screen.getByText(/can't be booked right now/i)).toBeTruthy();
  });
});
