import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";
import {
  BOOT_DIRECTION_RELOAD_KEY,
  shouldReloadForBootDirection,
  type BootDirectionStorage,
} from "../bootDirection";
import { isBootstrapReady, withTimeout } from "../bootstrapReady";
import { pushDeviceState, pushEnableAction } from "../pushDeviceState";
import { appErrorCopy } from "../appErrorCopy";

const mobileRoot = join(import.meta.dirname, "../../..");
const read = (rel: string) => readFileSync(join(mobileRoot, rel), "utf8");

function memoryStorage(initial: Record<string, string> = {}): BootDirectionStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
    removeItem: async (key) => {
      delete data[key];
    },
  };
}

describe("first launch direction (#671)", () => {
  it("reloads once when the phone starts in the other direction", async () => {
    const storage = memoryStorage();
    expect(await shouldReloadForBootDirection(true, "ar", storage)).toBe(true);
    expect(storage.data[BOOT_DIRECTION_RELOAD_KEY]).toBe("ar");
  });

  it("never reloads twice for the same direction (no loop)", async () => {
    const storage = memoryStorage({ [BOOT_DIRECTION_RELOAD_KEY]: "ar" });
    expect(await shouldReloadForBootDirection(true, "ar", storage)).toBe(false);
  });

  it("forgets the attempt once the direction is right", async () => {
    const storage = memoryStorage({ [BOOT_DIRECTION_RELOAD_KEY]: "ar" });
    expect(await shouldReloadForBootDirection(false, "ar", storage)).toBe(false);
    expect(storage.data[BOOT_DIRECTION_RELOAD_KEY]).toBeUndefined();
  });

  it("does not reload when storage fails (cannot guard a loop)", async () => {
    const broken: BootDirectionStorage = {
      getItem: async () => {
        throw new Error("storage");
      },
      setItem: async () => undefined,
      removeItem: async () => undefined,
    };
    expect(await shouldReloadForBootDirection(true, "ar", broken)).toBe(false);
  });

  it("the root layout reloads from the boot result", () => {
    const layout = read("src/app/_layout.tsx");
    expect(layout).toContain(
      "shouldReloadForBootDirection(directionChanged, language, AsyncStorage)",
    );
    expect(layout).toContain("reloadAppAsync(");
    expect(layout).toContain('Platform.OS !== "web" &&');
    expect(read("src/lib/i18n.ts")).toContain("const directionChanged = applyDirection(lng)");
  });
});

describe("start-up never hangs (#672)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("treats a font error or timeout as ready", () => {
    const base = { i18nReady: true, fontsLoaded: false, fontError: null, fontsTimedOut: false };
    expect(isBootstrapReady(base)).toBe(false);
    expect(isBootstrapReady({ ...base, fontError: new Error("font") })).toBe(true);
    expect(isBootstrapReady({ ...base, fontsTimedOut: true })).toBe(true);
    expect(isBootstrapReady({ ...base, fontsLoaded: true })).toBe(true);
    expect(isBootstrapReady({ ...base, fontsLoaded: true, i18nReady: false })).toBe(false);
  });

  it("withTimeout falls back when a promise hangs or fails", async () => {
    const hanging = withTimeout(new Promise<string>(() => undefined), 2000, "fallback");
    vi.advanceTimersByTime(2000);
    await expect(hanging).resolves.toBe("fallback");
    await expect(withTimeout(Promise.reject(new Error("x")), 2000, "fallback")).resolves.toBe(
      "fallback",
    );
    await expect(withTimeout(Promise.resolve("ok"), 2000, "fallback")).resolves.toBe("ok");
  });

  it("every LaunchGate exit hides the native splash", () => {
    const gate = read("src/ui/LaunchGate.tsx");
    const start = gate.indexOf("const finish = useCallback");
    const finish = gate.slice(start, gate.indexOf("}, []);", start));
    expect(finish).toContain("hideNativeSplashSafely()");
    expect(gate).toContain("if (done) hideNativeSplashSafely();");
    const layout = read("src/app/_layout.tsx");
    expect(layout).toContain("setTimeout(hideNativeSplashSafely, NATIVE_SPLASH_LAST_RESORT_MS)");
    expect(layout).toContain("const [fontsLoaded, fontError] = useFonts(");
  });
});

