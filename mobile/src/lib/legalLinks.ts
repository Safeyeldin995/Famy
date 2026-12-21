import * as WebBrowser from "expo-web-browser";
import { appConfig } from "@/lib/supabase";

export type LegalPagePath = "/privacy" | "/terms" | "/data-deletion";

/** Public web URL of a legal page, in the language the app is using. */
export function legalPageUrl(path: LegalPagePath, language: string): string {
  const origin = appConfig.webOrigin.replace(/\/$/, "");
  return `${origin}${path}${language === "ar" ? "" : "?lang=en"}`;
}

/**
 * Opens a legal page from famyeg.com. An in-app browser is used so the https link is not
 * handed back to the app itself as a universal link.
 */
export function openLegalPage(path: LegalPagePath, language: string): void {
  void WebBrowser.openBrowserAsync(legalPageUrl(path, language)).catch(() => undefined);
}
