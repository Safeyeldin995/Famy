import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader, setCookie } from "@tanstack/react-start/server";
import { LANGUAGE_COOKIE, readLanguageCookie, type StoredLanguage } from "./languageCookie";

function requestedLanguage(value: unknown): StoredLanguage | undefined {
  return value === "ar" || value === "en" ? value : undefined;
}

/**
 * The page language: an explicit `?lang=ar|en` (hreflang links, shared links)
 * wins and is remembered in the cookie, so later navigations stay in that
 * language; otherwise the cookie; otherwise Arabic.
 */
export const getInitialLanguage = createServerFn({ method: "GET" })
  .inputValidator((data: { requested?: unknown } | undefined) => ({
    requested: requestedLanguage(data?.requested),
  }))
  .handler(({ data }) => {
    if (data.requested) {
      setCookie(LANGUAGE_COOKIE, data.requested, {
        path: "/",
        maxAge: 31536000,
        sameSite: "lax",
      });
      return data.requested;
    }
    return readLanguageCookie(getRequestHeader("cookie") ?? "") ?? "ar";
  });
