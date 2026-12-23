import { describe, expect, it, vi } from "vitest";
import { mobileAppleSignInConfiguredFromEnv, showGoogleSignInOnMobile } from "../mobileAppleSignIn";
import { showMobileOAuthProvider } from "../mobileOAuthVisibility";

const platform = vi.hoisted(() => ({ OS: "ios" as "ios" | "android" }));
vi.mock("react-native", () => ({ Platform: platform }));
const setPlatform = (os: "ios" | "android") => {
  platform.OS = os;
};

describe("mobileAppleSignInConfiguredFromEnv", () => {
  it("is false until EXPO_PUBLIC_APPLE_SIGNIN_READY=1 or app extra is set", () => {
    expect(mobileAppleSignInConfiguredFromEnv({})).toBe(false);
    expect(
      mobileAppleSignInConfiguredFromEnv({ EXPO_PUBLIC_APPLE_SIGNIN_READY: "1" }),
    ).toBe(true);
    expect(mobileAppleSignInConfiguredFromEnv({ appleSignInReady: true })).toBe(true);
  });
});
describe("showGoogleSignInOnMobile (Apple 4.8)", () => {
  it("hides Google on iOS unless Sign in with Apple is shown too", () => {
    expect(showGoogleSignInOnMobile({ platform: "ios", googleEnabled: true, appleShownOnIos: false })).toBe(false);
    expect(showGoogleSignInOnMobile({ platform: "ios", googleEnabled: true, appleShownOnIos: true })).toBe(true);
  });
  it("shows Google on Android whenever it is enabled", () => {
    expect(showGoogleSignInOnMobile({ platform: "android", googleEnabled: true, appleShownOnIos: false })).toBe(true);
    expect(showGoogleSignInOnMobile({ platform: "android", googleEnabled: false, appleShownOnIos: false })).toBe(false);
  });
});

/** The rule the login screen uses. */
describe("showMobileOAuthProvider on iOS (Apple 4.8)", () => {
  const show = (provider: "google" | "facebook", enabledProviders: string, appleSignInReady: boolean) =>
    showMobileOAuthProvider({
      provider,
      enabledProviders: enabledProviders.split(",") as Array<"google" | "apple" | "facebook">,
      appleSignInReady,
    });

  it("hides Google and Facebook when Apple is not listed (today's app.json)", () => {
    setPlatform("ios");
    expect(show("google", "google", false)).toBe(false);
    expect(show("google", "google", true)).toBe(false);
    expect(show("facebook", "google,facebook", false)).toBe(false);
  });

  it("hides Google until Apple is ready, then shows it", () => {
    setPlatform("ios");
    expect(show("google", "google,apple", false)).toBe(false);
    expect(show("google", "google,apple", true)).toBe(true);
  });

  it("shows Google on Android whatever Apple is", () => {
    setPlatform("android");
    expect(show("google", "google", false)).toBe(true);
  });
});
