import { webPathForAppLink } from "@/lib/web/openInApp";
import {
  EMAIL_COLORS,
  EMAIL_FONT_EN,
  escapeHtml,
  renderEmailLayout,
  type EmailDetailRow,
  type EmailStatusTone,
} from "./emailLayout";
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
  /** Notification type (`notifications.type`): picks the status pill and the button label. */
  kind?: string | null;
  /** Optional key/value rows (service, provider, date and time, amount), already localised. */
  details?: EmailDetailRow[] | null;
  /** The same rows in English, for the compact English section of an Arabic email. */
  detailsEn?: EmailDetailRow[] | null;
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

type Presentation = {
  tone: EmailStatusTone | null;
  pill: { ar: string; en: string } | null;
  cta: { ar: string; en: string };
};

const DEFAULT_PRESENTATION: Presentation = {
  tone: null,
  pill: null,
  cta: { ar: "عرض التفاصيل", en: "View details" },
};

function present(
  tone: EmailStatusTone | null,
  pillAr: string | null,
  pillEn: string | null,
  ctaAr: string,
  ctaEn: string,
): Presentation {
  return {
    tone,
    pill: pillAr && pillEn ? { ar: pillAr, en: pillEn } : null,
    cta: { ar: ctaAr, en: ctaEn },
  };
}

/** Status pill and button label for each notification type. */
const PRESENTATION: Record<string, Presentation> = {
  booking_request: present("brand", "طلب جديد", "New request", "راجع الطلب", "Review the request"),
  booking_requested: present(
    "neutral",
    "بانتظار الرد",
    "Awaiting reply",
    "عرض الطلب",
    "View request",
  ),
  booking_confirmed: present(
    "success",
    "تم تأكيد الحجز",
    "Booking confirmed",
    "عرض تفاصيل الحجز",
    "View booking details",
  ),
  booking_completed: present("success", "اكتمل الحجز", "Completed", "عرض الحجز", "View booking"),
  booking_declined: present(
    "neutral",
    "لم يقبل الطلب",
    "Request declined",
    "ابحث عن بديل",
    "Find another",
  ),
  booking_cancelled: present(
    "neutral",
    "تم إلغاء الحجز",
    "Booking cancelled",
    "عرض الحجز",
    "View booking",
  ),
  booking_cancelled_by_you: present(
    "neutral",
    "تم إلغاء الحجز",
    "Booking cancelled",
    "عرض الحجز",
    "View booking",
  ),
  booking_expired: present(
    "neutral",
    "انتهت مهلة الطلب",
    "Request expired",
    "عرض الحجز",
    "View booking",
  ),
  booking_reminder: present(
    "warning",
    "تذكير بالموعد",
    "Reminder",
    "عرض الموعد",
    "View appointment",
  ),
  booking_reminder_soon: present(
    "warning",
    "موعدك قريب",
    "Starting soon",
    "عرض الموعد",
    "View appointment",
  ),
  online_lesson_starting: present(
    "warning",
    "الحصة تبدأ قريبا",
    "Starting soon",
    "ادخل إلى الحصة",
    "Join the lesson",
  ),
  booking_review_request: present(
    "brand",
    "رأيك يهمنا",
    "Your opinion matters",
    "قيم تجربتك",
    "Rate your experience",
  ),
  payment_reminder: present(
    "warning",
    "تذكير بالدفع",
    "Payment reminder",
    "أكمل الدفع",
    "Complete payment",
  ),
  payment_received: present(
    "success",
    "تم استلام الدفع",
    "Payment received",
    "عرض الحجز",
    "View booking",
  ),
  instapay_receipt_rejected: present(
    "warning",
    "مطلوب إجراء",
    "Action needed",
    "أرسل الإيصال مرة أخرى",
    "Send the receipt again",
  ),
  wallet_credited: present("success", "أضيف رصيد", "Credit added", "عرض المحفظة", "View wallet"),
  wallet_provider_cancelled: present(
    "success",
    "أضيف رصيد",
    "Credit added",
    "عرض المحفظة",
    "View wallet",
  ),
  chat_message: present("brand", "رسالة جديدة", "New message", "اقرأ الرسالة", "Read the message"),
  campaign: present("brand", "جديد من فامي", "New from Famy", "اعرف المزيد", "Learn more"),
};

