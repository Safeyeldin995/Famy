import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { I18nManager } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { STORAGE_TIMEOUT_MS, withTimeout } from "./bootstrapReady";
// Same strings as the web app, so copy stays identical across platforms.
import en from "@shared/i18n/locales/en";
import ar from "@shared/i18n/locales/ar";

export type AppLanguage = "ar" | "en";

const STORAGE_KEY = "famy.lang";

/** Arabic is the default; English is used only when explicitly chosen. */
async function detectLanguage(): Promise<AppLanguage> {
  try {
    // A stuck storage read must not hold the splash (issue #672).
    const saved = await withTimeout(AsyncStorage.getItem(STORAGE_KEY), STORAGE_TIMEOUT_MS, null);
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // storage unavailable: fall through to the device language
  }
  return "ar";
}

/**
 * Loads the saved language and applies its layout direction. `directionChanged`
 * is true when React Native started in the other direction; the caller reloads
 * once so the very first screen is laid out correctly (issue #671).
 */
export async function initI18n(): Promise<{ language: AppLanguage; directionChanged: boolean }> {
  const lng = await detectLanguage();
  await i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, ar: { translation: ar } },
    lng,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  const directionChanged = applyDirection(lng);
  return { language: lng, directionChanged };
}

/**
 * React Native fixes layout direction at startup. Returns true when the
 * direction changed and the app must reload for it to apply.
 */
export function applyDirection(lng: AppLanguage): boolean {
  const rtl = lng === "ar";
  // While right-to-left is allowed, a phone set to Arabic uses it even when nothing forces it,
  // so English has to forbid it. Both are saved natively for the next start.
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  return I18nManager.isRTL !== rtl;
}

export async function saveLanguage(lng: AppLanguage) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, lng);
  } catch {
    // ignore: the choice just won't persist
  }
}

export default i18n;
