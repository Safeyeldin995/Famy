import { readFailed } from "@/lib/query/readPolicy";
import { formatTime } from "@/lib/format";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Send, ShieldCheck, Lock, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/famio/ui";
import { MessageLog } from "@/components/famio/MessageLog";
import {
  useConversationByBooking,
  useMessages,
  useSendMessage,
  useMarkBookingMessagesRead,
  resolveChatViewerUserId,
  chatPhaseForStatus,
  CONTACT_BLOCKED_MESSAGE,
  containsContactInfo,
  containsAbusiveLanguage,
  type BookingMessage,
} from "@/lib/db/messaging";
import { systemMessageText } from "@/lib/chat/systemMessage";
import { useChatHashScroll } from "@/components/famio/useChatHashScroll";

type Viewer = "customer" | "provider" | "admin";

function timeOf(iso: string) {
  return formatTime(new Date(iso), undefined);
}

function actorLabel(t: ReturnType<typeof useTranslation>["t"], viewer: Viewer, role: BookingMessage["sender_role"]) {
  if (role === "system") return t("bookingChat.actor.system", "Famy");
  if (role === viewer) return t("bookingChat.actor.you", "You");
  if (role === "customer") return t("bookingChat.actor.customer", "Customer");
  if (role === "provider") return t("bookingChat.actor.provider", "Provider");
  return t("bookingChat.actor.support", "Famy Support");
}

/**
 * Booking-scoped chat, embedded directly in customer/provider/admin booking
 * details. One instance per booking status phase — the phase itself (and
 * therefore whether a composer renders at all) is derived the same way the
 * database derives it (chatPhaseForStatus), so the UI never offers an
 * action the server would reject; the server (trg_messages_validate) is
 * still the actual authority.
 */
