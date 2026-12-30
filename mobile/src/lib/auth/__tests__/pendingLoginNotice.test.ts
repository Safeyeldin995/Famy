import { describe, expect, it, vi } from "vitest";

vi.mock("react-native-url-polyfill/auto", () => ({}));
vi.mock("expo-router", () => ({ router: { replace: vi.fn() } }));
vi.mock("@/lib/auth/mobileAuthCookies", () => ({ clearMobileAuthCookies: vi.fn() }));
vi.mock("@/lib/auth/firebasePhone", () => ({ signOutNativeFirebaseAuth: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import {
  consumePendingLoginNotice,
  handleUserBannedSession,
  pendingLoginNoticeMessage,
  setPendingLoginNoticeKey,
  setPendingLoginNoticeLiteral,
} from "@/lib/auth/bannedAccountSession";

const t = (key: string) => `tr:${key}`;

describe("pending login notices", () => {
  it("returns literal reset-send copy for forgot-password the same way as login", () => {
    setPendingLoginNoticeLiteral("We can't send a code to this number right now.");
    const msg = pendingLoginNoticeMessage(consumePendingLoginNotice(), t);
    expect(msg).toBe("We can't send a code to this number right now.");
    expect(consumePendingLoginNotice()).toBeNull();
  });

  it("returns a key notice when no literal is stored", () => {
    setPendingLoginNoticeKey("auth.sessionExpired");
    expect(pendingLoginNoticeMessage(consumePendingLoginNotice(), t)).toBe(
      "tr:auth.sessionExpired",
    );
  });

  it("clears both slots when consuming and prefers literal when both were set", () => {
    setPendingLoginNoticeKey("auth.sessionExpired");
    setPendingLoginNoticeLiteral("literal wins");
    expect(pendingLoginNoticeMessage(consumePendingLoginNotice(), t)).toBe("literal wins");
    expect(consumePendingLoginNotice()).toBeNull();
  });

  it("shows deleted-account key after banned handling clears a stale literal", async () => {
    setPendingLoginNoticeLiteral("stale refused-number copy from reset OTP");
    await handleUserBannedSession();
    expect(pendingLoginNoticeMessage(consumePendingLoginNotice(), t)).toBe(
      "tr:auth.accountDeleted",
    );
  });
});