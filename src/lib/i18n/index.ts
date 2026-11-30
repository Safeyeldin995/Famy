import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Translation } from "./locales/en";
import ar from "./locales/ar";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { languageCookie, readLanguageCookie } from "./languageCookie";

export type Lang = "en" | "ar";

const STORAGE_KEY = "famio.lang";

/**
 * Arabic, the default language, ships with the app so most visitors hydrate at
 * once. English (~250 KB of source) is its own chunk: the browser loads it only
 * for pages rendered in English, before hydrating (src/client.tsx), or when the
 * visitor switches language. The server and tests register both up front.
 */
const LOCALE_LOADERS: Record<Lang, () => Promise<{ default: Translation }>> = {
  en: () => import("./locales/en"),
  ar: () => Promise.resolve({ default: ar }),
};

function readStoredLang(): Lang {
  if (typeof window === "undefined") return "ar";
  // Match the SSR document first; migrate localStorage only after hydration.
  return renderedDocumentLanguage() ?? readLanguageCookie(document.cookie) ?? "ar";
}

/** The language the server rendered this document in (html[data-lang]). */
export function renderedDocumentLanguage(): Lang | null {
  if (typeof document === "undefined") return null;
  const rendered = document.documentElement.dataset.lang;
  return rendered === "ar" || rendered === "en" ? rendered : null;
}

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: { ar: { translation: ar } },
    partialBundledLanguages: true,
    initAsync: false,
    lng: readStoredLang(),
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}

/** Registers already-imported locale objects (server entry and unit tests). */
export function registerLanguageResources(resources: Record<Lang, Translation>) {
  for (const lang of Object.keys(resources) as Lang[]) {
    if (!i18n.hasResourceBundle(lang, "translation")) {
      i18n.addResourceBundle(lang, "translation", resources[lang], true, true);
    }
  }
}

const loading = new Map<Lang, Promise<void>>();

/** Loads one locale chunk into i18next once; resolves when its strings are usable. */
export function loadLanguageResources(lang: Lang): Promise<void> {
  if (i18n.hasResourceBundle(lang, "translation")) return Promise.resolve();
  let pending = loading.get(lang);
  if (!pending) {
    pending = LOCALE_LOADERS[lang]()
      .then((mod) => {
        i18n.addResourceBundle(lang, "translation", mod.default, true, true);
      })
      .catch((error) => {
        loading.delete(lang);
        throw error;
      });
    loading.set(lang, pending);
  }
  return pending;
}

export function applyDocumentLang(lang: Lang) {
  if (typeof document === "undefined") return;
  const dir = lang === "ar" ? "rtl" : "ltr";
  document.documentElement.lang = lang;
  document.documentElement.dir = dir;
  document.documentElement.dataset.lang = lang;
}

export function setLanguage(lang: Lang) {
  if (typeof document !== "undefined") document.cookie = languageCookie(lang);
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, lang);
  } catch { /* Cookie persistence still works when localStorage is blocked. */ }
  const apply = () => {
    i18n.changeLanguage(lang);
    applyDocumentLang(lang);
  };
  if (i18n.hasResourceBundle(lang, "translation")) {
    apply();
    return;
  }
  // Switch once the other language's chunk has loaded, so no raw keys flash.
  void loadLanguageResources(lang).then(apply, apply);
}

export const currentLang = createIsomorphicFn()
  .server((): Lang => {
    try {
      return readLanguageCookie(getRequestHeader("cookie") ?? "") ?? "ar";
    } catch {
      // Non-request consumers such as unit tests retain the existing API.
      return i18n.language === "ar" ? "ar" : "en";
    }
  })
  .client((): Lang => i18n.language === "ar" ? "ar" : "en");

export default i18n;
