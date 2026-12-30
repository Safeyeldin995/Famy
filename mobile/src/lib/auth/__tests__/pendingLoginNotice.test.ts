import { describe, expect, it, vi } from "vitest";

vi.mock("react-native-url-polyfill/auto", () => ({}));
vi.mock("expo-router", () => ({ router: { replace: vi.fn() } }));
vi.mock("@/lib/auth/mobileAuthCookies", () => ({ clearMobileAuthCookies: vi.fn() }));
vi.mock("@/lib/auth/firebasePhone", () => ({ signOutNativeFirebaseAuth: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import {
  consumePendingLoginNoticeKey,
  consumePendingLoginNoticeLiteral,
  setPendingLoginNoticeKey,
  setPendingLoginNoticeLiteral,
} from "@/lib/auth/bannedAccountSession";

describe("pending login notices", () => {
  it("prefers a literal send-failure message over a notice key", () => {
    setPendingLoginNoticeKey("auth.sessionExpired");
    setPendingLoginNoticeLiteral("We can't send a code to this number right now.");
    expect(consumePendingLoginNoticeLiteral()).toBe(
      "We can't send a code to this number right now.",
    );
    expect(consumePendingLoginNoticeKey()).toBeNull();
  });

  it("clears the opposite slot when setting a notice", () => {
    setPendingLoginNoticeLiteral("first");
    setPendingLoginNoticeKey("auth.noAccount");
    expect(consumePendingLoginNoticeLiteral()).toBeNull();
    expect(consumePendingLoginNoticeKey()).toBe("auth.noAccount");
  });
});
