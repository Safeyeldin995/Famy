// @vitest-environment jsdom
import React, { type ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";
import { capabilityLinePrice } from "../admin.service-request.$id";

const h = vi.hoisted(() => ({
  servicePayload: {} as Record<string, unknown>,
  reportTotals: { revenue: 1165, bookings_created: 3 } as Record<string, number>,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    options,
    useParams: () => ({ id: "ps-1" }),
  }),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/admin/AdminNavigation", () => ({
  AdminLink: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/i18n", () => ({ currentLang: () => "ar" }));
vi.mock("@/lib/db/admin-wallet-ops-queries", () => ({
  useAdminWalletLedger: () => ({
    data: {
      items: [
        {
          id: "e1",
          customer_id: "c1",
          customer_name: "منى",
          amount: 1165,
          direction: "credit",
          created_at: "2026-01-01T00:00:00Z",
          reason: "admin_credit",
          admin_name: "Admin",
          category: null,
          note: null,
          booking_id: null,
        },
      ],
      credits: 1165,
      debits: 0,
      total: 1,
      admins: [],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/db/admin-daily-ops-queries", () => ({
  useAdminReports: () => ({
    data: {
      buckets: [],
      totals: h.reportTotals,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/components/famio/LanguageToggle", () => ({ useLang: () => "ar" }));
vi.mock("@/lib/db/admin-service-request-queries", () => ({
  useAdminProviderServiceRequest: () => ({
    data: h.servicePayload,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useReviewProviderServiceRequest: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/db/admin-queries", () => ({
  useAdminEvidenceSignedUrl: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/admin/reportsExport", () => ({ downloadReportsCsv: vi.fn() }));

async function withArabic(ui: React.ReactElement) {
  const i18n = createInstance();
  await i18n.init({ lng: "ar", resources: { ar: { translation: ar } } });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe("admin display render (#1035)", () => {
  it("shows Arabic wallet ledger amount without dir=ltr wrapper", async () => {
    const { Route } = await import("../admin.wallets");
    const WalletPage = Route.options.component as ComponentType;
    await withArabic(React.createElement(WalletPage));
    const [amountCell] = screen.getAllByRole("table").flatMap((table) =>
      Array.from(table.querySelectorAll("span.font-bold.tabular-nums")).filter((el) =>
        el.textContent?.includes("1,165 ج.م"),
      ),
    );
    expect(amountCell).toBeTruthy();
    expect(amountCell?.closest('[dir="ltr"]')).toBeNull();
    expect(amountCell?.textContent).toBe("+1,165 ج.م");
  });

  it("shows Arabic report revenue total without dir=ltr on the card value", async () => {
    h.reportTotals = {
      revenue: 1165,
      bookings_created: 3,
      bookings_completed: 0,
      bookings_cancelled: 0,
      platform_commission: 0,
      cash_collected: 0,
      card_received: 0,
      instapay_received: 0,
      refunds_total: 0,
      cancellation_fees: 0,
    };
    const { Route } = await import("../admin.reports.index");
    const ReportsPage = Route.options.component as ComponentType;
    await withArabic(React.createElement(ReportsPage));
    const revenueCard = screen.getAllByText("الإيراد")[0]?.closest("li");
    const value = revenueCard?.querySelector("p.tabular-nums");
    expect(value?.textContent).toBe("1,165 ج.م");
    expect(value?.getAttribute("dir")).not.toBe("ltr");
  });

  it("renders service request age groups and capability statuses without raw codes or double currency", async () => {
    h.servicePayload = {
      provider_service: { id: "ps-1", status: "pending", price_override: 200 },
      provider: { profile: { full_name: "مقدم" }, max_children_per_booking: 2 },
      service: { name_ar: "جليسة أطفال", name_en: "Sitter", category_slug: "babysitting" },
      age_group_capabilities: [{ id: "a1", age_group_code: "newborn" }],
      teaching_capabilities: [
        { id: "c1", session_duration_min: 60, session_price: 150, status: "approved" },
        { id: "c2", session_duration_min: 90, session_price: null, status: "pending" },
        { id: "c3", session_duration_min: 120, session_price: 200, status: "rejected" },
        { id: "c4", session_duration_min: 180, session_price: 300, status: "suspended" },
      ],
      requirement_fulfillments: [],
    };
    const { Route } = await import("../admin.service-request.$id");
    const ServiceRequestReview = Route.options.component as ComponentType;
    const { container } = await withArabic(React.createElement(ServiceRequestReview));
    expect(screen.getByText("حديثو الولادة")).toBeTruthy();
    expect(screen.queryByText("newborn")).toBeNull();
    expect(screen.getByText(/مفعلة/)).toBeTruthy();
    expect(screen.getByText(/قيد المراجعة/)).toBeTruthy();
    expect(screen.getByText(/مرفوضة/)).toBeTruthy();
    expect(screen.getByText(/موقوفة/)).toBeTruthy();
    expect(screen.getByText(/150 ج\.م/)).toBeTruthy();
    const teachingSection = screen.getByText("تفاصيل الحصص").closest("section");
    expect(teachingSection?.textContent).toMatch(/90 دقيقة، —، قيد المراجعة/);
    expect(teachingSection?.textContent).not.toMatch(/ج\.م ج\.م/);
  });
});

describe("capabilityLinePrice", () => {
  it('returns "—" for missing prices', () => {
    expect(capabilityLinePrice(null, "ar")).toBe("—");
    expect(capabilityLinePrice(undefined, "ar")).toBe("—");
  });
});