/**
 * Shared email layout (notifications, admin broadcasts, parent/guardian).
 * Pure and table-based: inline styles, plus one small <style> block for the web
 * font, the phone breakpoint and dark mode. Renders in Gmail, Apple Mail and
 * Outlook (the button has a VML fallback). Callers pass already-escaped HTML
 * fragments; the layout escapes every plain string it is given.
 * Colours follow the app tokens (src/styles.css, mobile/src/ui/theme.ts).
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
  brand: "#f10e72",
  brandDark: "#c10b5b",
  brandTint: "#ffe3ef",
  brandForeground: "#ffffff",
  plum: "#2a0f22",
  page: "#f8f2f5",
  card: "#ffffff",
  soft: "#fbf6f8",
  text: "#1a0f16",
  textSoft: "#4a3d45",
  muted: "#5b4e56",
  border: "#efe9ec",
  success: "#14734a",
  successTint: "#e7f7ef",
  warning: "#8a5600",
  warningTint: "#fff5df",
  neutralTint: "#f1ebee",
} as const;

export const EMAIL_FONT_AR = "'Noto Kufi Arabic', Tahoma, 'Segoe UI', Arial, sans-serif";
export const EMAIL_FONT_EN = "Manrope, 'Segoe UI', Tahoma, Arial, sans-serif";

export type EmailStatusTone = "success" | "warning" | "neutral" | "brand";
export type EmailDetailRow = { label: string; value: string };

export type EmailLayoutInput = {
  locale: "ar" | "en";
  /** Public site origin; the header logo is served at {siteOrigin}/email/famy-logo.png. */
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
  /** Pre-escaped HTML shown under the button and before the footer. */
  afterCtaHtml?: string;
  /** Pre-escaped HTML for the footer note ("why you got this"). */
  footerHtml: string;
  supportLabel: string;
  supportUrl: string;
  unsubscribeLabel?: string;
  unsubscribeUrl?: string | null;
};

const STYLE_BLOCK = `
@import url('https://fonts.googleapis.com/css2?family=Noto+Kufi+Arabic:wght@400;700&family=Manrope:wght@400;700&display=swap');
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table{border-collapse:separate;mso-table-lspace:0;mso-table-rspace:0;}
a{text-decoration:none;}
@media only screen and (max-width:480px){
.fm-outer{padding:20px 12px 28px !important;}
.fm-pad{padding-left:22px !important;padding-right:22px !important;}
.fm-h1{font-size:23px !important;line-height:1.5 !important;}
.fm-btn{display:block !important;}
.fm-btn-cell,.fm-btn-table{width:100% !important;}
.fm-dl{display:block !important;width:100% !important;text-align:START !important;}
.fm-dl-label{padding-bottom:0 !important;border-bottom:0 !important;}
.fm-dl-value{padding-top:2px !important;}
}
@media (prefers-color-scheme:dark){
.fm-page{background-color:#150b12 !important;}
.fm-card{background-color:#24141e !important;}
.fm-hero{background-color:#33202c !important;}
.fm-soft{background-color:#301c29 !important;border-color:#45303d !important;}
.fm-text{color:#f7eef3 !important;}
.fm-text-soft{color:#dccdd5 !important;}
.fm-muted{color:#b9a8b1 !important;}
.fm-line{border-color:#45303d !important;}
.fm-link{color:#ff7fb4 !important;}
}
[data-ogsc] .fm-text{color:#f7eef3 !important;}
[data-ogsc] .fm-text-soft{color:#dccdd5 !important;}
[data-ogsc] .fm-muted{color:#b9a8b1 !important;}
[data-ogsc] .fm-link{color:#ff7fb4 !important;}
`.trim();

const PILL_TONES: Record<EmailStatusTone, { bg: string; fg: string }> = {
  success: { bg: EMAIL_COLORS.successTint, fg: EMAIL_COLORS.success },
  warning: { bg: EMAIL_COLORS.warningTint, fg: EMAIL_COLORS.warning },
  neutral: { bg: EMAIL_COLORS.neutralTint, fg: EMAIL_COLORS.muted },
  brand: { bg: EMAIL_COLORS.brandTint, fg: EMAIL_COLORS.brandDark },
};

