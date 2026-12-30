// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import i18n from "@/lib/i18n";
import { MY_PROVIDER_SELECT } from "@/lib/provider/myProviderSelect";

const supabaseFake = vi.hoisted(() => {
  let lastSelect = "";
  const fullRow = {
    id: "prov-1",
    profile_id: "user-1",
    bio_en: "",
    bio_ar: "",
    years_experience: 1,
    hourly_rate: 100,
    city: "Cairo",
    governorate: "Cairo",
    offering_mode: "home",
    country: "EG",
    languages: ["ar"],
    is_active: true,
    is_verified: true,
    is_top_pro: false,
    vacation_mode: false,
    onboarding_status: "APPROVED",
    submitted_at: null,
    review_reason_public: null,
    review_reason_code: null,
    buffer_minutes: 15,
    min_notice_hours: 1,
    max_advance_days: 30,
    max_children_per_booking: 2,
    created_at: "2026-01-01T00:00:00Z",
  };
  return {
    lastSelect: () => lastSelect,
    client: {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: "user-1" } } },
        }),
      },
      from: () => ({
        select: (select: string) => {
          lastSelect = select;
          const keys = select
            .split(/\bprofile:/)[0]
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean);
          const data = Object.fromEntries(
            keys.map((key) => [key, fullRow[key as keyof typeof fullRow]]),
          );
          return {
            eq: () => ({
              maybeSingle: async () => ({ data, error: null }),
            }),
          };
        },
      }),
    },
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: supabaseFake.client,
}));

vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname: "/pro/availability" } }),
  createFileRoute: () => (opts: { component: unknown }) => opts,
}));

vi.mock("@/components/famio/ProviderShell", () => ({
  ProviderShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/famio/ui", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PrimaryButton: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/famio/QueryError", () => ({
  QueryError: ({ onRetry }: { onRetry?: () => void }) => (
    <button type="button" onClick={onRetry}>
      retry
    </button>
  ),
}));

const availabilityData = [{ weekday: 1, start_time: "09:00:00", end_time: "17:00:00" }];

vi.mock("@/lib/db/provider-queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/provider-queries")>();
  return {
    ...actual,
    useProviderAvailability: () => ({
      data: availabilityData,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useReplaceAvailability: () => ({
      mutate: vi.fn(),
      isPending: false,
      isSuccess: false,
      isError: false,
    }),
    useUpdateProvider: () => ({ mutate: vi.fn(), isPending: false }),
    useProviderVacations: () => ({ data: [], isError: false, refetch: vi.fn() }),
    useAddVacation: () => ({ mutate: vi.fn(), isPending: false }),
    useDeleteVacation: () => ({ mutate: vi.fn() }),
    useProviderExceptions: () => ({ data: [], isError: false, refetch: vi.fn() }),
    useAddException: () => ({ mutate: vi.fn(), isPending: false }),
    useDeleteException: () => ({ mutate: vi.fn() }),
  };
});

import { AvailabilityPage } from "@/pages/pro.availability";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("pro.availability with real useMyProvider query", () => {
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage("en");
  });

  it("uses MY_PROVIDER_SELECT and shows loaded booking rules (fails if the hook omits them)", async () => {
    render(<AvailabilityPage />, { wrapper });
    await waitFor(() => {
      expect(supabaseFake.lastSelect()).toBe(MY_PROVIDER_SELECT);
    });
    const summary = screen.getByText(i18n.t("pro.schedule.advanced"));
    summary.click();
    await waitFor(() => {
      expect(screen.getByText("15")).toBeTruthy();
      expect(screen.getByText("1")).toBeTruthy();
      expect(screen.getByText("30")).toBeTruthy();
    });
    const saveRules = screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") });
    expect(saveRules.hasAttribute("disabled")).toBe(true);
  });
});
