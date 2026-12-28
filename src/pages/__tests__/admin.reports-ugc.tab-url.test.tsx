import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";

const { searchTab } = vi.hoisted(() => ({ searchTab: { current: "reports" as string } }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({ tab: searchTab.current }) }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/admin/AdminNavigation", () => ({
  AdminLink: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const empty: never[] = [];
  const query = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      in: () => q,
      order: () => q,
      limit: async () => ({
        data: table === "provider_incidents" ? empty : empty,
        error: null,
      }),
    };
    return q;
  };
  return {
    supabase: {
      rpc: vi.fn(async (name: string) => ({
        data: name === "admin_list_chat_blocks" ? [] : "id",
        error: null,
      })),
      from: query,
    },
  };
});

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });
const { AdminReportsUgc } = await import("../admin.reports-ugc");

afterEach(cleanup);

it("opens the provider cases tab from ?tab=incidents", async () => {
  searchTab.current = "incidents";
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AdminReportsUgc />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByText(en.admin.reportsUgc.noIncidents)).toBeTruthy(),
  );
});

it("falls back to the first tab when ?tab is unknown", async () => {
  searchTab.current = "not-a-tab";
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AdminReportsUgc />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByText(en.admin.reportsUgc.noOpen)).toBeTruthy());
});