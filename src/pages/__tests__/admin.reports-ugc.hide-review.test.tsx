import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";

const rpc = vi.fn();
const reports = [
  {
    id: "report-1",
    subject_type: "review",
    reason: "inappropriate",
    detail: "offensive",
    message_id: null,
    conversation_id: null,
    review_id: "review-1",
    booking_id: null,
    reporter_role: "customer",
    reported_by: "cust-1",
    created_at: "2026-12-20T10:00:00Z",
  },
];

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}));
vi.mock("@/components/admin/AdminNavigation", () => ({
  AdminLink: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: async () => ({ data: table === "ugc_reports" ? reports : [], error: null }),
      maybeSingle: async () => ({
        data: { comment: "bad", rating: 2, provider_id: "prov-1" },
        error: null,
      }),
    };
    return q;
  };
  return { supabase: { rpc, from: query } };
});

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });
const { AdminReportsUgc } = await import("../admin.reports-ugc");

afterEach(cleanup);

it("hides a review and resolves its report with the same note", async () => {
  rpc.mockImplementation(async (name: string) => ({ data: null, error: null }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AdminReportsUgc />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: en.admin.reportsUgc.hideReview }));
  fireEvent.change(await screen.findByRole("textbox"), {
    target: { value: "Violates policy" },
  });
  fireEvent.click(screen.getByRole("button", { name: en.common.confirm }));
  await waitFor(() =>
    expect(rpc.mock.calls.filter((c) => c[0] === "admin_hide_ugc_review")).toHaveLength(1),
  );
  const resolve = rpc.mock.calls.find((c) => c[0] === "admin_resolve_ugc_report");
  expect(resolve).toBeTruthy();
  expect(resolve?.[1]).toMatchObject({
    p_report_id: "report-1",
    p_status: "resolved",
    p_admin_notes: "Violates policy",
  });
});
