import { publicSiteOrigin } from "@/lib/site/publicOrigin.server";
import { escapeHtml } from "./notificationEmailTemplate";

type SendParentGuardianEmailInput = {
  parentEmail: string;
  studentName: string;
  flagToken: string;
};

/** The landing page's download section (there is no /download page). */
function appDownloadUrl(siteOrigin: string): string {
  return `${siteOrigin.replace(/\/+$/, "")}/#download`;
}

function flagUrl(flagToken: string, siteOrigin: string) {
  const base = siteOrigin.replace(/\/+$/, "");
  return `${base}/parent-guardian/flag?token=${encodeURIComponent(flagToken)}`;
}

export type RenderedParentGuardianEmail = { subject: string; html: string; text: string };

/** Pure renderer, unit-tested. Every user-controlled value is escaped. */
export function renderParentGuardianEmail(input: {
  studentName: string;
  flagLink: string;
  downloadLink: string;
}): RenderedParentGuardianEmail {
  const student = escapeHtml(input.studentName);
  const download = escapeHtml(input.downloadLink);
  const flag = escapeHtml(input.flagLink);
  const subject = `${input.studentName} سجلك وليا للأمر على فامي`;
  const preheader = `${input.studentName} سجلك وليا للأمر على فامي لتتابع حصصه`;
  const footerAr =
    "وصلتك هذه الرسالة مرة واحدة لأن الطالب كتب بريدك بصفتك ولي أمره، وإذا لم يكن ابنك فاضغط «ليس ابني» ولن تصلك رسائل أخرى";
  const footerEn =
    "You got this one email because the student entered your address as their guardian. If this is not your child, use «This is not my child» and you will not hear from us again";
  const btn =
    "display:inline-block;background:#d40c60;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:700;font-size:15px;";

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f6f3f5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f5;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Almarai,Tahoma,'Segoe UI',Arial,sans-serif;color:#1f1419;">
        <tr><td style="background:#d40c60;padding:18px 24px;text-align:right;color:#ffffff;font-size:20px;font-weight:700;">فامي</td></tr>
        <tr><td dir="rtl" style="padding:24px;text-align:right;font-size:15px;line-height:1.8;">
          <p style="margin:0 0 12px;">مرحبا،</p>
          <p style="margin:0 0 12px;"><strong>${student}</strong> سجل بريدك بصفتك ولي أمره على فامي، ويحجز حصصا أونلاين على المنصة</p>
          <p style="margin:0 0 16px;">نزل تطبيق فامي لتتابع حصصه ومدفوعاته</p>
          <p style="margin:0 0 16px;"><a href="${download}" style="${btn}">نزل فامي</a></p>
          <p style="margin:0;">إذا لم تكن ولي أمر الطالب: <a href="${flag}" style="color:#d40c60;">ليس ابني</a></p>
        </td></tr>
        <tr><td dir="ltr" style="padding:0 24px 24px;text-align:left;font-family:Manrope,'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.7;color:#3a2e34;">
          <p style="margin:0 0 8px;">Hello,</p>
          <p style="margin:0 0 8px;"><strong>${student}</strong> listed your email as their guardian on Famy and books online lessons on the platform.</p>
          <p style="margin:0 0 8px;">Download Famy to follow their lessons and payments: <a href="${download}" style="color:#d40c60;">famyeg.com</a></p>
          <p style="margin:0;">If this is not your child: <a href="${flag}" style="color:#d40c60;">This is not my child</a></p>
        </td></tr>
        <tr><td style="padding:16px 24px;border-top:1px solid #eee3e8;font-size:12px;line-height:1.7;color:#6f6168;">
          <p dir="rtl" style="margin:0 0 6px;text-align:right;">${escapeHtml(footerAr)}</p>
          <p dir="ltr" style="margin:0;text-align:left;">${escapeHtml(footerEn)}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    "مرحبا،",
    `${input.studentName} سجل بريدك بصفتك ولي أمره على فامي، ويحجز حصصا أونلاين على المنصة`,
    `نزل تطبيق فامي لتتابع حصصه ومدفوعاته: ${input.downloadLink}`,
    `إذا لم تكن ولي أمر الطالب: ${input.flagLink}`,
    "",
    "Hello,",
    `${input.studentName} listed your email as their guardian on Famy and books online lessons on the platform.`,
    `Download Famy to follow their lessons and payments: ${input.downloadLink}`,
    `If this is not your child: ${input.flagLink}`,
    "",
    footerAr,
    footerEn,
  ].join("\n");

  return { subject, html, text };
}

export async function sendParentGuardianEmail(
  input: SendParentGuardianEmailInput,
): Promise<{ ok: true; deduplicated?: boolean } | { ok: false; reason: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, reason: "RESEND_API_KEY is not configured" };
  }
  // The sender must be on the verified domain; never guess one.
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!from) {
    return { ok: false, reason: "RESEND_FROM_EMAIL is not configured" };
  }

  const siteOrigin = publicSiteOrigin();
  const rendered = renderParentGuardianEmail({
    studentName: input.studentName,
    flagLink: flagUrl(input.flagToken, siteOrigin),
    downloadLink: appDownloadUrl(siteOrigin),
  });

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.parentEmail],
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    return { ok: false, reason: `Resend error ${res.status}: ${body.slice(0, 200)}` };
  }
  return { ok: true };
}
