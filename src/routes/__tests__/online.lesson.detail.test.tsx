/** Online lesson detail layout: one card, one primary action, quiet list. */
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const BOOKING = "22222222-2222-4222-8222-222222222222";
const state = vi.hoisted(() => ({
  userId: "customer",
  status: "pending",
  mode: "online",
  payment: null as null | { status: string; payment_method_type: string },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    options,
    useParams: () => ({ bookingId: BOOKING }),
    useSearch: () => ({}),
  }),
  Link: ({ children, "data-testid": testId }: { children: ReactNode; "data-testid"?: string }) => (
    <a href="#join" data-testid={testId}>
      {children}
    </a>
  ),
  Navigate: ({ to }: { to: string }) => <div data-testid="redirect">{to}</div>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: state.userId } }, error: null }) },
  },
}));
vi.mock("@/lib/db/queries", () => ({
  useRescheduleRequests: () => ({ data: [] }),
  useBookingReview: () => ({ data: null, isLoading: false, isError: false, refetch: vi.fn() }),
  useBooking: () => ({
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      id: BOOKING,
      status: state.status,
      service_mode: state.mode,
      customer_id: "customer",
      provider_id: "p1",
      provider_profile_id: "tutor",
      provider: { name: "أستاذ", avatar: null },
      customer: null,
      service: { name_ar: "حصة لغة" },
      start_at: new Date(Date.now() + 86_400_000).toISOString(),
      end_at: new Date(Date.now() + 90_000_000).toISOString(),
      created_at: new Date().toISOString(),
    },
  }),
}));
vi.mock("@/lib/db/booking-parties", () => ({
  useBookingParty: () => ({ party: null, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/lib/db/payment-queries", () => ({
  useBookingPayment: () => ({
    data: state.payment,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useLatestRejectedReceiptAt: () => ({ data: null }),
}));
vi.mock("@/lib/db/cancellation-queries", () => ({
  useBookingCancellation: () => ({ data: null }),
  useCancelBooking: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/db/settings-queries", () => ({
  useBookingCancellationFee: () => ({ data: 0, isLoading: false, isError: false, isSuccess: true }),
  useBookingExpirySettings: () => ({ data: undefined }),
}));
vi.mock("@/lib/online/useOnlineCancellationPolicy", () => ({
  useOnlineCancellationPolicySummary: () => ({ summary: "" }),
}));
vi.mock("@/lib/online/useOnlinePaymentDeadlineSettings", () => ({
  useOnlinePaymentDeadlineSettings: () => null,
}));
vi.mock("@/hooks/usePaymobReturnPaymentPoll", () => ({
  usePaymobReturnPaymentPoll: () => ({ polling: false }),
}));
vi.mock("@/hooks/useNowTick", () => ({ useNowTick: () => 0 }));
vi.mock("@/components/famio/ui", () => ({
  PrimaryButton: ({ children, "data-testid": testId }: { children: ReactNode; "data-testid"?: string }) => (
    <button data-testid={testId}>{children}</button>
  ),
  CancelBookingDialog: () => null,
}));
vi.mock("@/components/provider/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("@/components/online/OnlineWebLessonPaymentPanel", () => ({
  OnlineWebLessonPaymentPanel: () => <div data-testid="pay-panel" />,
}));
vi.mock("@/components/online/OnlineLessonRatingCard", () => ({ OnlineLessonRatingCard: () => null }));
vi.mock("@/components/online/OnlineProviderBookingSummary", () => ({
  OnlineProviderBookingSummary: () => null,
}));
vi.mock("@/components/online/OnlineWebLessonIssueReport", () => ({
  OnlineWebLessonIssueReport: () => <div data-testid="issue-report" />,
}));
vi.mock("@/components/booking/FirstLessonGuarantee", () => ({ FirstLessonGuaranteeCard: () => null }));
vi.mock("@/components/lessonReports/LessonReportSection", () => ({ LessonReportSection: () => null }));
vi.mock("@/components/provider/BookingRequestActions", () => ({
  BookingRequestActions: () => <button data-testid="online-lesson-accept">accept</button>,
}));
vi.mock("@/components/online/OnlineWebPushOffer", () => ({ OnlineWebPushOffer: () => null }));
vi.mock("@/components/famio/RescheduleSection", () => ({ RescheduleSection: () => null }));
vi.mock("@/components/provider/ProviderRescheduleSection", () => ({
  ProviderRescheduleSection: () => null,
}));
vi.mock("@/components/famio/BookingChatPanel", () => ({
  BookingChatPanel: () => <div data-testid="chat" />,
}));
vi.mock("@/lib/db/lesson-report-queries", () => ({
  useLessonReport: () => ({ data: null, isSuccess: true, isLoading: false, isError: false }),
}));
vi.mock("@/lib/online/useOnlineLessonModificationClosed", () => ({
  useOnlineLessonModificationClosedState: () => ({ closed: false, isLoading: false }),
}));

beforeAll(async () => {
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
beforeEach(() => {
  vi.resetModules();
  Object.assign(state, { userId: "customer", status: "pending", mode: "online", payment: null });
});
afterEach(cleanup);

async function openPage() {
  const { Route } = await import("../online.lessons.$bookingId.index");
  const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Page />
    </QueryClientProvider>,
  );
}

function primaryActionNodes() {
  return [
    ...screen.queryAllByTestId("online-lesson-join"),
    ...screen.queryAllByTestId("online-lesson-accept"),
    ...screen.queryAllByTestId("pay-panel"),
  ];
}

describe("online lesson detail layout", () => {
  it("shows the status inside one main card", async () => {
    state.status = "pending";
    await openPage();
    const card = await screen.findByTestId("online-lesson-main-card");
    expect(within(card).getByTestId("online-lesson-headline").textContent).toBe(
      "في انتظار موافقة المدرس",
    );
    expect(within(card).getByText("موافقة المدرس")).toBeTruthy();
  });

  it("shows the pay panel as the only primary action when payment is due", async () => {
    state.status = "confirmed";
    await openPage();
    await screen.findByTestId("online-lesson-main-card");
    expect(primaryActionNodes()).toHaveLength(1);
    expect(screen.getByTestId("pay-panel")).toBeTruthy();
  });

  it("shows no primary action while waiting for the teacher on a request", async () => {
    state.status = "pending";
    await openPage();
    await screen.findByTestId("online-lesson-main-card");
    expect(primaryActionNodes()).toHaveLength(0);
  });

  it("puts cancel last in the quiet list with a short hint", async () => {
    state.status = "pending";
    await openPage();
    const nav = await screen.findByRole("navigation", { name: "إجراءات الحصة" });
    const buttons = within(nav).getAllByRole("button");
    expect(buttons[buttons.length - 1].textContent).toContain("إلغاء الطلب");
    expect(screen.getByTestId("online-lesson-cancel-hint")).toBeTruthy();
  });
});