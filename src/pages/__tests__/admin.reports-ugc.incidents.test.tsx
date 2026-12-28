import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";

const { rpc, incidents, statusFilter, tabState, rerenderUgc } = vi.hoisted(() => ({
  rpc: vi.fn(async (name: string) => ({
    data: name === "admin_list_chat_blocks" ? [] : "id",
    error: null,
  })),
  statusFilter: vi.fn(),
  tabState: { current: undefined as string | undefined },
  rerenderUgc: { fn: () => {} },
  incidents: [
    {
      id: "case-1",
      provider_id: "provider-1",
      booking_id: null,
      kind: "safety",
      severity: "high",
      description: "Case details",
      created_at: "2026-12-20T10:00:00Z",
      provider: { profile: { full_name: "Provider name" } },
    },
  ],
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({ tab: tabState.current }) }),
  useNavigate: () => (opts: { search?: { tab?: string } }) => {
    if (opts.search?.tab) {
      tabState.current = opts.search.tab;
      rerenderUgc.fn();
    }
  },
}));
vi.mock("@/components/admin/AdminNavigation", () => ({
  AdminLink: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      in: (...args: unknown[]) => (statusFilter(...args), q),
      order: () => q,
      limit: async () => ({ data: table === "provider_incidents" ? incidents : [], error: null }),
    };
    return q;
  };
  return { supabase: { rpc, from: query } };
});

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });
const { AdminReportsUgc } = await import("../admin.reports-ugc");

afterEach(cleanup);

function mountUgc() {
  const client = new QueryClient();
  const tree = (
    <QueryClientProvider client={client}>
      <AdminReportsUgc />
    </QueryClientProvider>
  );
  const view = render(tree);
  rerenderUgc.fn = () => view.rerender(tree);
  return { view, client };
}

it("lists open provider cases and closes one with a note", async () => {
  tabState.current = undefined;
  const { client } = mountUgc();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  fireEvent.click(await screen.findByRole("button", { name: /Provider cases/ }));
  expect((await screen.findAllByText("Case details")).length).toBeGreaterThan(0);
  expect(statusFilter).toHaveBeenCalledWith("status", ["open", "investigating"]);

  fireEvent.click(screen.getAllByRole("button", { name: "Close with no action" })[0]!);
  fireEvent.change(await screen.findByRole("textbox"), {
    target: { value: "Checked with both sides" },
  });
  fireEvent.click(screen.getByRole("button", { name: en.common.confirm }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("admin_close_provider_incident", {
      p_incident_id: "case-1",
      p_status: "dismissed",
      p_admin_notes: "Checked with both sides",
    }),
  );
  await waitFor(() =>
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin", "work-queue"] }),
  );
});
