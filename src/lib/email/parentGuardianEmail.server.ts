import { publicSiteOrigin } from "@/lib/site/publicOrigin.server";
import { EMAIL_COLORS, EMAIL_FONT_EN, escapeHtml, renderEmailLayout } from "./emailLayout";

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
  const flag = escapeHtml(input.flagLink);
  const subject = `${input.studentName} سجلك وليا للأمر على فامي`;
  const preheader = `${input.studentName} سجلك وليا للأمر على فامي لتتابع حصصه`;
  const footerAr =
    "وصلتك هذه الرسالة مرة واحدة لأن الطالب كتب بريدك بصفتك ولي أمره، وإذا لم يكن ابنك فاضغط «ليس ابني» ولن تصلك رسائل أخرى";
  const footerEn =
    "You got this one email because the student entered your address as their guardian. If this is not your child, use «This is not my child» and you will not hear from us again";
  const c = EMAIL_COLORS;
  const pAr = `margin:0 0 12px;font-size:16px;line-height:1.7;color:${c.textSoft};`;
  const linkStyle = `color:${c.brandDark};font-weight:600;text-decoration:none;`;
  const origin = new URL(input.downloadLink).origin;

  const html = renderEmailLayout({
    locale: "ar",
    siteOrigin: origin,
    title: "تابع حصص ابنك على فامي",
    preheader,
    status: { label: "دعوة ولي الأمر", tone: "brand" },
    bodyHtml:
      `<p class="fm-text-soft" style="${pAr}"><strong class="fm-text" style="color:${c.text};">${student}</strong> سجل بريدك بصفتك ولي أمره على فامي. الحساب الآن لمن عمره 18 سنة أو أكثر، ويمكنك أن تحجز له حصصا أونلاين من حسابك</p>` +
      `<p class="fm-text-soft" style="${pAr}">حمل تطبيق فامي لتتابع حصصه ومدفوعاته من مكان واحد</p>`,
    details: [
      { label: "الطالب", value: input.studentName },
      { label: "نوع الحصص", value: "حصص أونلاين" },
    ],
    ctaLabel: "حمل تطبيق فامي",
    ctaUrl: input.downloadLink,
    secondaryLabel: "ليس ابني، أوقفوا هذه الرسائل",
    secondaryUrl: input.flagLink,
    signoff: ["مع أطيب التحيات", "فريق فامي"],
    english: {
      title: "Follow your child's lessons on Famy",
      body: null,
      extraHtml:
        `<p class="fm-muted" style="margin:0 0 6px 0;font-size:14px;line-height:1.7;color:${c.muted};font-family:${EMAIL_FONT_EN};"><strong class="fm-text" style="color:${c.text};">${student}</strong> listed your email as their guardian on Famy. An account is now for people aged 18 and over, and you can book online lessons for them from your own account.</p>` +
        `<p class="fm-muted" style="margin:0;font-size:14px;line-height:1.7;color:${c.muted};font-family:${EMAIL_FONT_EN};">If this is not your child: <a class="fm-link" href="${flag}" style="${linkStyle}">This is not my child</a></p>`,
    },
    footerHtml:
      `<p dir="rtl" class="fm-muted" style="margin:0 0 8px;font-size:12px;line-height:1.7;color:${c.muted};">${escapeHtml(footerAr)}</p>` +
      `<p dir="ltr" class="fm-muted" style="margin:0;font-family:${EMAIL_FONT_EN};font-size:12px;line-height:1.6;color:${c.muted};">${escapeHtml(footerEn)}</p>`,
    supportLabel: "تواصل مع الدعم",
    supportUrl: `${origin}/contact`,
  });

  const text = [
    "مرحبا،",
    `${input.studentName} سجل بريدك بصفتك ولي أمره على فامي. الحساب الآن لمن عمره 18 سنة أو أكثر، ويمكنك أن تحجز له حصصا أونلاين من حسابك`,
    `حمل تطبيق فامي لتتابع حصصه ومدفوعاته: ${input.downloadLink}`,
    `ليس ابني: ${input.flagLink}`,
    "",
    "Hello,",
    `${input.studentName} listed your email as their guardian on Famy. An account is now for people aged 18 and over, and you can book online lessons for them from your own account.`,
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
