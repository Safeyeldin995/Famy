/**
 * Shared email layout (notifications, admin broadcasts, parent/guardian).
 * Pure and table-based: inline styles, plus one small <style> block for the web
 * font, the phone breakpoint and dark mode. Renders in Gmail, Apple Mail and
 * Outlook (the button has a VML fallback). Callers pass already-escaped HTML
 * fragments; the layout escapes every plain string it is given.
 * Same design as the auth emails (supabase/templates): logo, white card on soft
 * grey, one pink button, short text fallback link, compact English section,
 * dark mode and a preheader. Colours follow the app tokens (src/styles.css).
 */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const EMAIL_COLORS = {
  brand: "#e60d6d",
  brandDark: "#c10b5b",
  brandTint: "#ffe3ef",
  brandForeground: "#ffffff",
  plum: "#2a0f22",
  page: "#f4f2f5",
  card: "#ffffff",
  soft: "#faf8fa",
  text: "#1f1a1d",
  textSoft: "#1f1a1d",
  muted: "#6b6168",
  border: "#ece6ea",
  success: "#14734a",
  successTint: "#e7f7ef",
  warning: "#8a5600",
  warningTint: "#fff5df",
  neutralTint: "#f1ebee",
} as const;

export const EMAIL_FONT_AR =
  "'Noto Kufi Arabic','Segoe UI',Tahoma,'Geeza Pro','Noto Sans Arabic','Noto Naskh Arabic',Arial,sans-serif";
export const EMAIL_FONT_EN =
  "Manrope,'Segoe UI',-apple-system,BlinkMacSystemFont,Roboto,'Helvetica Neue',Arial,sans-serif";

const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Noto+Kufi+Arabic:wght@400;600;700&family=Manrope:wght@400;600;700&display=swap";

export type EmailStatusTone = "success" | "warning" | "neutral" | "brand";
export type EmailDetailRow = { label: string; value: string };

export type EmailLayoutInput = {
  locale: "ar" | "en";
  /** Public site origin; the header logo is served at {siteOrigin}/email/famy-wordmark.png. */
  siteOrigin: string;
  /** Plain text: escaped by the layout. Used for <title> and the heading. */
  title: string;
  /** Plain text inbox preview line. */
  preheader: string;
  /** Pre-escaped HTML for the body, placed under the heading. */
  bodyHtml: string;
  /** Plain label and URL of the single prominent button. */
  ctaLabel: string;
  ctaUrl: string;
  /** Optional pill above the heading (confirmed, cancelled, reminder). */
  status?: { label: string; tone: EmailStatusTone } | null;
  /** Optional key/value card (service, provider, date and time, amount). Plain text. */
  details?: EmailDetailRow[] | null;
  /** Optional quiet link under the button. Plain label, validated URL. */
  secondaryLabel?: string | null;
  secondaryUrl?: string | null;
  /** Optional plain sign-off lines, shown after the button. */
  signoff?: string[] | null;
  /**
   * Optional compact English section for Arabic emails. `title` and `body` are
   * plain text (escaped here); `extraHtml` is pre-escaped. Includes its own
   * short fallback link to the button URL.
   */
  english?: { title: string; body?: string | null; extraHtml?: string } | null;
  /** Pre-escaped HTML for the footer note ("why you got this"). */
  footerHtml: string;
  supportLabel: string;
  supportUrl: string;
  unsubscribeLabel?: string;
  unsubscribeUrl?: string | null;
};

export const PILL_TONES: Record<EmailStatusTone, { bg: string; fg: string }> = {
  success: { bg: EMAIL_COLORS.successTint, fg: EMAIL_COLORS.success },
  warning: { bg: EMAIL_COLORS.warningTint, fg: EMAIL_COLORS.warning },
  neutral: { bg: EMAIL_COLORS.neutralTint, fg: EMAIL_COLORS.muted },
  brand: { bg: EMAIL_COLORS.brandTint, fg: EMAIL_COLORS.brandDark },
};

