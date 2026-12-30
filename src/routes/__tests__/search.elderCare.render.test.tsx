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
  services: [{ status: "approved", service: { id: slug === "elderly-care" ? "svc-elder" : "svc-bab", category: { slug } } }],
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

const state = vi.hoisted(() => ({
  elderError: false,
  providerCalls: [] as Record<string, unknown>[],
}));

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
vi.mock("@/lib/auth/useAuth", () => ({
  useAuth: () => ({ loading: false, isAuthenticated: true, user: { id: "u1" } }),
}));
vi.mock("@/lib/catalog/guestZone", () => ({
  useGuestZoneId: () => [null, vi.fn()] as const,
}));
vi.mock("@/lib/db/queries", () => ({
  useMarketplaceServices: () => query([elderSvc]),
  useAddresses: () =>
    query([{ id: "addr-1", area: "المعادي", city: "Cairo", is_default: true }]),
  useProviders: (opts: Record<string, unknown>) => {
    state.providerCalls.push(opts);
    if (opts.categorySlug === "elderly-care") {
      const rows = state.elderError ? [] : [elderOnly, dualRow("elderly-care")];
      if (opts.serviceId === "svc-elder") {
        return query(rows.filter((r) => r.services[0].service.id === "svc-elder"), {
          isError: state.elderError,
        });
      }
      return query(rows, { isError: state.elderError });
    }
    if (opts.categorySlug === "babysitting") {
      return query([dualRow("babysitting")]);
    }
    return query([]);
  },
}));
vi.mock("@/lib/db/teaching-queries", () => ({
  useApprovedTeachingCapabilitiesForProviders: () => query([]),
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
  useSearch: () => ({}),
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
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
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
vi.mock("@/components/famio/ProviderCard", () => ({
  ProviderCard: ({ p }: { p: { name: string } }) => <div data-testid="provider-card">{p.name}</div>,
}));

import { Route } from "../search";

const SearchPage = (Route as unknown as { component: React.ComponentType }).component;

describe("search page elder care", () => {
  beforeEach(() => {
    state.elderError = false;
    state.providerCalls = [];
  });
  afterEach(() => cleanup());

  it("lists elder providers for الكل and the elder chip, once when listed in two categories", async () => {
    render(<SearchPage />);
    await waitFor(() => expect(screen.getAllByTestId("provider-card")).toHaveLength(2));
    expect(screen.getAllByText("مزدوج")).toHaveLength(1);
    fireEvent.click(screen.getByText(ar.home.doors.elderCareTitle));
    await waitFor(() => expect(screen.getAllByTestId("provider-card")).toHaveLength(2));
    expect(screen.getAllByText("مزدوج")).toHaveLength(1);
  });

  it("passes the chosen elder service into provider search queries", async () => {
    render(<SearchPage />);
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
    expect(screen.getAllByTestId("provider-card").length).toBeGreaterThan(0);
  });

  it("shows QueryError when the elder query fails", async () => {
    state.elderError = true;
    render(<SearchPage />);
    expect((await screen.findAllByText(ar.common.retry)).length).toBeGreaterThan(0);
  });
});