/** Customer /booking/:id — babysitting answers appear once under children details only. */
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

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

const bookingRow = {
  id: "b1",
  status: "confirmed",
  service_mode: "in_person",
  customer_id: "customer",
  provider_id: "p1",
  start_at: "2026-12-20T08:00:00Z",
  end_at: "2026-12-20T10:00:00Z",
  created_at: "2026-12-19T08:00:00Z",
  total: 300,
  child_count: 1,
  supervision_mode: "cameras",
  babysitting_details: {
    tasks: ["play"],
    home_presence: "alone",
    pets: ["none"],
    children: [{ position: 1, age_group: "infant", special_needs: false }],
  },
  location: { formatted_address: "القاهرة" },
  service: { id: "s1", name_ar: "جليسة", category: { slug: "babysitting" } },
  children: [],
};

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let one = false;
    const chain: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_, key) => {
          if (key === "then") {
            const data = one ? (table === "bookings" ? bookingRow : null) : [];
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
      rpc: async () => ({ data: null, error: null }),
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

describe("BookingDetail babysitting summary", () => {
  it("lists each short summary label only under children details", async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <BookingDetailContent bookingId="b1" />
      </QueryClientProvider>,
    );
    await screen.findByTestId("pro-babysitting-details");
    const summaryHeading = screen.getByRole("heading", { name: ar.customerDetail.summary });
    expect(summaryHeading).toBeTruthy();
    expect(screen.queryByText(`${ar.babysittingBooking.summaryHome}:`)).toBeNull();
    expect(screen.getAllByText(ar.babysittingBooking.summaryTasks)).toHaveLength(1);
    expect(screen.getAllByText(ar.babysittingBooking.summaryHome)).toHaveLength(1);
    expect(screen.getAllByText(ar.babysittingBooking.summaryPets)).toHaveLength(1);
    expect(screen.getAllByText(ar.babysittingBooking.supervisionCamerasLine)).toHaveLength(1);
  });
});