describe("error boundaries (#673)", () => {
  it("the root and both workspaces export an ErrorBoundary", () => {
    expect(read("src/app/_layout.tsx")).toContain("export function ErrorBoundary(");
    for (const file of [
      "src/app/(customer)/_layout.tsx",
      "src/app/(customer)/(tabs)/home.tsx",
      "src/app/(customer)/(tabs)/bookings.tsx",
      "src/app/(customer)/(tabs)/profile.tsx",
    ]) {
      expect(read(file)).toContain("export { CustomerErrorBoundary as ErrorBoundary }");
    }
    for (const file of [
      "src/app/(provider)/_layout.tsx",
      "src/app/(provider)/(tabs)/dashboard.tsx",
      "src/app/(provider)/(tabs)/jobs.tsx",
      "src/app/(provider)/(tabs)/earnings.tsx",
      "src/app/(provider)/(tabs)/pro-profile.tsx",
    ]) {
      expect(read(file)).toContain("export { ProviderErrorBoundary as ErrorBoundary }");
    }
  });

  it("reports to Sentry and offers retry and home", () => {
    const boundary = read("src/ui/AppErrorBoundary.tsx");
    expect(boundary).toContain("captureMobileSentryException(error");
    expect(boundary).toContain("retry()");
    expect(boundary).toContain('router.replace("/")');
  });

  it("has Egyptian Arabic and English copy, even before i18n starts", () => {
    expect(appErrorCopy(undefined, { ar: ar.appError, en: en.appError }).retry).toBe("حاول مرة أخرى");
    expect(appErrorCopy("en", { ar: ar.appError, en: en.appError }).retry).toBe("Try again");
    for (const value of Object.values(ar.appError)) {
      expect(value).not.toMatch(/[ً-ْ]/);
      expect(value.trim().endsWith(".")).toBe(false);
    }
  });
});

describe("push on this phone (#681)", () => {
  it("shows the real device state", () => {
    const base = { supported: true, status: "granted", canAskAgain: true, hasToken: true };
    expect(pushDeviceState(base)).toBe("on");
    expect(pushDeviceState({ ...base, hasToken: false })).toBe("off");
    expect(pushDeviceState({ ...base, status: "undetermined" })).toBe("off");
    expect(pushDeviceState({ ...base, status: "denied", canAskAgain: true })).toBe("off");
    expect(pushDeviceState({ ...base, status: "denied", canAskAgain: false })).toBe("blocked");
    expect(pushDeviceState({ ...base, supported: false })).toBe("unsupported");
  });

  it("asks the OS again when it can, else opens system settings", () => {
    expect(pushEnableAction("off")).toBe("request");
    expect(pushEnableAction("blocked")).toBe("openSettings");
    expect(pushEnableAction("on")).toBeNull();
    expect(pushEnableAction("unsupported")).toBeNull();
  });

  it("both settings screens show the device status", () => {
    expect(read("src/app/(customer)/notification-preferences.tsx")).toContain(
      "<PushDeviceStatus />",
    );
    expect(read("src/app/(provider)/pro-notification-preferences.tsx")).toContain(
      "<PushDeviceStatus />",
    );
  });
});

describe("store and size (#676, #677)", () => {
  it("blocks the ad-services permissions", () => {
    const config = read("app.config.js");
    expect(config).toContain('"android.permission.ACCESS_ADSERVICES_AD_ID"');
    expect(config).toContain('"android.permission.ACCESS_ADSERVICES_ATTRIBUTION"');
    expect(config).toContain('"com.google.android.gms.permission.AD_ID"');
  });

  it("onboarding uses the light webp slides", () => {
    const onboarding = read("src/app/onboarding.tsx");
    expect(onboarding).toContain("slide-1-trusted.webp");
    expect(onboarding).toContain("slide-2-booking.webp");
    expect(onboarding).toContain("slide-3-peace.webp");
    expect(onboarding).not.toMatch(/assets\/onboarding\/slide-\d-[a-z]+\.png/);
  });
});
