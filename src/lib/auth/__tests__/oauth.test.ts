// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const signInWithOAuth = vi.hoisted(() => vi.fn(async () => ({ data: {}, error: null })));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithOAuth } },
}));

import {
  contactPhoneErrorKey,
  enabledWebOAuthProviders,
  mobileOAuthRedirectUrl,
  oauthRedirectUrl,
  parseOAuthProviders,
  resolvePostOAuthNavigationTarget,
  signInWithOAuthProvider,
} from "../oauth";
import { oauthErrorInUrl } from "@/routes/auth.callback";

describe("OAuth providers", () => {
  it("parses a comma-separated provider list", () => {
    expect(parseOAuthProviders("")).toEqual([]);
    expect(parseOAuthProviders("google, apple")).toEqual(["google", "apple"]);
    expect(parseOAuthProviders("google,unknown,apple,google,facebook")).toEqual([
      "google",
      "apple",
      "facebook",
    ]);
    expect(parseOAuthProviders("facebook,google,facebook")).toEqual(["facebook", "google"]);
  });

  it("returns users to the app's own callback route", async () => {
    expect(oauthRedirectUrl("https://famy-chi.vercel.app")).toBe(
      "https://famy-chi.vercel.app/auth/callback",
    );
    expect(mobileOAuthRedirectUrl("famy")).toBe("famy://auth/callback");
    await signInWithOAuthProvider("google");
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    await signInWithOAuthProvider("apple");
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "apple",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    await signInWithOAuthProvider("facebook");
    expect(signInWithOAuth).toHaveBeenLastCalledWith({
      provider: "facebook",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { scope: "email,public_profile" },
      },
    });
  });

  it("routes incomplete OAuth profiles to setup", () => {
    expect(
      resolvePostOAuthNavigationTarget({
        profilePhone: null,
        profileFullName: "Sam",
        landingPath: "/home",
      }),
    ).toBe("/auth/phone");
    expect(
      resolvePostOAuthNavigationTarget({
        profilePhone: "+201012345678",
        profileFullName: "Sam",
        profilePhoneVerified: true,
        landingPath: "/home",
      }),
    ).toBe("/home");
    expect(
      resolvePostOAuthNavigationTarget({
        profilePhone: "+201012345678",
        profileFullName: "Sam",
        profilePhoneVerified: false,
        landingPath: "/home",
      }),
    ).toBe("/auth/phone");
  });

  it("defaults web providers to none when unset", () => {
    expect(enabledWebOAuthProviders()).toEqual([]);
  });

  it("detects a provider error in the query or the hash", () => {
    expect(oauthErrorInUrl("https://x.test/auth/callback?error=access_denied")).toBe(true);
    expect(oauthErrorInUrl("https://x.test/auth/callback#error=server_error")).toBe(true);
    expect(oauthErrorInUrl("https://x.test/auth/callback#access_token=abc")).toBe(false);
  });

  it("maps contact phone RPC errors to messages", () => {
    expect(contactPhoneErrorKey("PHONE_TAKEN")).toBe("oauth.phoneTaken");
    expect(contactPhoneErrorKey("INVALID_PHONE")).toBe("oauth.phoneInvalid");
    expect(contactPhoneErrorKey("anything else")).toBe("oauth.phoneSaveFailed");
    expect(contactPhoneErrorKey(undefined)).toBe("oauth.phoneSaveFailed");
  });
});
