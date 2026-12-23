import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const state = vi.hoisted(() => ({
  conversation: { data: "c1" as string | null | undefined, isError: false },
  rows: [] as Record<string, unknown>[],
  refetch: vi.fn(),
}));

vi.mock("@/components/famio/ui", () => ({
  Card: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
    <div {...rest}>{children}</div>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null }, error: null }) } },
}));
vi.mock("@/lib/db/messaging", async (original) => ({
  ...(await original<typeof import("@/lib/db/messaging")>()),
  useConversationByBooking: () => ({ ...state.conversation, refetch: state.refetch }),
  useMessages: () => ({ data: state.rows, isLoading: false, isError: false }),
  useSendMessage: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkBookingMessagesRead: () => ({ mutate: vi.fn() }),
}));

const scrollIntoView = vi.fn();
beforeAll(async () => {
  Element.prototype.scrollTo = vi.fn() as never;
  Element.prototype.scrollIntoView = scrollIntoView;
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
beforeEach(() => {
  state.conversation = { data: "c1", isError: false };
  state.rows = [];
  window.location.hash = "";
  scrollIntoView.mockClear();
});
afterEach(cleanup);

async function panel(status = "confirmed") {
  const { BookingChatPanel } = await import("../BookingChatPanel");
  return render(<BookingChatPanel bookingId="b1" status={status} viewer="provider" />);
}

describe("BookingChatPanel", () => {
  it("offers no composer when the chat was hidden (one side blocked the other)", async () => {
    state.conversation = { data: null, isError: false };
    await panel();
    expect(screen.getByText("المحادثة غير متاحة لهذا الحجز")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("لا توجد رسائل بعد")).toBeNull();
  });

  it("offers a retry when the chat could not be loaded", async () => {
    state.conversation = { data: undefined, isError: true };
    await panel();
    fireEvent.click(screen.getByRole("button", { name: ar.bookingChat.retry }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it("does not print raw English for an unknown system key", async () => {
    state.rows = [
      { id: "m1", message_type: "system", system_key: "brand_new_event", body: "Something new.", sender_id: null, sender_role: "system", created_at: "2026-12-20T10:00:00Z" },
    ];
    await panel();
    expect(screen.getByText("تحديث على الحجز")).toBeTruthy();
    expect(screen.queryByText("Something new.")).toBeNull();
  });

  it("scrolls to the chat only when the link asks for it (#chat)", async () => {
    await panel();
    expect(scrollIntoView).not.toHaveBeenCalled();
    cleanup();
    window.location.hash = "#chat";
    const { container } = await panel();
    expect(container.querySelector("#chat")).not.toBeNull();
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
