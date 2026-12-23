import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { QueryError } from "@/components/famio/QueryError";
import { useAccountState, type AccountState } from "@/lib/auth/accountRole";
import { useConversationBooking } from "@/lib/db/messaging";
import { isLessonId } from "@/lib/online/lessonId";
import { readFailed } from "@/lib/query/readPolicy";
import {
  useCustomerPageRedirect,
  useProviderOnlyCustomerRedirect,
} from "@/lib/auth/providerOnlyCustomerGuard";
import {
  conversationIdFromPath,
  isCustomerBrowseWebPath,
  isCustomerSignedInWebPath,
  isOnlineCustomerWebPath,
} from "./webSurface";

function Guarded({ children }: { children: ReactNode }) {
  const { blocking } = useProviderOnlyCustomerRedirect();
  return blocking ? null : <>{children}</>;
}

function BrowseGuarded({ children }: { children: ReactNode }) {
  const { redirecting } = useProviderOnlyCustomerRedirect();
  return redirecting ? null : <>{children}</>;
}

/**
 * Chat notifications and emails link to /messages/<conversation> for both sides. A
 * provider's chat lives on the booking page, so the link opens it there.
 */
function ProviderChatRedirect({ conversationId }: { conversationId: string }) {
  const bookingQ = useConversationBooking(conversationId);
  const nav = useNavigate();
  // An earlier «no chat» counts only once it was checked again.
  const booking =
    bookingQ.data ?? (readFailed(bookingQ) || bookingQ.isFetching ? undefined : bookingQ.data);

  useEffect(() => {
    if (booking === undefined) return;
    if (!booking) void nav({ to: "/pro", replace: true });
    else if (booking.online)
      void nav({
        to: "/online/lessons/$bookingId",
        params: { bookingId: booking.bookingId },
        search: { paymob_return: undefined },
        hash: "chat",
        replace: true,
      });
    else
      void nav({
        to: "/pro/booking/$id",
        params: { id: booking.bookingId },
        hash: "chat",
        replace: true,
      });
  }, [booking, nav]);

  return readFailed(bookingQ) ? <QueryError onRetry={() => void bookingQ.refetch()} /> : null;
}

/**
 * A chat link: one account state decides everything. Each useAccountState runs its
 * own role lookup, so a second one could answer first and send a provider to /pro.
 */
function ChatGuarded({ conversationId, children }: { conversationId: string; children: ReactNode }) {
  const { state } = useAccountState();
  if (state === "provider") return <ProviderChatRedirect conversationId={conversationId} />;
  return <ChatForState state={state}>{children}</ChatForState>;
}

function ChatForState({ state, children }: { state: AccountState; children: ReactNode }) {
  const { blocking } = useCustomerPageRedirect(state);
  return blocking ? null : <>{children}</>;
}

/**
 * Customer pages on the website (booking, the account pages, family members,
 * addresses, the wallet, the online lessons...): admin accounts go to /admin and
 * provider accounts to /pro (one account, one role), or to their chat for a chat link.
 */
export function CustomerAreaRoleGuard({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const conversationId = conversationIdFromPath(pathname);
  if (isLessonId(conversationId ?? undefined)) {
    return <ChatGuarded conversationId={conversationId!}>{children}</ChatGuarded>;
  }
  if (isCustomerSignedInWebPath(pathname) || isOnlineCustomerWebPath(pathname)) {
    return <Guarded>{children}</Guarded>;
  }
  if (isCustomerBrowseWebPath(pathname)) return <BrowseGuarded>{children}</BrowseGuarded>;
  return <>{children}</>;
}
