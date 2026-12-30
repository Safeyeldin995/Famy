import { router } from "expo-router";
import { clearMobileAuthCookies } from "@/lib/auth/mobileAuthCookies";
import { signOutNativeFirebaseAuth } from "@/lib/auth/firebasePhone";
import { supabase } from "@/lib/supabase";

const ACCOUNT_DELETED_NOTICE_KEY = "auth.accountDeleted";

let pendingLoginNoticeKey: string | null = null;
let pendingLoginNoticeLiteral: string | null = null;
let handlingBanned: Promise<void> | null = null;

/** One-time notice for the next login / forgot-password screen (e.g. an expired code, issue 796). */
export function setPendingLoginNoticeKey(key: string): void {
  pendingLoginNoticeKey = key;
  pendingLoginNoticeLiteral = null;
}

/** Full send-failure copy when a flow returns to login (e.g. abandoned OTP resend). */
export function setPendingLoginNoticeLiteral(text: string): void {
  pendingLoginNoticeLiteral = text;
  pendingLoginNoticeKey = null;
}

export type PendingLoginNotice =
  | { kind: "literal"; text: string }
  | { kind: "key"; key: string };

/** Returns the pending one-time notice and clears both storage slots. */
export function consumePendingLoginNotice(): PendingLoginNotice | null {
  const literal = pendingLoginNoticeLiteral;
  const key = pendingLoginNoticeKey;
  pendingLoginNoticeLiteral = null;
  pendingLoginNoticeKey = null;
  if (literal) return { kind: "literal", text: literal };
  if (key) return { kind: "key", key };
  return null;
}

/** How login and forgot-password turn a consumed notice into banner text. */
export function pendingLoginNoticeMessage(
  notice: PendingLoginNotice | null,
  t: (key: string) => string,
): string | null {
  if (!notice) return null;
  return notice.kind === "literal" ? notice.text : t(notice.key);
}

export function isUserBannedAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown; error_description?: unknown };
  if (record.code === "user_banned") return true;
  const message = typeof record.message === "string" ? record.message : "";
  if (message.includes("user_banned")) return true;
  const description = typeof record.error_description === "string" ? record.error_description : "";
  return description.includes("user_banned");
}

/** Clears local auth state and routes to login with a one-time deleted-account notice. */
export function handleUserBannedSession(): Promise<void> {
  if (handlingBanned) return handlingBanned;
  handlingBanned = (async () => {
    setPendingLoginNoticeKey(ACCOUNT_DELETED_NOTICE_KEY);
    await clearMobileAuthCookies();
    try {
      await signOutNativeFirebaseAuth();
    } catch {
      // ignore: Firebase may not be initialized
    }
    await supabase.auth.signOut({ scope: "local" });
    router.replace("/login");
  })().finally(() => {
    handlingBanned = null;
  });
  return handlingBanned;
}
