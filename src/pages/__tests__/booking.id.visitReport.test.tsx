/** /booking/<id>, where the visit report notification lands: the report comes before the rest. */
import type { ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const state = vi.hoisted(() => ({ status: "completed" }));

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  getRouteApi: () => ({ useParams: () => ({ id: "b1" }), useSearch: () => ({}) }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ history: {} }),
  useRouterState: () => undefined,
  useLocation: () => ({ pathname: "/booking/b1" }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock("@/components/famio/BookingChatPanel", () => ({ BookingChatPanel: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const booking = () => ({
    id: "b1",
    status: state.status,
    service_mode: "in_person",
    customer_id: "customer",
    provider_id: "p1",
    start_at: "2026-12-20T08:00:00Z",
    end_at: "2026-12-20T10:00:00Z",
    created_at: "2026-12-19T08:00:00Z",
    total: 300,
    location: null,
    elder: null,
    service: { id: "s1", name_ar: "زيارة تجريبية", category: { slug: "elderly-care" } },
  });
  // Only the booking exists; every other table answers empty.
  const from = (table: string) => {
    let one = false;
    const chain: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_, key) => {
          if (key === "then") {
            const data = one ? (table === "bookings" ? booking() : null) : [];
            return (resolve: (value: unknown) => void) => resolve({ data, error: null });
          }
          return () => {
            if (key === "maybeSingle" || key === "single") one = true;
            return chain;
          };
        },
      },
    );
    return chain;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: () => {} };
  const user = { id: "customer" };
  return {
    supabase: {
      from,
      rpc: async (name: string) => ({
        data:
          name === "get_elder_visit_report"
            ? { id: "r1", booking_id: "b1", general_condition: "needs_doctor", notes: "ملاحظة" }
            : null,
        error: null,
      }),
      channel: () => channel,
      removeChannel: () => {},
      auth: {
        getUser: async () => ({ data: { user } }),
        getSession: async () => ({ data: { session: { user } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});

import { BookingDetailContent } from "../booking.id";

beforeAll(async () => {
  await i18next
    .createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
afterEach(cleanup);

it.each(["in_progress", "completion_requested", "completed", "disputed", "cancelled"])(
  "puts a report that needs a doctor above the booking details when %s",
  async (status) => {
    state.status = status;
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <BookingDetailContent bookingId="b1" />
      </QueryClientProvider>,
    );
    const report = await screen.findByTestId("elder-visit-report-urgent");
    const summary = screen.getByRole("heading", { name: ar.customerDetail.summary });
    expect(report.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId("elder-visit-report-section")).toHaveLength(1);
  },
);
