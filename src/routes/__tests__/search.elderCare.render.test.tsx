import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const elderSvc = {
  id: "svc-elder",
  slug: "elderly-companionship",
  name_en: "Visit",
  name_ar: "زيارة",
  pricing_model: "hourly",
};

const dualRow = (slug: string) => ({
  id: "dual",
  profile: { full_name: "مزدوج" },
  is_top_pro: false,
  is_verified: true,
  hourly_rate: 250,
  bio_ar: "",
  bio_en: "",
  ratings: { rating_avg: 4.9, rating_count: 3 },
  services: [
    {
      status: "approved",
      service: { id: slug === "elderly-care" ? "svc-elder" : "svc-bab", category: { slug } },
    },
  ],
});

const elderOnly = {
  id: "elder-1",
  profile: { full_name: "رعاية كبار" },
  is_top_pro: false,
  is_verified: true,
  hourly_rate: 250,
  bio_ar: "",
  bio_en: "",
  ratings: { rating_avg: 4.9, rating_count: 3 },
  services: [
    { status: "approved", service: { id: "svc-elder", category: { slug: "elderly-care" } } },
  ],
};

const routerSearch = vi.hoisted(() => ({} as Record<string, string | undefined>));
const rerenderSearch = vi.hoisted(() => ({ run: () => {} }));

const state = vi.hoisted(() => ({
  elderError: false,
  providerCalls: [] as Record<string, unknown>[],
  careTypesError: false,
  careTypesLoading: false,
  careTypeCalls: [] as string[][],
  careTypes: {} as Record<string, "nurse" | "companion" | null>,
  elderRows: [] as ReturnType<typeof elderRow>[],
  babysitterRows: [] as ReturnType<typeof babysitterRow>[],
  teacherRows: [] as ReturnType<typeof teacherRow>[],
  pinMismatch: false,
  onlineSessions: false,
  addressRows: [
    { id: "addr-1", area: "المعادي", city: "Cairo", is_default: true, lat: 30, lng: 31 },
  ] as { id: string; area: string; city: string; is_default: boolean; lat: number; lng: number }[],
}));

function elderRow(id: string, name: string) {
  return {
    id,
    profile: { full_name: name },
    is_top_pro: false,
    is_verified: true,
    hourly_rate: 250,
    bio_ar: "",
    bio_en: "",
    ratings: { rating_avg: 4.9, rating_count: 3 },
    services: [
      { status: "approved", service: { id: "svc-elder", category: { slug: "elderly-care" } } },
    ],
  };
}

function babysitterRow(id: string, name: string) {
  return {
    id,
    profile: { full_name: name },
    is_top_pro: false,
    is_verified: true,
    hourly_rate: 200,
    bio_ar: "",
    bio_en: "",
    ratings: { rating_avg: 4.8, rating_count: 2 },
    services: [
      { status: "approved", service: { id: "svc-bab", category: { slug: "babysitting" } } },
    ],
  };
}

function teacherRow(id: string, name: string) {
  return {
    id,
    profile: { full_name: name },
    is_top_pro: false,
    is_verified: true,
    hourly_rate: 300,
    bio_ar: "",
    bio_en: "",
    ratings: { rating_avg: 4.7, rating_count: 4 },
    services: [
      { status: "approved", service: { id: "svc-tutor", category: { slug: "tutoring" } } },
    ],
  };
}

function dualCategoryRows(id: string, name: string) {
  return {
    elder: elderRow(id, name),
    babysitter: {
      ...babysitterRow(id, name),
      services: [
        { status: "approved", service: { id: "svc-bab", category: { slug: "babysitting" } } },
      ],
    },
  };
}

const query = <T,>(data: T, extra?: { isError?: boolean; isLoading?: boolean }) => ({
  data: extra?.isError ? undefined : data,
  isLoading: extra?.isLoading ?? false,
  isSuccess: !extra?.isError,
  isFetching: false,
  isError: extra?.isError ?? false,
  error: extra?.isError ? new Error("elder") : null,
  refetch: vi.fn(),
});

