/** The lesson page (/online/lessons/$bookingId) for both sides: the chat and the customer's name. */
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const BOOKING = "22222222-2222-4222-8222-222222222222";
const state = vi.hoisted(() => ({
  userId: "tutor",
  status: "confirmed",
  mode: "online",
  userError: null as null | { message: string; status: number },
  party: null as null | { other_name: string },
  partyLoading: false,
  partyFailed: false,
  partyRefetch: vi.fn(),
  partyIds: [] as unknown[],
  startOffsetMs: 86_400_000,
  endOffsetMs: 90_000_000,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    options,
    useParams: () => ({ bookingId: BOOKING }),
    useSearch: () => ({}),
  }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
  Navigate: ({ to }: { to: string }) => <div data-testid="redirect">{to}</div>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: async () => ({
        data: { user: state.userId && !state.userError ? { id: state.userId } : null },
        error: state.userError,
      }), } },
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
      provider: null,
      // `profiles` is readable only by its owner, so the tutor's join comes back empty.
      customer: null,
      service: { name_ar: "حصة لغة" },
      start_at: new Date(Date.now() + state.startOffsetMs).toISOString(),
      end_at: new Date(Date.now() + state.endOffsetMs).toISOString(),
      created_at: new Date().toISOString(),
    },
  }),
}));
vi.mock("@/lib/db/booking-parties", () => ({
  useBookingParty: (id: unknown) => {
    state.partyIds.push(id);
    return {
      party: id ? state.party : null,
      data: state.party ? new Map([[id, state.party]]) : undefined,
      isLoading: !!id && state.partyLoading,
      isError: !!id && state.partyFailed,
      refetch: state.partyRefetch,
    };
  },
}));
vi.mock("@/lib/db/payment-queries", () => ({
  useBookingPayment: () => ({ data: null, isLoading: false, isError: false, refetch: vi.fn() }),
  useLatestRejectedReceiptAt: () => ({ data: null }),
}));
vi.mock("@/lib/db/cancellation-queries", () => ({
  useBookingCancellation: () => ({ data: null }),
  useCancelBooking: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/online/useOnlineCancellationPolicy", () => ({
  useOnlineCancellationPolicySummary: () => ({ summary: "" }),
}));
vi.mock("@/lib/online/useOnlinePaymentDeadlineSettings", () => ({
  useOnlinePaymentDeadlineSettings: () => null,
}));
vi.mock("@/lib/online/onlineLessonDetailUx", async (original) => ({
  ...(await original<typeof import("@/lib/online/onlineLessonDetailUx")>()),
  onlineLessonDetailGuidance: () => null,
}));
vi.mock("@/hooks/usePaymobReturnPaymentPoll", () => ({
  usePaymobReturnPaymentPoll: () => ({ polling: false }),
}));
vi.mock("@/hooks/useNowTick", () => ({ useNowTick: () => 0 }));
vi.mock("@/components/famio/ui", () => ({
  PrimaryButton: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  StatusPill: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  CancelBookingDialog: () => null,
}));
vi.mock("@/components/provider/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("@/components/online/OnlineWebLessonPaymentPanel", () => ({
  OnlineWebLessonPaymentPanel: () => null,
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
vi.mock("@/lib/db/settings-queries", () => ({
  useBookingCancellationFee: () => ({ data: null, isSuccess: true, isLoading: false, isError: false }),
  useBookingExpirySettings: () => ({ data: undefined }),
}));
vi.mock("@/components/provider/BookingRequestActions", () => ({
  BookingRequestActions: () => <button data-testid="online-lesson-accept">accept</button>,
}));
vi.mock("@/components/online/OnlineWebPushOffer", () => ({ OnlineWebPushOffer: () => null }));
vi.mock("@/components/famio/RescheduleSection", () => ({ RescheduleSection: () => null }));
vi.mock("@/components/provider/ProviderRescheduleSection", () => ({
  ProviderRescheduleSection: () => null,
}));
vi.mock("@/components/famio/BookingChatPanel", () => ({
  BookingChatPanel: (props: { bookingId: string; status: string; viewer: string }) => (
    <div data-testid="chat" data-booking={props.bookingId} data-status={props.status} data-viewer={props.viewer} />
  ),
}));

beforeAll(async () => {
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
beforeEach(() => {
  Object.assign(state, {
    userId: "tutor",
    status: "confirmed",
    mode: "online",
    userError: null,
    party: null,
    partyLoading: false,
    partyFailed: false,
    partyIds: [],
    startOffsetMs: 86_400_000,
    endOffsetMs: 90_000_000,
  });
});
afterEach(cleanup);

async function openPage(opts?: { chat?: boolean; report?: boolean }) {
  const chat = opts?.chat !== false;
  window.location.hash = chat ? "#chat" : "";
  const { Route } = await import("../online.lessons.$bookingId.index");
  const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
  if (chat) await screen.findByTestId("chat");
  if (opts?.report) {
    fireEvent.click(screen.getByRole("button", { name: "الإبلاغ عن مشكلة" }));
    await screen.findByTestId("issue-report");
  }
}

describe("online lesson page", () => {
  it.each([
    ["tutor", "provider"],
    ["customer", "customer"],
  ])("shows the booking chat to the %s with the booking's status", async (userId, viewer) => {
    state.userId = userId;
    state.status = "completed";
    await openPage();
    const chat = await screen.findByTestId("chat");
    expect(chat.dataset).toMatchObject({ booking: BOOKING, status: "completed", viewer });
  });

  it("does not show the chat to anyone else", async () => {
    state.userId = "stranger";
    await openPage({ chat: false });
    await screen.findByText(ar.common.pageNotFound);
    expect(screen.queryByTestId("chat")).toBeNull();
  });

  it("shows the tutor the customer's name from the party lookup, not «عميل»", async () => {
    state.party = { other_name: "منى أحمد" };
    await openPage();
    expect(await screen.findByText("منى أحمد")).toBeTruthy();
    expect(screen.queryByText(ar.pro.common.customer)).toBeNull();
  });

  it("does not flash «عميل» while the name loads, and falls back to it only when there is none", async () => {
    state.partyLoading = true;
    await openPage();
    await screen.findByTestId("chat");
    expect(screen.queryByText(ar.pro.common.customer)).toBeNull();
    cleanup();
    state.partyLoading = false;
    await openPage();
    expect(await screen.findByText(ar.pro.common.customer)).toBeTruthy();
  });

  it("looks the other party up for the tutor only", async () => {
    state.userId = "customer";
    await openPage();
    await waitFor(() => expect(screen.getByTestId("chat")).toBeTruthy());
    expect(state.partyIds.every((id) => id == null)).toBe(true);
  });

  it("opens the chat from a #chat link like a notification", async () => {
    state.status = "confirmed";
    state.userId = "customer";
    window.location.hash = "#chat";
    const { Route } = await import("../online.lessons.$bookingId.index");
    const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Page />
      </QueryClientProvider>,
    );
    expect((await screen.findByTestId("chat")).dataset.booking).toBe(BOOKING);
  });

  it("offers a retry when the name could not be loaded, and keeps a loaded name after a failed refresh", async () => {
    state.partyFailed = true;
    await openPage();
    fireEvent.click(await screen.findByRole("button", { name: ar.common.retry }));
    expect(state.partyRefetch).toHaveBeenCalled();
    cleanup();
    state.party = { other_name: "منى أحمد" };
    await openPage();
    expect(await screen.findByText("منى أحمد")).toBeTruthy();
    expect(screen.queryByRole("button", { name: ar.common.retry })).toBeNull();
  });
});

describe("an at-home booking opened from the bell or an email", () => {
  it.each([
    ["customer", `/booking/${BOOKING}`],
    ["tutor", `/pro/booking/${BOOKING}`],
  ])("sends the %s to their own page, only once we know who they are", async (userId, target) => {
    Object.assign(state, { userId, mode: "in_person" });
    await openPage({ chat: false });
    expect(screen.queryByTestId("redirect")).toBeNull();
    expect((await screen.findByTestId("redirect")).textContent).toBe(target);
  });

  it.each([
    ["the sign-in check failed", { userId: "customer", userError: { message: "down", status: 400 } }],
    ["nobody is signed in", { userId: "" }],
  ])("offers another try and never redirects when %s", async (_, over) => {
    Object.assign(state, { mode: "in_person", ...over });
    await openPage({ chat: false });
    const retry = await screen.findByRole("button", { name: ar.common.tryAgain });
    expect(screen.queryByTestId("redirect")).toBeNull();
    Object.assign(state, { userId: "customer", userError: null });
    fireEvent.click(retry);
    expect((await screen.findByTestId("redirect")).textContent).toBe(`/booking/${BOOKING}`);
  });
});
