import { webPathForAppLink } from "@/lib/web/openInApp";
import { escapeHtml, renderEmailLayout } from "./emailLayout";
/**
 * Transactional email for a notification row. Pure: no env, no network, so it
 * is unit-tested directly. All user-controlled text is HTML-escaped.
 */

export type NotificationEmailInput = {
  locale: "ar" | "en";
  recipientName: string | null;
  titleAr: string | null;
  titleEn: string | null;
  bodyAr: string | null;
  bodyEn: string | null;
  deepLink: string | null;
  siteOrigin: string;
  /** One-click unsubscribe link for this recipient, shown in the footer. */
  unsubscribeUrl?: string | null;
};

export type RenderedEmail = { subject: string; html: string; text: string };

export { escapeHtml };

/** Only same-site paths become links; anything else falls back to the home page. */
export function emailActionUrl(deepLink: string | null, siteOrigin: string): string {
  const origin = siteOrigin.replace(/\/+$/, "");
  if (!deepLink || !deepLink.startsWith("/") || deepLink.startsWith("//")) return `${origin}/`;
  if (/[\s"'<>\\]/.test(deepLink)) return `${origin}/`;
  // App-only screens open the «افتح التطبيق» page; bookings and the wallet open
  // their website pages (#717).
  const path = webPathForAppLink(deepLink);
  return path ? `${origin}${path}` : `${origin}/`;
}

/** The unsubscribe link must be an https link on our own site, nothing else. */
export function safeUnsubscribeUrl(
  link: string | null | undefined,
  siteOrigin: string,
): string | null {
  if (!link) return null;
  const origin = siteOrigin.replace(/\/+$/, "");
  if (!link.startsWith(`${origin}/api/notifications/unsubscribe?`)) return null;
  if (/[\s"'<>\\]/.test(link)) return null;
  return link;
}

function firstName(name: string | null): string | null {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return null;
  return trimmed.split(/\s+/)[0] ?? null;
}

const COPY = {
  ar: {
    greeting: (name: string | null) => (name ? `مرحبا ${name}،` : "مرحبا،"),
    action: "افتح فامي",
    footer:
      "وصلتك هذه الرسالة لأن لديك حسابا على فامي، ويمكنك إيقاف رسائل البريد من الإعدادات ثم الإشعارات",
    unsubscribe: "إيقاف رسائل البريد",
    support: "تواصل معنا",
    fallbackTitle: "إشعار من فامي",
  },
  en: {
    greeting: (name: string | null) => (name ? `Hi ${name},` : "Hi,"),
    action: "Open Famy",
    footer:
      "You got this email because you have a Famy account. You can turn emails off in Settings, Notifications",
    unsubscribe: "Unsubscribe",
    support: "Contact us",
    fallbackTitle: "A notification from Famy",
  },
} as const;

export function renderNotificationEmail(input: NotificationEmailInput): RenderedEmail {
  const isAr = input.locale === "ar";
  const copy = COPY[input.locale];
  const title = (
    (isAr ? input.titleAr : input.titleEn) ||
    input.titleAr ||
    input.titleEn ||
    copy.fallbackTitle
  ).trim();
  const body = ((isAr ? input.bodyAr : input.bodyEn) || input.bodyAr || input.bodyEn || "").trim();
  const name = firstName(input.recipientName);
  const url = emailActionUrl(input.deepLink, input.siteOrigin);
  const unsubscribe = safeUnsubscribeUrl(input.unsubscribeUrl, input.siteOrigin);
  // Inbox preview line; hidden in the body so the preview is not the greeting.
  const preheader = (body || title).slice(0, 140);

  const p = "margin:0 0 16px;font-size:16px;line-height:1.7;color:#4a3d45;";
  const html = renderEmailLayout({
    locale: input.locale,
    title,
    preheader,
    bodyHtml:
      `<p style="${p}color:#1a0f16;">${escapeHtml(copy.greeting(name))}</p>` +
      (body ? `<p style="${p}">${escapeHtml(body)}</p>` : ""),
    ctaLabel: copy.action,
    ctaUrl: url,
    footerHtml: `<p style="margin:0;font-size:13px;line-height:1.7;color:#6f6168;">${escapeHtml(copy.footer)}</p>`,
    supportLabel: copy.support,
    supportUrl: `${input.siteOrigin.replace(/\/+$/, "")}/contact`,
    unsubscribeLabel: copy.unsubscribe,
    unsubscribeUrl: unsubscribe,
  });

  const text = [
    copy.greeting(name),
    "",
    title,
    body,
    "",
    `${copy.action}: ${url}`,
    "",
    copy.footer,
    ...(unsubscribe ? [`${copy.unsubscribe}: ${unsubscribe}`] : []),
  ]
    .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
    .join("\n");

  return { subject: title, html, text };
}