vi.mock("@/lib/catalog/useSchoolTutoringLive", () => ({ useSchoolTutoringLive: () => false }));
vi.mock("@/lib/geo/activeServiceZones", () => ({
  useActiveServiceZones: () => ({
    data: [{ id: "zone-a", name_en: "Sheikh Zayed", name_ar: "الشيخ زايد", polygon: [] }],
    isLoading: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/geo/addressPinArea", () => ({
  addressHasPinAreaMismatch: () => state.pinMismatch,
}));
vi.mock("@/lib/online/useOnlineSessionsAvailable", () => ({
  useOnlineSessionsAvailable: () => ({
    data: { onlineSessions: state.onlineSessions },
    isLoading: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/auth/useAuth", () => ({
  useAuth: () => ({ loading: false, isAuthenticated: true, user: { id: "u1" } }),
}));
vi.mock("@/lib/catalog/guestZone", () => ({
  useGuestZoneId: () => [null, vi.fn()] as const,
}));
vi.mock("@/lib/db/queries", () => ({
  useMarketplaceServices: () => query([elderSvc]),
  useCategories: () =>
    query([
      { slug: "elderly-care", online_allowed: false },
      { slug: "babysitting", online_allowed: false },
      { slug: "quran", online_allowed: true },
      { slug: "languages", online_allowed: true },
    ]),
  useAddresses: () => query(state.addressRows),
  useAvatarUrl: () => query(null),
  useProviders: (opts: Record<string, unknown>) => {
    state.providerCalls.push(opts);
    const customLists = state.elderRows.length > 0 || state.babysitterRows.length > 0;
    if (opts.categorySlug === "elderly-care") {
      const rows = state.elderError
        ? []
        : customLists
          ? state.elderRows
          : [elderOnly, dualRow("elderly-care")];
      if (opts.serviceId === "svc-elder") {
        return query(
          rows.filter((r) => r.services[0].service.id === "svc-elder"),
          {
            isError: state.elderError,
          },
        );
      }
      return query(rows, { isError: state.elderError });
    }
    if (opts.categorySlug === "babysitting") {
      return query(customLists ? state.babysitterRows : [dualRow("babysitting")]);
    }
    if (opts.categorySlug === "tutoring" || opts.categorySlug === "quran") {
      return query(state.teacherRows);
    }
    return query([]);
  },
}));
vi.mock("@/lib/db/teaching-queries", () => ({
  useApprovedTeachingCapabilitiesForProviders: () => query([]),
}));
vi.mock("@/lib/db/elder-care-queries", () => ({
  useElderCareProviderTypes: (providerIds: string[]) => {
    state.careTypeCalls.push([...providerIds]);
    const filtered: Record<string, "nurse" | "companion" | null> = {};
    for (const id of providerIds) {
      if (id in state.careTypes) filtered[id] = state.careTypes[id];
    }
    return query(state.careTypesError ? undefined : filtered, {
      isError: state.careTypesError,
      isLoading: state.careTypesLoading,
    });
  },
}));
vi.mock("@/lib/i18n", () => ({ currentLang: () => "ar" }));
vi.mock("react-i18next", () => {
  const i18n = createInstance();
  void i18n.init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
  return { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
  createFileRoute: () => (opts: { component: unknown }) => opts,
  useSearch: () => routerSearch,
  useNavigate:
    () =>
    (opts: { search?: unknown | ((prev: Record<string, string | undefined>) => unknown) }) => {
      const next = opts.search;
      if (typeof next === "function") {
        const result = next(routerSearch) as Record<string, string | undefined>;
        for (const key of Object.keys(routerSearch)) delete routerSearch[key];
        Object.assign(routerSearch, result);
      } else if (next !== undefined) {
        for (const key of Object.keys(routerSearch)) delete routerSearch[key];
        Object.assign(routerSearch, next);
      }
      rerenderSearch.run();
    },
}));
vi.mock("@/components/home/GuestZonePicker", () => ({ GuestZonePicker: () => null }));
vi.mock("@/components/famio/CustomerFilterPicker", () => ({
  CustomerFilterPicker: ({
    label,
    value,
    onChange,
    options,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    options: { value: string; label: string }[];
  }) => (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((opt) => (
          <option key={opt.value || "all"} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));
vi.mock("@/components/lessons/LessonServiceTileRow", () => ({ LessonServiceTileRow: () => null }));
import { Route } from "../search";

const SearchPage = (Route as unknown as { component: React.ComponentType }).component;

function renderSearch() {
  const view = render(<SearchPage />);
  rerenderSearch.run = () => {
    view.rerender(<SearchPage />);
  };
  return view;
}

describe("search page elder care", () => {
  beforeEach(() => {
    for (const key of Object.keys(routerSearch)) delete routerSearch[key];
    state.elderError = false;
    state.providerCalls = [];
    state.careTypesError = false;
    state.careTypesLoading = false;
    state.careTypeCalls = [];
    state.careTypes = {};
    state.elderRows = [];
    state.babysitterRows = [];
    state.teacherRows = [];
    state.pinMismatch = false;
    state.onlineSessions = false;
    state.addressRows = [
      { id: "addr-1", area: "المعادي", city: "Cairo", is_default: true, lat: 30, lng: 31 },
    ];
  });
  afterEach(() => cleanup());

  it("lists elder providers for الكل and the elder chip, once when listed in two categories", async () => {
    renderSearch();
    await waitFor(() => {
      screen.getByRole("heading", { name: "مزدوج" });
      screen.getByRole("heading", { name: "رعاية كبار" });
    });
    fireEvent.click(screen.getByText(ar.home.doors.elderCareTitle));
    await waitFor(() => {
      screen.getByRole("heading", { name: "مزدوج" });
      screen.getByRole("heading", { name: "رعاية كبار" });
    });
  });

  it("passes the chosen elder service into provider search queries", async () => {
    renderSearch();
    fireEvent.change(screen.getByLabelText(ar.search2.service), {
      target: { value: "svc-elder" },
    });
    await waitFor(() =>
      expect(
        state.providerCalls.some(
          (c) => c.categorySlug === "elderly-care" && c.serviceId === "svc-elder",
        ),
      ).toBe(true),
    );
    screen.getByRole("heading", { name: "مزدوج" });
  });

  it("shows QueryError when the elder query fails", async () => {
    state.elderError = true;
    renderSearch();
    expect((await screen.findAllByText(ar.common.retry)).length).toBeGreaterThan(0);
  });

  it("shows the nurse badge for a licensed nurse", async () => {
    state.elderRows = [elderRow("nurse-1", "ممرضة سارة")];
    state.babysitterRows = [];
    state.careTypes = { "nurse-1": "nurse" };
    renderSearch();
    await waitFor(() => {
      expect(screen.getByTestId("elder-care-type-badge").textContent).toContain("ممرض");
    });
  });

  it("shows the companion badge for a companion", async () => {
    state.elderRows = [elderRow("comp-1", "مرافقة نور")];
    state.babysitterRows = [];
    state.careTypes = { "comp-1": "companion" };
    renderSearch();
    await waitFor(() => {
      expect(screen.getByTestId("elder-care-type-badge").textContent).toContain("مرافق");
    });
  });

  it("shows no elder badge for a babysitter-only provider", async () => {
    state.elderRows = [];
    state.babysitterRows = [babysitterRow("baby-1", "جليسة مريم")];
    renderSearch();
    await waitFor(() => {
      screen.getByRole("heading", { name: "جليسة مريم" });
    });
    expect(screen.queryByTestId("elder-care-type-badge")).toBeNull();
  });

  it("shows the babysitter label and elder badge for a dual provider", async () => {
    const dual = dualCategoryRows("dual-1", "مزدوج الخدمات");
    state.elderRows = [dual.elder];
    state.babysitterRows = [dual.babysitter];
    state.careTypes = { "dual-1": "companion" };
    renderSearch();
    await waitFor(() => {
      screen.getByTestId("elder-care-type-badge");
    });
    screen.getByText(ar.roles.babysitter);
  });

  it("still lists cards when elder care types fail to load", async () => {
    state.elderRows = [elderRow("elder-1", "كبير بدون شارة")];
    state.babysitterRows = [];
    state.careTypesError = true;
    renderSearch();
    await waitFor(() => {
      screen.getByRole("heading", { name: "كبير بدون شارة" });
    });
    expect(screen.queryByTestId("elder-care-type-badge")).toBeNull();
  });

  it("does not refetch elder types when the search term changes", async () => {
    state.elderRows = [elderRow("nurse-1", "ممرضة سارة")];
    state.babysitterRows = [];
    state.careTypes = { "nurse-1": "nurse" };
    renderSearch();
    await waitFor(() => {
      expect(screen.getByTestId("elder-care-type-badge")).toBeTruthy();
    });
    const idsBefore = [...(state.careTypeCalls.at(-1) ?? [])];
    fireEvent.change(screen.getByPlaceholderText(ar.customerSearch.placeholder), {
      target: { value: "سارة" },
    });
    await waitFor(() => {
      screen.getByRole("heading", { name: "ممرضة سارة" });
    });
    expect(state.careTypeCalls.at(-1)).toEqual(idsBefore);
    expect(screen.getByTestId("elder-care-type-badge").textContent).toContain("ممرض");
  });

  it("shows the elder badge for a dual provider under the lessons chip", async () => {
    const dual = dualCategoryRows("dual-1", "مزدوج الدروس");
    state.elderRows = [dual.elder];
    state.babysitterRows = [];
    state.teacherRows = [teacherRow("dual-1", "مزدوج الدروس")];
    state.careTypes = { "dual-1": "nurse" };
    renderSearch();
    fireEvent.click(screen.getByText(ar.categories.tutorTitleQuranMusic));
    await waitFor(() => {
      screen.getByRole("heading", { name: "مزدوج الدروس" });
    });
    expect(screen.getByTestId("elder-care-type-badge").textContent).toContain("ممرض");
  });

  it("shows no elder badge for a babysitter when the mock only answers for elder ids", async () => {
    state.elderRows = [];
    state.babysitterRows = [babysitterRow("baby-1", "جليسة مريم")];
    state.careTypes = { "baby-1": "companion" };
    renderSearch();
    await waitFor(() => {
      screen.getByRole("heading", { name: "جليسة مريم" });
    });
    expect(state.careTypeCalls.every((ids) => !ids.includes("baby-1"))).toBe(true);
    expect(screen.queryByTestId("elder-care-type-badge")).toBeNull();
  });

  it("shows pin mismatch on in-home search before generic no-results", async () => {
    state.pinMismatch = true;
    state.teacherRows = [];
    state.elderRows = [];
    state.babysitterRows = [];
    renderSearch();
    await waitFor(() => {
      expect(screen.getByText(ar.addresses.pinOutsideChosenTitle)).toBeTruthy();
    });
    expect(screen.queryByText(ar.search2.noResults)).toBeNull();
  });

  it("asks for a home address when the signed-in customer has none selected", async () => {
    state.addressRows = [];
    renderSearch();
    await waitFor(() => {
      expect(screen.getByText(ar.customerHome.chooseArea)).toBeTruthy();
    });
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
  });

  it("suggests online lessons for an empty in-home Quran door when online is enabled", async () => {
    state.onlineSessions = true;
    state.teacherRows = [];
    Object.assign(routerSearch, { door: "quran" });
    renderSearch();
    fireEvent.click(screen.getByText(ar.home.doors.quranTitle));
    await waitFor(() => {
      expect(screen.getByText(ar.category.tryOnlineTitle)).toBeTruthy();
    });
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
  });

  it("shows the online-only empty state when Quran search is in online mode", async () => {
    state.onlineSessions = true;
    state.teacherRows = [];
    Object.assign(routerSearch, { door: "quran", mode: "online" });
    renderSearch();
    fireEvent.click(screen.getByText(ar.home.doors.quranTitle));
    await waitFor(() => {
      expect(screen.getByText(ar.category.noOnlineTitle)).toBeTruthy();
    });
    expect(screen.queryByText(ar.addresses.pinOutsideChosenTitle)).toBeNull();
    expect(screen.queryByText(ar.category.tryOnlineTitle)).toBeNull();
  });

  it("shows no elder badge while care types are still loading", async () => {
    state.elderRows = [elderRow("nurse-1", "ممرضة سارة")];
    state.babysitterRows = [];
    state.careTypes = { "nurse-1": "nurse" };
    state.careTypesLoading = true;
    renderSearch();
    await waitFor(() => {
      screen.getByRole("heading", { name: "ممرضة سارة" });
    });
    expect(screen.queryByTestId("elder-care-type-badge")).toBeNull();
  });
});
