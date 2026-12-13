import { publicSiteOrigin } from "@/lib/site/publicOrigin.server";
import { escapeHtml, renderEmailLayout } from "./emailLayout";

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
  const pAr = "margin:0 0 16px;font-size:16px;line-height:1.7;color:#4a3d45;";
  const linkStyle = "color:#f10e72;text-decoration:underline;";
  const origin = new URL(input.downloadLink).origin;

  const html = renderEmailLayout({
    locale: "ar",
    title: "مرحبا بك في فامي",
    preheader,
    bodyHtml:
      `<p style="${pAr}"><strong>${student}</strong> سجل بريدك بصفتك ولي أمره على فامي، ويحجز حصصا أونلاين على المنصة</p>` +
      `<p style="${pAr}">نزل تطبيق فامي لتتابع حصصه ومدفوعاته</p>`,
    ctaLabel: "نزل فامي",
    ctaUrl: input.downloadLink,
    afterCtaHtml:
      `<p style="margin:16px 0 0;font-size:15px;line-height:1.7;color:#4a3d45;">إذا لم تكن ولي أمر الطالب: <a href="${flag}" style="${linkStyle}">ليس ابني</a></p>` +
      `<div dir="ltr" style="margin-top:24px;padding-top:20px;border-top:1px solid #efe9ec;text-align:left;font-family:Manrope,'Segoe UI',Tahoma,Arial,sans-serif;font-size:15px;line-height:1.7;color:#4a3d45;">` +
      `<p style="margin:0 0 8px;">Hello,</p>` +
      `<p style="margin:0 0 8px;"><strong>${student}</strong> listed your email as their guardian on Famy and books online lessons on the platform.</p>` +
      `<p style="margin:0 0 8px;">Download Famy to follow their lessons and payments: <a href="${download}" style="${linkStyle}">famyeg.com</a></p>` +
      `<p style="margin:0;">If this is not your child: <a href="${flag}" style="${linkStyle}">This is not my child</a></p></div>`,
    footerHtml:
      `<p dir="rtl" style="margin:0 0 6px;text-align:right;font-size:13px;line-height:1.7;color:#6f6168;">${escapeHtml(footerAr)}</p>` +
      `<p dir="ltr" style="margin:0;text-align:left;font-size:13px;line-height:1.7;color:#6f6168;">${escapeHtml(footerEn)}</p>`,
    supportLabel: "تواصل معنا",
    supportUrl: `${origin}/contact`,
  });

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
