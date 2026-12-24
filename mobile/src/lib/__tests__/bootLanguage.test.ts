import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A phone as React Native 0.88 sees it: two saved switches and the phone's own language
 * decide the direction (I18nUtil.kt, RCTI18nUtil.m), which is read once per start.
 */
const phone = vi.hoisted(() => ({
  os: "android",
  arabic: false,
  allowRTL: true,
  forceRTL: false,
  startedRTL: false,
  storage: {} as Record<string, string>,
  reloads: 0,
}));
const directionNow = () => phone.forceRTL || (phone.allowRTL && phone.arabic);

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return phone.os;
    },
  },
  I18nManager: {
    get isRTL() {
      return phone.startedRTL;
    },
    allowRTL: (value: boolean) => void (phone.allowRTL = value),
    forceRTL: (value: boolean) => void (phone.forceRTL = value),
  },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => phone.storage[key] ?? null,
    setItem: async (key: string, value: string) => void (phone.storage[key] = value),
    removeItem: async (key: string) => void delete phone.storage[key],
  },
}));
vi.mock("@/lib/reloadApp", () => ({ reloadApp: async () => void (phone.reloads += 1) }));

import { bootLanguage } from "../bootLanguage";
import { applyDirection, saveLanguage } from "../i18n";

/** One start of the app, and the starts that its own reloads cause. */
async function start() {
  for (let starts = 0; starts < 5; starts++) {
    phone.startedRTL = directionNow();
    const before = phone.reloads;
    let ready = false;
    void bootLanguage().then(() => (ready = true));
    await vi.advanceTimersByTimeAsync(100);
    if (phone.reloads === before) {
      expect(ready).toBe(true);
      return;
    }
  }
  throw new Error("the app reloads for ever");
}
/** What the language buttons do. */
async function choose(language: "ar" | "en") {
  await saveLanguage(language);
  if (!applyDirection(language)) return;
  phone.reloads += 1;
  await start();
}
const reloadsOf = async (step: () => Promise<void>) => {
  const before = phone.reloads;
  await step();
  return phone.reloads - before;
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(phone, { os: "android", arabic: false, allowRTL: true, forceRTL: false });
  Object.assign(phone, { startedRTL: false, storage: {}, reloads: 0 });
});
afterEach(() => vi.useRealTimers());

describe("one reload for every real change of direction", () => {
  it.each([
    { name: "an Arabic phone", arabic: true, firstOpen: 0 },
    { name: "an English phone", arabic: false, firstOpen: 1 },
  ])("on $name", async ({ arabic, firstOpen }) => {
    phone.arabic = arabic;
    // The app opens in Arabic on every phone.
    expect(await reloadsOf(start)).toBe(firstOpen);
    expect(phone.startedRTL).toBe(true);
    for (const language of ["en", "ar", "en"] as const) {
      expect(await reloadsOf(() => choose(language)), `choose ${language}`).toBe(1);
      expect(phone.startedRTL, `direction of ${language}`).toBe(language === "ar");
      expect(await reloadsOf(start), `next open in ${language}`).toBe(0);
      expect(phone.startedRTL).toBe(language === "ar");
    }
  });

  it.each(["ar", "en"] as const)(
    "%s stays right when the phone changes its language",
    async (l) => {
      await start();
      await choose(l);
      for (const arabic of [true, false]) {
        phone.arabic = arabic;
        expect(await reloadsOf(start)).toBe(0);
        expect(phone.startedRTL).toBe(l === "ar");
      }
    },
  );

  it("repairs English that an older version left right-to-left on an Arabic phone", async () => {
    phone.arabic = true;
    phone.storage = { "famy.lang": "en", "famy.bootDirectionReload": "en" };
    await start();
    expect(await reloadsOf(start)).toBe(0);
    expect(phone.startedRTL).toBe(false);
  });
});

describe("the app that asked for a reload", () => {
  const boot = () => {
    const state = { ready: false };
    void bootLanguage().then(() => (state.ready = true));
    return state;
  };

  it("does not mount while it is being replaced", async () => {
    const old = boot();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(phone.reloads).toBe(1);
    expect(old.ready).toBe(false);
  });

  it("mounts after a few seconds when no reload came", async () => {
    const old = boot();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(old.ready).toBe(true);
    expect(phone.reloads).toBe(1);
  });

  it("never waits on the web", async () => {
    phone.os = "web";
    const page = boot();
    await vi.advanceTimersByTimeAsync(0);
    expect(page.ready).toBe(true);
    expect(phone.reloads).toBe(0);
  });
});
