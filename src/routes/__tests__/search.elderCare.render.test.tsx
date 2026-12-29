import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const elderProvider = {
  id: "elder-1",
  profile: { full_name: "رعاية كبار" },
  is_top_pro: false,
  is_verified: true,
  hourly_rate: 250,
  bio_ar: "",
  bio_en: "",
  ratings: { rating_avg: 4.9, rating_count: 3 },
  services: [{ status: "approved", service: { category: { slug: "elderly-care" } } }],
};

const state = vi.hoisted(() => ({
  elderError: false,
  elderLoading: false,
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
  useMarketplaceServices: () => query([]),
  useAddresses: () =>
    query([{ id: "addr-1", area: "المعادي", city: "Cairo", is_default: true }]),
  useProviders: (opts: Record<string, unknown>) => {
    if (opts.categorySlug === "elderly-care") {
      return query(state.elderError ? [] : [elderProvider], {
        isError: state.elderError,
        isLoading: state.elderLoading,
      });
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
vi.mock("@/components/lessons/LessonServiceTileRow", () => ({ LessonServiceTileRow: () => null }));
vi.mock("@/components/famio/ProviderCard", () => ({
  ProviderCard: ({ p }: { p: { name: string } }) => <div>{p.name}</div>,
}));

import { SearchPage } from "../search";

describe("search page elder care", () => {
  beforeEach(() => {
    state.elderError = false;
    state.elderLoading = false;
  });
  afterEach(() => cleanup());

  it("lists an elder provider for الكل and the elder chip", async () => {
    render(<SearchPage />);
    expect(await screen.findByText("رعاية كبار")).toBeTruthy();
    fireEvent.click(screen.getByText(ar.home.doors.elderCareTitle));
    await waitFor(() => expect(screen.getByText("رعاية كبار")).toBeTruthy());
  });

  it("shows QueryError when the elder query fails", async () => {
    state.elderError = true;
    render(<SearchPage />);
    expect((await screen.findAllByText(ar.common.retry)).length).toBeGreaterThan(0);
  });
});