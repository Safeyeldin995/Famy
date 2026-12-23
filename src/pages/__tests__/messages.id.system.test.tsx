import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const messages = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
  getRouteApi: () => ({ useParams: () => ({ id: "c1" }) }),
}));
vi.mock("@/components/famio/ui", () => ({
  PhoneFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  EmptyState: () => null,
}));
vi.mock("@/components/famio/CustomerPageHeader", () => ({ CustomerPageHeader: () => null }));
vi.mock("@/components/famio/QueryError", () => ({ QueryError: () => null }));
vi.mock("@/components/provider/ProfileAvatar", () => ({
  ProfileAvatar: () => <span data-testid="avatar" />,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: async () => ({ data: { user: { id: "me" } } }) } },
}));
vi.mock("@/lib/db/messaging", async (original) => ({
  ...(await original<typeof import("@/lib/db/messaging")>()),
  useConversation: () => ({ data: { other: { full_name: "سارة" }, booking_status: "confirmed" } }),
  useMessages: () => ({ data: messages.rows }),
  useSendMessage: () => ({ mutate: vi.fn(), isPending: false }),
}));

beforeAll(async () => {
  Element.prototype.scrollTo = vi.fn() as never;
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
afterEach(cleanup);

const system = (system_key: string, body: string) => ({
  id: system_key,
  sender_id: null,
  sender_role: "system",
  message_type: "system",
  system_key,
  body,
  created_at: "2026-12-20T10:00:00Z",
});

describe("/messages/$id system messages", () => {
  it("shows a system message in Arabic by its key, as a notice and not as the other person", async () => {
    messages.rows = [system("booking_confirmed", "Booking confirmed.")];
    const { ChatContent } = await import("@/pages/messages.id");
    render(<ChatContent conversationId="c1" />);
    expect(screen.getByText("تم تأكيد الحجز")).toBeTruthy();
    expect(screen.queryByText("Booking confirmed.")).toBeNull();
    expect(screen.queryByTestId("avatar")).toBeNull();
  });

  it("does not print the raw English text for a key it does not know", async () => {
    messages.rows = [system("brand_new_event", "Something new happened.")];
    const { ChatContent } = await import("@/pages/messages.id");
    render(<ChatContent conversationId="c1" />);
    expect(screen.getByText("تحديث على الحجز")).toBeTruthy();
    expect(screen.queryByText("Something new happened.")).toBeNull();
  });

  it("lets a keyboard user reach and scroll the messages, by name", async () => {
    messages.rows = [system("booking_confirmed", "Booking confirmed.")];
    const { ChatContent } = await import("@/pages/messages.id");
    render(<ChatContent conversationId="c1" />);
    expect(screen.getByRole("log", { name: ar.bookingChat.title }).tabIndex).toBe(0);
  });
});