export function renderEmailLayout(input: EmailLayoutInput): string {
  const c = EMAIL_COLORS;
  const isAr = input.locale === "ar";
  const dir = isAr ? "rtl" : "ltr";
  const start = isAr ? "right" : "left";
  const end = isAr ? "left" : "right";
  const font = isAr ? EMAIL_FONT_AR : EMAIL_FONT_EN;
  const brandName = isAr ? "فامي" : "Famy";
  const logoUrl = escapeHtml(`${input.siteOrigin.replace(/\/+$/, "")}/email/famy-logo.png`);
  const company = isAr ? "فامي، خدمات الأسرة في مصر" : "Famy, family services in Egypt";
  const heroBg = input.status ? PILL_TONES[input.status.tone].bg : c.neutralTint;
  const ctaUrl = escapeHtml(input.ctaUrl);
  const ctaLabel = escapeHtml(input.ctaLabel);

  const header = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" dir="${dir}" style="margin:0 auto;">
            <tr>
              <td width="48" valign="middle" style="width:48px;"><img src="${logoUrl}" width="48" height="48" alt="${brandName}" style="display:block;border:0;border-radius:12px"></td>
              <td width="10" style="width:10px;font-size:0;line-height:0;">&nbsp;</td>
              <td valign="middle" class="fm-text" style="font-family:${font};font-size:25px;line-height:40px;font-weight:700;color:${c.plum};">${brandName}</td>
            </tr>
          </table>`;

  const pill = input.status
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;">
            <tr><td bgcolor="#ffffff" style="background-color:#ffffff;border-radius:999px;padding:5px 14px;font-family:${font};font-size:13px;line-height:1.6;font-weight:700;color:${PILL_TONES[input.status.tone].fg};">${escapeHtml(input.status.label)}</td></tr>
          </table>`
    : "";

  const rows = (input.details ?? []).filter((row) => row.label.trim() && row.value.trim());
  const details = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fm-soft" bgcolor="${c.soft}" style="margin:4px 0 26px;background-color:${c.soft};border:1px solid ${c.border};border-radius:18px;">
            <tr><td style="padding:6px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows
  .map((row, i) => {
    const line = i === rows.length - 1 ? "" : `border-bottom:1px solid ${c.border};`;
    return `                <tr>
                  <td class="fm-dl fm-dl-label fm-muted fm-line" valign="top" style="padding:13px 0;${line}text-align:${start};font-family:${font};font-size:14px;line-height:1.7;color:${c.muted};">${escapeHtml(row.label)}</td>
                  <td class="fm-dl fm-dl-value fm-text fm-line" valign="top" style="padding:13px 0;${line}text-align:${end};font-family:${font};font-size:15px;line-height:1.7;font-weight:700;color:${c.text};">${escapeHtml(row.value)}</td>
                </tr>`;
  })
  .join("\n")}
              </table>
            </td></tr>
          </table>`
    : "";

  // Bulletproof button: VML rounded rectangle for Outlook, a padded link elsewhere.
  const button = `<table role="presentation" class="fm-btn-table" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 0;">
            <tr><td class="fm-btn-cell" align="center" bgcolor="${c.brand}" style="background-color:${c.brand};border-radius:999px;">
              <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${ctaUrl}" style="height:52px;v-text-anchor:middle;width:300px;" arcsize="50%" stroke="f" fillcolor="${c.brand}"><w:anchorlock/><center style="color:#ffffff;font-family:Tahoma,Arial,sans-serif;font-size:16px;font-weight:bold;">${ctaLabel}</center></v:roundrect><![endif]-->
              <!--[if !mso]><!--><a class="fm-btn" href="${ctaUrl}" style="display:inline-block;padding:15px 40px;font-family:${font};font-size:16px;line-height:1.4;font-weight:700;color:${c.brandForeground};text-decoration:none;border-radius:999px;background-color:${c.brand};text-align:center;">${ctaLabel}</a><!--<![endif]-->
            </td></tr>
          </table>`;

  const secondary =
    input.secondaryLabel && input.secondaryUrl
      ? `<p style="margin:18px 0 0;font-family:${font};font-size:15px;line-height:1.8;"><a class="fm-link" href="${escapeHtml(input.secondaryUrl)}" style="color:${c.brandDark};font-weight:700;text-decoration:underline;">${escapeHtml(input.secondaryLabel)}</a></p>`
      : "";

  const signoff = input.signoff?.length
    ? `<p class="fm-text-soft" style="margin:28px 0 0;font-family:${font};font-size:15px;line-height:1.8;color:${c.textSoft};">${input.signoff.map(escapeHtml).join("<br>")}</p>`
    : "";

  const footerLink = `color:${c.muted};text-decoration:underline;font-weight:700;`;
  const footerLinks = [
    `<a class="fm-muted" href="${escapeHtml(input.supportUrl)}" style="${footerLink}">${escapeHtml(input.supportLabel)}</a>`,
    ...(input.unsubscribeUrl && input.unsubscribeLabel
      ? [
          `<a class="fm-muted" href="${escapeHtml(input.unsubscribeUrl)}" style="${footerLink}">${escapeHtml(input.unsubscribeLabel)}</a>`,
        ]
      : []),
  ].join(" &nbsp;&middot;&nbsp; ");

  return `<!doctype html>
<html lang="${input.locale}" dir="${dir}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(input.title)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>${STYLE_BLOCK.replace("START", start)}</style>
</head>
<body class="fm-page" style="margin:0;padding:0;background-color:${c.page};" bgcolor="${c.page}">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${c.page};">${escapeHtml(input.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fm-page" bgcolor="${c.page}" style="background-color:${c.page};">
    <tr><td class="fm-outer" align="center" style="padding:32px 16px 40px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="max-width:600px;width:100%;">
        <tr><td align="center" style="padding:0 0 22px;">
          ${header}
        </td></tr>
        <tr><td class="fm-hero fm-pad" bgcolor="${heroBg}" style="background-color:${heroBg};border-radius:24px 24px 0 0;padding:34px 40px 26px;text-align:${start};font-family:${font};">
          ${pill}
          <h1 class="fm-h1 fm-text" style="margin:0;font-family:${font};font-size:27px;line-height:1.45;font-weight:700;color:${c.text};">${escapeHtml(input.title)}</h1>
        </td></tr>
        <tr><td class="fm-card fm-pad" bgcolor="${c.card}" style="background-color:${c.card};border-radius:0 0 24px 24px;padding:28px 40px 36px;text-align:${start};font-family:${font};font-size:16px;line-height:1.8;color:${c.text};">
          ${input.bodyHtml}
          ${details}
          ${button}
          ${secondary}
          ${signoff}
          ${input.afterCtaHtml ?? ""}
        </td></tr>
        <tr><td class="fm-pad fm-muted" align="center" style="padding:26px 40px 0;text-align:center;font-family:${font};font-size:13px;line-height:1.8;color:${c.muted};">
          <p style="margin:0 0 10px;font-size:13px;line-height:1.8;">${footerLinks}</p>
          ${input.footerHtml}
          <p class="fm-muted" style="margin:14px 0 0;font-size:12px;line-height:1.8;color:${c.muted};">${company} &nbsp;&middot;&nbsp; <span dir="ltr">famyeg.com</span></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
