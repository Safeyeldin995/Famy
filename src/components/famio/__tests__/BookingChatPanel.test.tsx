import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const state = vi.hoisted(() => ({
  conversation: { data: "c1" as string | null | undefined, isError: false, isFetching: false },
  rows: [] as Record<string, unknown>[],
  messagesFailed: false,
  messagesLoading: false,
  refetch: vi.fn(),
  send: vi.fn(),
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
  useMessages: () => ({ data: state.rows, isLoading: state.messagesLoading, isError: state.messagesFailed }),
  useSendMessage: () => ({ mutate: state.send, isPending: false }),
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
  state.conversation = { data: "c1", isError: false, isFetching: false };
  state.messagesFailed = false;
  state.messagesLoading = false;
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
  it("does not send an abusive message and says why", async () => {
    await panel();
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "يا كلب" } });
    fireEvent.click(screen.getByRole("button", { name: ar.bookingChat.send }));
    expect(screen.getByText(ar.ugc.abusiveText)).toBeTruthy();
    expect(state.send).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "عندنا كلب في البيت" } });
    fireEvent.click(screen.getByRole("button", { name: ar.bookingChat.send }));
    expect(state.send).toHaveBeenCalledWith("عندنا كلب في البيت", expect.anything());
  });

  it("offers no composer when the chat was hidden (one side blocked the other)", async () => {
    state.conversation = { data: null, isError: false, isFetching: false };
    await panel();
    expect(screen.getByText("المحادثة غير متاحة لهذا الحجز")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("لا توجد رسائل بعد")).toBeNull();
  });

  it("offers a retry when the chat could not be loaded", async () => {
    state.conversation = { data: undefined, isError: true, isFetching: false };
    await panel();
    fireEvent.click(screen.getByRole("button", { name: ar.bookingChat.retry }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it("lets a keyboard user reach and scroll the messages, by name", async () => {
    await panel();
    const log = screen.getByRole("log", { name: ar.bookingChat.title });
    expect(log.tabIndex).toBe(0);
    log.focus();
    expect(document.activeElement).toBe(log);
  });

  it("announces new messages, not the history that was just loaded", async () => {
    state.messagesLoading = true;
    const { rerender } = await panel();
    const log = screen.getByRole("log");
    expect(log.getAttribute("aria-live")).toBe("off");
    const seen: Array<string | null> = [];
    const watch = new MutationObserver(() => {});
    watch.observe(log, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-live"] });
    state.messagesLoading = false;
    state.rows = [
      { id: "m1", message_type: "text", system_key: null, body: "مرحبا", sender_id: "x", sender_role: "customer", created_at: "2026-12-20T10:00:00Z" },
    ];
    const { BookingChatPanel } = await import("../BookingChatPanel");
    rerender(<BookingChatPanel bookingId="b1" status="confirmed" viewer="provider" />);
    for (const r of watch.takeRecords()) seen.push(r.type === "attributes" ? "live" : "content");
    watch.disconnect();
    // The history is in place before the list starts to announce.
    expect(seen.indexOf("content")).toBeGreaterThanOrEqual(0);
    expect(seen.indexOf("live")).toBeGreaterThan(seen.lastIndexOf("content"));
    expect(log.getAttribute("aria-live")).toBe("polite");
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

  it("keeps the chat in view while the page around it grows (<body> itself never resizes)", async () => {
    const observed = new Map<Element, () => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: () => void) {}
        observe(el: Element) {
          observed.set(el, this.callback);
        }
        disconnect() {
          observed.clear();
        }
      },
    );
    window.location.hash = "#chat";
    // styles.css gives <body> height: 100%, so only the elements inside it grow.
    const { container } = await panel();
    scrollIntoView.mockClear();
    observed.get(container)?.();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("touchstart"));
    expect(observed.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it("shows the retry, not «غير متاحة», when an earlier «no chat» could not be checked again", async () => {
    state.conversation = { data: null, isError: true, isFetching: false };
    await panel();
    expect(screen.queryByText("المحادثة غير متاحة لهذا الحجز")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: ar.bookingChat.retry }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it("keeps the note, with no composer, while a hidden chat is checked again in the background", async () => {
    state.conversation = { data: null, isError: false, isFetching: true };
    await panel();
    expect(screen.getByText("المحادثة غير متاحة لهذا الحجز")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps loaded messages on screen when a refresh of the chat or its messages fails", async () => {
    state.rows = [
      { id: "m1", message_type: "text", system_key: null, body: "أهلا", sender_id: "x", sender_role: "customer", created_at: "2026-12-20T10:00:00Z" },
    ];
    state.conversation = { data: "c1", isError: true, isFetching: false };
    state.messagesFailed = true;
    await panel();
    expect(screen.getByText("أهلا")).toBeTruthy();
    expect(screen.queryByRole("button", { name: ar.bookingChat.retry })).toBeNull();
  });
});
