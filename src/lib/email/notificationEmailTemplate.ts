import { openInAppUrl, safeProviderTarget } from "@/lib/web/openInApp";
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
};

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only same-site paths become links; anything else falls back to the home page. */
export function emailActionUrl(deepLink: string | null, siteOrigin: string): string {
  const origin = siteOrigin.replace(/\/+$/, "");
  if (!deepLink || !deepLink.startsWith("/") || deepLink.startsWith("//")) return `${origin}/`;
  if (/[\s"'<>\\]/.test(deepLink)) return `${origin}/`;
  // Provider screens live in the app; send providers to the page that opens it.
  if (safeProviderTarget(deepLink)) return `${origin}${openInAppUrl(deepLink)}`;
  return `${origin}${deepLink}`;
}

function firstName(name: string | null): string | null {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return null;
  return trimmed.split(/\s+/)[0] ?? null;
}

const COPY = {
  ar: {
    greeting: (name: string | null) => (name ? `أهلا ${name}،` : "أهلا،"),
    action: "افتح فامي",
    footer:
      "وصلك الإيميل ده عشان عندك حساب على فامي. تقدر توقف الإيميلات من التطبيق في الإعدادات > الإشعارات",
    fallbackTitle: "إشعار من فامي",
  },
  en: {
    greeting: (name: string | null) => (name ? `Hi ${name},` : "Hi,"),
    action: "Open Famy",
    footer:
      "You got this email because you have a Famy account. You can turn emails off in the app under Settings > Notifications.",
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

  const dir = isAr ? "rtl" : "ltr";
  const align = isAr ? "right" : "left";
  const font = isAr
    ? "Almarai, Tahoma, 'Segoe UI', Arial, sans-serif"
    : "Manrope, 'Segoe UI', Arial, sans-serif";

  const html = `<!doctype html>
<html lang="${input.locale}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f6f3f5;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f5;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:${font};color:#1f1419;" dir="${dir}">
        <tr><td style="background:#d40c60;padding:18px 24px;text-align:${align};color:#ffffff;font-size:20px;font-weight:700;">${isAr ? "فامي" : "Famy"}</td></tr>
        <tr><td style="padding:24px;text-align:${align};">
          <p style="margin:0 0 12px;font-size:15px;">${escapeHtml(copy.greeting(name))}</p>
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.5;">${escapeHtml(title)}</h1>
          ${body ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.8;color:#3a2e34;">${escapeHtml(body)}</p>` : ""}
          <a href="${escapeHtml(url)}" style="display:inline-block;background:#d40c60;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:700;font-size:15px;">${copy.action}</a>
        </td></tr>
        <tr><td style="padding:16px 24px;border-top:1px solid #eee3e8;text-align:${align};font-size:12px;line-height:1.7;color:#6f6168;">${escapeHtml(copy.footer)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [copy.greeting(name), "", title, body, "", `${copy.action}: ${url}`, "", copy.footer]
    .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
    .join("\n");

  return { subject: title, html, text };
}