export function BookingChatPanel({ bookingId, status, viewer, compactUnavailable = false }: { bookingId: string; status: string | undefined; viewer: Viewer; compactUnavailable?: boolean }) {
  const { t } = useTranslation();
  const convQ = useConversationByBooking(bookingId, status);
  const conversationId = convQ.data ?? undefined;
  const msgsQ = useMessages(conversationId);
  const send = useSendMessage(conversationId);
  const markRead = useMarkBookingMessagesRead();
  const [text, setText] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useChatHashScroll(panelRef);

  const phase = chatPhaseForStatus(status);
  const canSend = viewer === "admin" ? phase === "disputed" : phase === "writable";

  useEffect(() => {
    let active = true;
    void resolveChatViewerUserId(
      () => supabase.auth.getSession(),
      () => active,
    )
      .then((userId) => {
        if (userId !== undefined) setMeId(userId);
      })
      .catch((error) => {
        if (active) console.error("[BookingChatPanel] Failed to resolve viewer identity", error);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgsQ.data]);

  useEffect(() => {
    if (bookingId && (msgsQ.data?.length ?? 0) > 0) markRead.mutate(bookingId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, msgsQ.data?.length]);

  if (phase === "unavailable") {
    if (viewer === "admin") return null;
    if (compactUnavailable) return <p className="text-pro-12 text-muted-foreground">{t("bookingChat.unavailableTitle", "Chat becomes available after confirmation")}</p>;
    return (
      <Card className="mt-4 p-5 text-center">
        <Lock className="mx-auto h-5 w-5 text-muted-foreground" />
        <p className="mt-2 text-sm font-semibold text-muted-foreground">{t("bookingChat.unavailableTitle", "Chat becomes available after confirmation")}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("bookingChat.unavailableBody", "Once your provider confirms this booking, you'll be able to message each other here.")}</p>
      </Card>
    );
  }

  // No readable conversation although the booking is past `pending`: one side blocked the
  // other (the conversation is hidden from both), or the booking ended before it was confirmed.
  // A failed check is not an answer: it falls through to the retry below.
  if (convQ.data === null && !readFailed(convQ)) {
    return (
      <Card className="mt-4 p-5 text-center">
        <Lock className="mx-auto h-5 w-5 text-muted-foreground" />
        <p className="mt-2 text-sm font-semibold text-muted-foreground">{t("bookingChat.unavailableThreadNote")}</p>
      </Card>
    );
  }

  const loadFailed = readFailed(convQ) || readFailed(msgsQ);
  const handleSend = () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setWarning(t("bookingChat.validationEmpty", "Message can't be empty."));
      return;
    }
    if (containsContactInfo(trimmed)) {
      setWarning(t("bookingChat.contactBlocked", CONTACT_BLOCKED_MESSAGE));
      return;
    }
    if (containsAbusiveLanguage(trimmed)) {
      setWarning(t("ugc.abusiveText"));
      return;
    }
    if (!conversationId) {
      void convQ.refetch();
      setWarning(t("bookingChat.sendFailed", "Couldn't send. Please try again."));
      return;
    }
    send.mutate(trimmed, {
      onSuccess: () => { setText(""); setWarning(null); },
      onError: (e: any) => {
        const msg = String(e?.message ?? "");
        if (e?.message === "contact_masked") setWarning(t("bookingChat.contactBlocked", CONTACT_BLOCKED_MESSAGE));
        else if (e?.message === "abusive_language") setWarning(t("ugc.abusiveText"));
        else if (msg.includes("user_blocked")) setWarning(t("ugc.blockedThreadNote"));
        else if (msg.includes("chat_closed")) setWarning(t("bookingChat.closedThreadNote"));
        else setWarning(t("bookingChat.sendFailed", "Couldn't send. Please try again."));
      },
    });
  };

  const messages = msgsQ.data ?? [];

  return (
    <div ref={panelRef} id="chat" className="scroll-mb-24 scroll-mt-20">
    <Card className="mt-4 flex flex-col p-0">
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <ShieldCheck className="h-4 w-4 text-success" />
        <span className="text-xs font-bold text-muted-foreground">{t("bookingChat.title", "Booking chat")}</span>
      </div>

      <MessageLog
        label={t("bookingChat.title", "Booking chat")}
        ready={!convQ.isLoading && !msgsQ.isLoading && !loadFailed}
        scrollRef={scrollRef}
        className="max-h-80 min-h-[8rem] flex-1 space-y-2 px-3 py-3"
      >
        {convQ.isLoading || msgsQ.isLoading ? (
          <div className="space-y-2">
            <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-surface-2" />
            <div className="ms-auto h-10 w-2/3 animate-pulse rounded-2xl bg-surface-2" />
          </div>
        ) : loadFailed ? (
          <div className="py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("bookingChat.loadFailed", "Couldn't load messages.")}</p>
            <button onClick={() => void (readFailed(convQ) ? convQ.refetch() : msgsQ.refetch())} className="mt-2 text-xs font-bold text-brand-text">{t("bookingChat.retry", "Retry")}</button>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("bookingChat.emptyTitle", "No messages yet")}</p>
          </div>
        ) : (
          messages.map((m) => {
            if (m.message_type === "system") {
              return (
                <div key={m.id} className="flex justify-center py-1">
                  <span className="rounded-full bg-surface-2 px-3 py-1 text-pro-12 font-medium text-muted-foreground">
                    {systemMessageText(t, m.system_key)}
                  </span>
                </div>
              );
            }
            const mine = m.sender_id === meId;
            return (
              <div key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                <span className="mb-0.5 px-1 text-pro-12 font-semibold text-muted-foreground">{actorLabel(t, viewer, m.sender_role)}</span>
                <div className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm leading-snug ${
                  mine ? "bg-brand text-brand-foreground rounded-br-md" : "bg-surface-2 text-foreground rounded-bl-md"
                }`}>
                  <div className="whitespace-pre-wrap break-words">{m.body}</div>
                  <div className={`mt-1 text-pro-12 ${mine ? "text-white" : "text-muted-foreground"}`}>{timeOf(m.created_at)}</div>
                </div>
              </div>
            );
          })
        )}
      </MessageLog>

      {phase === "readonly" && (
        <div className="border-t border-border/60 px-4 py-3 text-center text-pro-12 font-semibold text-muted-foreground">
          {t("bookingChat.closedBody", "This conversation is closed. You can still read the full history above.")}
        </div>
      )}

      {phase === "disputed" && !canSend && (
        <div className="flex items-start gap-2 border-t border-amber-500/30 bg-amber-50 px-4 py-3 text-pro-12 font-medium text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t("bookingChat.disputedBody", "This booking is under review. Famy support can see your history and will follow up here.")}</span>
        </div>
      )}

      {canSend && (
        <div className="border-t border-border/60 p-3">
          {warning && <div className="mb-2 rounded-xl bg-amber-50 px-3 py-2 text-pro-12 font-medium text-amber-900">{warning}</div>}
          <div className="flex items-end gap-2">
            <input
              value={text}
              onChange={(e) => { setText(e.target.value); if (warning) setWarning(null); }}
              onKeyDown={(e) => e.key === "Enter" && handleSend()}
              placeholder={t("bookingChat.placeholder", "Message…")}
              maxLength={2000}
              className="h-11 min-w-0 flex-1 rounded-2xl bg-surface-2 px-3.5 text-sm outline-none placeholder:text-muted-foreground"
            />
            <button
              onClick={handleSend}
              aria-label={t("bookingChat.send", "Send")}
              disabled={!text.trim() || send.isPending}
              className="focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground shadow-soft transition-transform active:scale-95 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </Card>
    </div>
  );
}