/** Dark-mode pill colours: light text on a dark tint, at least 4.5:1. */
export const PILL_TONES_DARK: Record<EmailStatusTone, { bg: string; fg: string }> = {
  success: { bg: "#12301f", fg: "#7fe0ac" },
  warning: { bg: "#33260a", fg: "#ffd27a" },
  neutral: { bg: "#2a1d24", fg: "#d9ccd3" },
  brand: { bg: "#3a1226", fg: "#ff8fbf" },
};

const STYLE_BLOCK = `
@import url('${FONTS_URL}');
:root{color-scheme:light dark;supported-color-schemes:light dark;}
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table{border-collapse:separate;mso-table-lspace:0;mso-table-rspace:0;}
a{text-decoration:none;}
@media (max-width:600px){
.fm-outer{padding:16px 10px !important;}
.fm-pad{padding-left:22px !important;padding-right:22px !important;}
.fm-h1{font-size:22px !important;}
.fm-btn{display:block !important;padding:16px 24px !important;}
.fm-btn-cell,.fm-btn-table{width:100% !important;}
}
@media (prefers-color-scheme:dark){
.fm-page{background:#120b10 !important;background-color:#120b10 !important;}
.fm-card{background:#1e1419 !important;background-color:#1e1419 !important;border-color:#33262d !important;}
.fm-text{color:#f7eef2 !important;}
.fm-text-soft{color:#e2d6dc !important;}
.fm-muted{color:#a89aa2 !important;}
.fm-line{border-color:#33262d !important;}
.fm-divider{border-top-color:#33262d !important;}
.fm-soft{background:#2a1d24 !important;background-color:#2a1d24 !important;border-color:#33262d !important;}
${Object.entries(PILL_TONES_DARK)
  .map(
    ([tone, t]) =>
      `.fm-pill-${tone}{background:${t.bg} !important;background-color:${t.bg} !important;color:${t.fg} !important;}`,
  )
  .join("\n")}
.fm-foot{background:#170f14 !important;background-color:#170f14 !important;border-top-color:#33262d !important;}
.fm-link{color:#ff5fa6 !important;}
}
[data-ogsc] .fm-text{color:#f7eef2 !important;}
[data-ogsc] .fm-text-soft{color:#e2d6dc !important;}
[data-ogsc] .fm-muted{color:#a89aa2 !important;}
[data-ogsb] .fm-page{background:#120b10 !important;}
[data-ogsb] .fm-card{background:#1e1419 !important;}
`.trim();

