import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/** iOS build settings that fail on EAS or in App Store review when wrong (docs/launch/ios-steps.md). */
const mobileRoot = join(import.meta.dirname, "../../..");
const readJson = (rel: string) => JSON.parse(readFileSync(join(mobileRoot, rel), "utf8"));
const { expo } = readJson("app.json");
const eas = readJson("eas.json");
const locales = { ar: readJson("locales/ar.json"), en: readJson("locales/en.json") };

const pluginProps = (name: string) =>
  expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === name)?.[1];

describe("iOS native build", () => {
  it("links pods dynamically: React Native Firebase v27 stops pod install on static linkage", () => {
    expect(pluginProps("expo-build-properties").ios.useFrameworks).toBe("dynamic");
  });

  it("keeps the map pods static: Google Maps is a static binary and a dynamic pod cannot depend on it", () => {
    expect(pluginProps("expo-build-properties").ios.forceStaticLinking).toEqual(
      expect.arrayContaining(["react-native-maps", "Google-Maps-iOS-Utils"]),
    );
  });

  it("lets Firebase phone sign-in receive its silent check", () => {
    expect(pluginProps("expo-notifications").enableBackgroundRemoteNotifications).toBe(true);
  });

  it("declares exempt encryption and the bundle id", () => {
    expect(expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(expo.ios.bundleIdentifier).toBe("com.famy.app");
  });
});

describe("iOS permission texts", () => {
  it("turns off the plugins' default texts for things Famy never asks for", () => {
    expect(pluginProps("expo-location")).toMatchObject({
      locationAlwaysPermission: false,
      locationAlwaysAndWhenInUsePermission: false,
      locationFullAccuracyPermission: false,
      motionUsagePermission: false,
    });
    expect(pluginProps("expo-secure-store")).toMatchObject({ faceIDPermission: false });
  });

  it("has every text in Arabic and English", () => {
    const keys = Object.keys(expo.ios.infoPlist).filter((k) => k.endsWith("UsageDescription"));
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(locales.ar.ios[key], `ar ${key}`).toMatch(/[\u0600-\u06FF]/);
      expect(locales.en.ios[key], `en ${key}`).toBe(expo.ios.infoPlist[key]);
    }
  });
});

describe("iOS privacy manifest", () => {
  const manifest = expo.ios.privacyManifests;

  it("says no tracking and lists what the app collects", () => {
    expect(manifest.NSPrivacyTracking).toBe(false);
    expect(manifest.NSPrivacyTrackingDomains).toEqual([]);
    const collected = manifest.NSPrivacyCollectedDataTypes as Array<Record<string, unknown>>;
    expect(collected.map((d) => d.NSPrivacyCollectedDataType)).toEqual(
      expect.arrayContaining([
        "NSPrivacyCollectedDataTypeName",
        "NSPrivacyCollectedDataTypePhoneNumber",
        "NSPrivacyCollectedDataTypePreciseLocation",
        "NSPrivacyCollectedDataTypeHealth",
        "NSPrivacyCollectedDataTypeCrashData",
        // Provider payout accounts (payoutQueries.ts).
        "NSPrivacyCollectedDataTypePaymentInfo",
        // Gender and date of birth: Apple has no type of their own for them.
        "NSPrivacyCollectedDataTypeOtherDataTypes",
      ]),
    );
    const labels = readFileSync(join(mobileRoot, "store/apple-privacy.md"), "utf8");
    expect(labels).toContain("Financial info (Payment Info)");
    expect(labels).toMatch(/Other Data Types\).*[Gg]ender/);
    for (const type of collected) {
      expect(type.NSPrivacyCollectedDataTypeTracking).toBe(false);
      expect(type.NSPrivacyCollectedDataTypePurposes).not.toHaveLength(0);
    }
  });

  it("leaves the advertising id code out of Firebase Analytics", () => {
    expect(pluginProps("@react-native-firebase/analytics").ios.withoutAdIdSupport).toBe(true);
  });

  it("gives a reason for each required-reason API", () => {
    const types = manifest.NSPrivacyAccessedAPITypes as Array<Record<string, string[]>>;
    expect(types).toHaveLength(4);
    for (const type of types) expect(type.NSPrivacyAccessedAPITypeReasons).not.toHaveLength(0);
    // Famy never shows file times or free space to the user.
    expect(JSON.stringify(types)).not.toMatch(/0A2A|85F4/);
  });
});

describe("Sign in with Apple in iOS builds (guideline 4.8)", () => {
  it("is on for the iOS TestFlight and internal builds only, so Android shows no Apple button", () => {
    for (const name of ["production", "preview", "development"]) {
      const profile = eas.build[name];
      expect(profile.ios.env, name).toMatchObject({
        EXPO_PUBLIC_OAUTH_PROVIDERS: "google,apple",
        EXPO_PUBLIC_APPLE_SIGNIN_READY: "1",
      });
      expect(profile.env.EXPO_PUBLIC_APPLE_SIGNIN_READY, name).toBeUndefined();
    }
  });
});

describe("app config on iOS", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("opens famyeg.com links and signs in with Apple", () => {
    vi.stubEnv("EXPO_PUBLIC_OAUTH_PROVIDERS", "google,apple");
    vi.stubEnv("EXPO_PUBLIC_APPLE_SIGNIN_READY", "1");
    const configure = createRequire(import.meta.url)(join(mobileRoot, "app.config.js"));
    const config = configure({ config: structuredClone(expo) });
    expect(config.ios.associatedDomains).toContain("applinks:famyeg.com");
    expect(config.ios.usesAppleSignIn).toBe(true);
    expect(config.extra).toMatchObject({ oauthProviders: "google,apple", appleSignInReady: true });
  });
});