export function notificationEmailPresentation(kind: string | null | undefined): Presentation {
  if (!kind) return DEFAULT_PRESENTATION;
  const exact = PRESENTATION[kind];
  if (exact) return exact;
  if (/_approved$/.test(kind))
    return present("success", "تمت الموافقة", "Approved", "افتح حسابك", "Open your account");
  if (/_(rejected|needs_changes)$/.test(kind))
    return present(
      "warning",
      "مطلوب تعديل",
      "Changes needed",
      "راجع الملاحظات",
      "Review the notes",
    );
  return DEFAULT_PRESENTATION;
}

function filledRows(rows: EmailDetailRow[] | null | undefined): EmailDetailRow[] {
  return (rows ?? []).filter((row) => row.label.trim() && row.value.trim());
}

const COPY = {
  ar: {
    greeting: (name: string | null) => (name ? `مرحبا ${name}،` : "مرحبا،"),
    signoff: ["مع أطيب التحيات", "فريق فامي"],
    footer: "وصلتك هذه الرسالة لأن لديك حسابا على فامي، ويمكنك إيقاف رسائل البريد في أي وقت",
    unsubscribe: "إيقاف رسائل البريد",
    support: "تواصل مع الدعم",
    fallbackTitle: "إشعار من فامي",
  },
  en: {
    greeting: (name: string | null) => (name ? `Hi ${name},` : "Hi,"),
    signoff: ["Warm regards,", "The Famy team"],
    footer:
      "You got this email because you have a Famy account. You can turn emails off at any time",
    unsubscribe: "Unsubscribe",
    support: "Contact support",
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
  const presentation = notificationEmailPresentation(input.kind);
  const action = presentation.cta[input.locale];
  const details = filledRows(input.details);
  // Inbox preview line; hidden in the body so the preview is not the greeting.
  const preheader = (body || title).slice(0, 140);

  const p = `margin:0 0 12px;font-size:16px;line-height:1.7;color:${EMAIL_COLORS.textSoft};`;
  // Compact English section under an Arabic email, only when English copy exists.
  const enTitle = (input.titleEn ?? "").trim();
  const enBody = (input.bodyEn ?? "").trim();
  const english =
    isAr && enTitle && !/[\u0600-\u06FF]/.test(enTitle + enBody)
      ? { title: enTitle, body: enBody || null }
      : null;
  const englishDetails = english ? filledRows(input.detailsEn) : [];
  const html = renderEmailLayout({
    locale: input.locale,
    siteOrigin: input.siteOrigin,
    title,
    preheader,
    status:
      presentation.pill && presentation.tone
        ? { label: presentation.pill[input.locale], tone: presentation.tone }
        : null,
    bodyHtml:
      `<p class="fm-text" style="${p}color:${EMAIL_COLORS.text};font-weight:700;">${escapeHtml(copy.greeting(name))}</p>` +
      (body ? `<p class="fm-text-soft" style="${p}">${escapeHtml(body)}</p>` : ""),
    details,
    ctaLabel: action,
    ctaUrl: url,
    signoff: [...copy.signoff],
    english: english
      ? {
          ...english,
          extraHtml: englishDetails
            .map(
              (row) =>
                `<p class="fm-muted" style="margin:4px 0 0 0;font-size:14px;line-height:1.7;color:${EMAIL_COLORS.muted};font-family:${EMAIL_FONT_EN};">${escapeHtml(row.label)}: <strong class="fm-text" style="color:${EMAIL_COLORS.text};">${escapeHtml(row.value)}</strong></p>`,
            )
            .join(""),
        }
      : null,
    footerHtml:
      `<p class="fm-muted" dir="${isAr ? "rtl" : "ltr"}" style="margin:0 0 8px 0;font-size:12px;line-height:1.7;color:${EMAIL_COLORS.muted};">${escapeHtml(copy.footer)}</p>` +
      (english
        ? `<p class="fm-muted" dir="ltr" style="margin:0 0 4px 0;font-family:${EMAIL_FONT_EN};font-size:12px;line-height:1.6;color:${EMAIL_COLORS.muted};">${escapeHtml(COPY.en.footer)}</p>`
        : ""),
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
    ...(details.length ? ["", ...details.map((row) => `${row.label}: ${row.value}`)] : []),
    "",
    `${action}: ${url}`,
    "",
    ...copy.signoff,
    "",
    copy.footer,
    `${copy.support}: ${input.siteOrigin.replace(/\/+$/, "")}/contact`,
    ...(unsubscribe ? [`${copy.unsubscribe}: ${unsubscribe}`] : []),
    ...(english
      ? [
          "",
          english.title,
          english.body ?? "",
          ...englishDetails.map((row) => `${row.label}: ${row.value}`),
          `${COPY.en.footer}`,
        ]
      : []),
  ]
    .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
    .join("\n");

  return { subject: title, html, text };
}