export function renderEmailLayout(input: EmailLayoutInput): string {
  const c = EMAIL_COLORS;
  const isAr = input.locale === "ar";
  const dir = isAr ? "rtl" : "ltr";
  const start = isAr ? "right" : "left";
  const end = isAr ? "left" : "right";
  const font = isAr ? EMAIL_FONT_AR : EMAIL_FONT_EN;
  const ls = isAr ? "letter-spacing:0;" : "";
  const brandName = isAr ? "فامي" : "Famy";
  const origin = input.siteOrigin.replace(/\/+$/, "");
  const logoUrl = escapeHtml(`${origin}/email/famy-wordmark.png`);
  const ctaUrl = escapeHtml(input.ctaUrl);
  const ctaLabel = escapeHtml(input.ctaLabel);

  const header = `<a href="${escapeHtml(origin)}/" style="text-decoration:none;"><img src="${logoUrl}" width="120" height="41" alt="${brandName}" style="display:block;border:0;outline:none;width:120px;height:41px;color:${c.brand};font-size:22px;font-weight:700;"></a>`;

  const pill = input.status
    ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 14px;">
            <tr><td class="fm-pill-${input.status.tone}" bgcolor="${PILL_TONES[input.status.tone].bg}" style="background-color:${PILL_TONES[input.status.tone].bg};border-radius:999px;padding:5px 14px;font-family:${font};font-size:13px;line-height:1.6;font-weight:700;color:${PILL_TONES[input.status.tone].fg};${ls}">${escapeHtml(input.status.label)}</td></tr>
          </table>`
    : "";

  const rows = (input.details ?? []).filter((row) => row.label.trim() && row.value.trim());
  const details = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fm-soft" bgcolor="${c.soft}" style="margin:4px 0 4px;background-color:${c.soft};border:1px solid ${c.border};border-radius:16px;">
            <tr><td style="padding:4px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows
  .map((row, i) => {
    const line = i === rows.length - 1 ? "" : `border-bottom:1px solid ${c.border};`;
    return `                <tr>
                  <td class="fm-dl fm-dl-label fm-muted fm-line" valign="top" style="padding:12px 0;${line}text-align:${start};font-family:${font};font-size:14px;line-height:1.7;color:${c.muted};${ls}">${escapeHtml(row.label)}</td>
                  <td class="fm-dl fm-dl-value fm-text fm-line" valign="top" style="padding:12px 0;${line}text-align:${end};font-family:${font};font-size:15px;line-height:1.7;font-weight:700;color:${c.text};${ls}">${escapeHtml(row.value)}</td>
                </tr>`;
  })
  .join("\n")}
              </table>
            </td></tr>
          </table>`
    : "";

  // Bulletproof button: VML rounded rectangle for Outlook, a padded link elsewhere.
  const button = `<table role="presentation" align="center" class="fm-btn-table" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
            <tr><td class="fm-btn-cell" align="center" bgcolor="${c.brand}" style="background-color:${c.brand};border-radius:14px;">
              <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${ctaUrl}" style="height:52px;v-text-anchor:middle;width:300px;" arcsize="27%" stroke="f" fillcolor="${c.brand}"><w:anchorlock/><center style="color:#ffffff;font-family:Tahoma,Arial,sans-serif;font-size:16px;font-weight:bold;">${ctaLabel}</center></v:roundrect><![endif]-->
              <!--[if !mso]><!--><a class="fm-btn" href="${ctaUrl}" style="display:inline-block;padding:16px 44px;font-family:${font};font-size:16px;line-height:1.4;font-weight:600;color:${c.brandForeground};text-decoration:none;border-radius:14px;background-color:${c.brand};text-align:center;${ls}">${ctaLabel}</a><!--<![endif]-->
            </td></tr>
          </table>`;

  const linkStyle = `color:${c.brandDark};text-decoration:none;font-weight:600;`;
  const fallbackText = isAr
    ? `إذا لم يعمل الزر، <a class="fm-link" href="${ctaUrl}" style="${linkStyle}">افتح الرابط من هنا</a>`
    : `If the button doesn't work, <a class="fm-link" href="${ctaUrl}" style="${linkStyle}">open this link</a>`;
  const fallback = `<p class="fm-muted" style="margin:0 0 ${input.secondaryUrl && input.secondaryLabel ? "10" : "0"}px;font-size:13px;line-height:1.7;color:${c.muted};font-family:${font};${ls}">${fallbackText}</p>`;

  const secondary =
    input.secondaryLabel && input.secondaryUrl
      ? `<p class="fm-muted" style="margin:0;font-size:13px;line-height:1.7;color:${c.muted};font-family:${font};${ls}"><a class="fm-link" href="${escapeHtml(input.secondaryUrl)}" style="${linkStyle}">${escapeHtml(input.secondaryLabel)}</a></p>`
      : "";

  const signoff = input.signoff?.length
    ? `<p class="fm-text-soft" style="margin:24px 0 0;font-family:${font};font-size:15px;line-height:1.8;color:${c.textSoft};${ls}">${input.signoff.map(escapeHtml).join("<br>")}</p>`
    : "";

  const en = input.english;
  const englishBlock =
    isAr && en
      ? `
<tr><td class="fm-pad" style="padding:0 40px;"><div class="fm-divider" style="border-top:1px solid ${c.border};font-size:0;line-height:0;height:0;">&nbsp;</div></td></tr>
<tr><td dir="ltr" lang="en" align="left" class="fm-pad" style="padding:24px 40px 28px 40px;text-align:left;font-family:${EMAIL_FONT_EN};">
<p class="fm-text" style="margin:0 0 6px 0;font-size:14px;line-height:1.5;font-weight:700;color:${c.text};font-family:${EMAIL_FONT_EN};">${escapeHtml(en.title)}</p>
${en.body ? `<p class="fm-muted" style="margin:0;font-size:14px;line-height:1.7;color:${c.muted};font-family:${EMAIL_FONT_EN};">${escapeHtml(en.body)}</p>` : ""}
${en.extraHtml ?? ""}
<p class="fm-muted" style="margin:8px 0 0 0;font-size:13px;line-height:1.7;color:${c.muted};font-family:${EMAIL_FONT_EN};">If the button doesn't work, <a class="fm-link" href="${ctaUrl}" style="${linkStyle}">open this link</a></p>
</td></tr>`
      : "";

  const footerLink = `color:${c.muted};text-decoration:underline;font-weight:600;`;
  const footerLinks = [
    `<a class="fm-muted" href="${escapeHtml(input.supportUrl)}" style="${footerLink}">${escapeHtml(input.supportLabel)}</a>`,
    ...(input.unsubscribeUrl && input.unsubscribeLabel
      ? [
          `<a class="fm-muted" href="${escapeHtml(input.unsubscribeUrl)}" style="${footerLink}">${escapeHtml(input.unsubscribeLabel)}</a>`,
        ]
      : []),
  ].join(" &nbsp;&middot;&nbsp; ");

  return `<!doctype html>
<html lang="${input.locale}" dir="${dir}" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(input.title)}</title>
<link rel="stylesheet" href="${FONTS_URL}">
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>${STYLE_BLOCK}</style>
</head>
<body class="fm-page" style="margin:0;padding:0;background:${c.page};-webkit-text-size-adjust:100%;" bgcolor="${c.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${c.page};">${escapeHtml(input.preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fm-page" bgcolor="${c.page}" style="background:${c.page};">
<tr><td align="center" class="fm-outer" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fm-card" bgcolor="${c.card}" style="max-width:560px;background:${c.card};border:1px solid ${c.border};border-radius:24px;">

<tr><td align="center" style="padding:36px 32px 8px 32px;">${header}</td></tr>

<tr><td dir="${dir}" lang="${input.locale}" align="center" class="fm-pad" style="padding:28px 40px 8px 40px;text-align:center;font-family:${font};${ls}">
${pill}
<h1 class="fm-h1 fm-text" style="margin:0 0 12px 0;font-size:24px;line-height:1.5;font-weight:700;color:${c.text};font-family:${font};${ls}">${escapeHtml(input.title)}</h1>
${input.bodyHtml}
</td></tr>
${
  rows.length
    ? `
<tr><td dir="${dir}" class="fm-pad" style="padding:8px 40px 0 40px;font-family:${font};${ls}">
${details}
</td></tr>`
    : ""
}

<tr><td dir="${dir}" align="center" class="fm-pad" style="padding:24px 40px 8px 40px;font-family:${font};${ls}">
${button}
</td></tr>

<tr><td dir="${dir}" lang="${input.locale}" align="center" class="fm-pad" style="padding:16px 40px 28px 40px;text-align:center;font-family:${font};${ls}">
${fallback}
${secondary}
${signoff}
</td></tr>
${englishBlock}

<tr><td class="fm-foot fm-pad" align="center" bgcolor="${c.soft}" style="background:${c.soft};border-top:1px solid ${c.border};border-radius:0 0 24px 24px;padding:22px 40px 26px 40px;text-align:center;">
<p class="fm-muted" style="margin:0 0 8px 0;font-family:${EMAIL_FONT_EN};font-size:12px;line-height:1.7;color:${c.muted};">${footerLinks}</p>
${input.footerHtml}
<p style="margin:12px 0 0 0;font-size:12px;line-height:1.6;font-weight:700;color:${c.muted};font-family:${EMAIL_FONT_EN};"><a class="fm-muted" href="${escapeHtml(origin)}/" style="color:${c.muted};text-decoration:none;">Famy &middot; famyeg.com</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
