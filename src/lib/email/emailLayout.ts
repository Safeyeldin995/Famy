/**
 * Shared transactional email layout (notifications and parent/guardian).
 * Pure and table-based with inline styles only, so it renders in Gmail,
 * Outlook and Apple Mail. Callers pass already-escaped HTML fragments; the
 * layout escapes only the plain strings it is given (title, preheader, URLs).
 * Colours come from the app theme tokens in src/styles.css.
 */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Theme tokens (src/styles.css): brand, site plum, foreground, muted, border. */
export const EMAIL_COLORS = {
  brand: "#f10e72",
  brandForeground: "#ffffff",
  plum: "#2a0f22",
  page: "#f7f5f8",
  card: "#ffffff",
  text: "#1a0f16",
  textSoft: "#4a3d45",
  muted: "#6f6168",
  border: "#efe9ec",
} as const;

export const EMAIL_FONT_AR = "Almarai, Tahoma, 'Segoe UI', Arial, sans-serif";
export const EMAIL_FONT_EN = "Manrope, 'Segoe UI', Tahoma, Arial, sans-serif";

export type EmailLayoutInput = {
  locale: "ar" | "en";
  /** Plain text: escaped by the layout. Used for <title> and the heading. */
  title: string;
  /** Plain text inbox preview line. */
  preheader: string;
  /** Pre-escaped HTML for the body, placed under the heading. */
  bodyHtml: string;
  /** Plain label and URL of the single prominent button. */
  ctaLabel: string;
  ctaUrl: string;
  /** Pre-escaped HTML shown under the button and before the footer. */
  afterCtaHtml?: string;
  /** Pre-escaped HTML for the footer note. */
  footerHtml: string;
  /** Optional footer links (plain labels, URLs validated by the caller). */
  supportLabel: string;
  supportUrl: string;
  unsubscribeLabel?: string;
  unsubscribeUrl?: string | null;
};

export function renderEmailLayout(input: EmailLayoutInput): string {
  const c = EMAIL_COLORS;
  const isAr = input.locale === "ar";
  const dir = isAr ? "rtl" : "ltr";
  const align = isAr ? "right" : "left";
  const font = isAr ? EMAIL_FONT_AR : EMAIL_FONT_EN;
  const brandName = isAr ? "فامي" : "Famy";
  const link = `color:${c.muted};text-decoration:underline;`;

  const footerLinks = [
    `<a href="${escapeHtml(input.supportUrl)}" style="${link}">${escapeHtml(input.supportLabel)}</a>`,
    ...(input.unsubscribeUrl && input.unsubscribeLabel
      ? [
          `<a href="${escapeHtml(input.unsubscribeUrl)}" style="${link}">${escapeHtml(input.unsubscribeLabel)}</a>`,
        ]
      : []),
  ].join(" &nbsp;|&nbsp; ");

  return `<!doctype html>
<html lang="${input.locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(input.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${c.page};" bgcolor="${c.page}">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(input.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${c.page}" style="background-color:${c.page};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="max-width:600px;width:100%;font-family:${font};color:${c.text};">
        <tr><td bgcolor="${c.plum}" style="background-color:${c.plum};padding:22px 28px;text-align:${align};border-radius:16px 16px 0 0;">
          <span style="font-size:24px;line-height:1;font-weight:700;color:#ffffff;letter-spacing:0;">${brandName}</span>
          <span style="display:inline-block;width:8px;height:8px;border-radius:4px;background-color:${c.brand};margin:0 6px;"></span>
        </td></tr>
        <tr><td bgcolor="${c.card}" style="background-color:${c.card};padding:32px 28px 28px;text-align:${align};font-size:16px;line-height:1.7;color:${c.text};">
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.5;font-weight:700;color:${c.text};">${escapeHtml(input.title)}</h1>
          ${input.bodyHtml}
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;">
            <tr><td align="center" bgcolor="${c.brand}" style="background-color:${c.brand};border-radius:999px;">
              <a href="${escapeHtml(input.ctaUrl)}" style="display:inline-block;padding:14px 32px;font-family:${font};font-size:16px;line-height:1.4;font-weight:700;color:${c.brandForeground};text-decoration:none;border-radius:999px;background-color:${c.brand};">${escapeHtml(input.ctaLabel)}</a>
            </td></tr>
          </table>
          ${input.afterCtaHtml ?? ""}
        </td></tr>
        <tr><td bgcolor="${c.card}" style="background-color:${c.card};padding:0 28px;"><div style="border-top:1px solid ${c.border};font-size:0;line-height:0;">&nbsp;</div></td></tr>
        <tr><td bgcolor="${c.card}" style="background-color:${c.card};padding:16px 28px 24px;text-align:${align};font-size:13px;line-height:1.7;color:${c.muted};border-radius:0 0 16px 16px;">
          ${input.footerHtml}
          <p style="margin:8px 0 0;font-size:13px;line-height:1.7;color:${c.muted};">${footerLinks}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
