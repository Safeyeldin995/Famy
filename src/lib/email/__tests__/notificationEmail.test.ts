import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PILL_TONES, PILL_TONES_DARK } from "../emailLayout";
import {
  emailActionUrl,
  renderNotificationEmail,
  notificationEmailPresentation,
} from "../notificationEmailTemplate";
import {
  classifySendFailure,
  runEmailWorker,
  SEND_TIMEOUT_MS,
  senderDomain,
  sendWithResend,
  TIME_BUDGET_MS,
  type ClaimedEmailRow,
  type EmailWorkerDeps,
} from "../notificationEmailWorker.server";
import { errorKey, isRetryable, notificationStatusTone } from "@/lib/db/admin-notification-queries";

const ORIGIN = "https://famy-chi.vercel.app";

function row(overrides: Partial<ClaimedEmailRow> = {}): ClaimedEmailRow {
  return {
    id: "row-1",
    notification_id: "n-1",
    recipient_user_id: "u-1",
    attempts: 0,
    to_email: "parent@example.com",
    recipient_name: "منى أحمد",
    locale: "ar",
    type: "booking_confirmed",
    title_ar: "حجزك اتأكد",
    title_en: "Booking confirmed",
    body_ar: "المدرس قبل الحصة",
    body_en: "Your tutor accepted",
    deep_link: "/booking/abc",
    ...overrides,
  };
}

describe("notification email template", () => {
  it("renders Arabic RTL with the first name, the title and a same-site link", () => {
    const email = renderNotificationEmail({
      locale: "ar",
      recipientName: "منى أحمد",
      titleAr: "حجزك اتأكد",
      titleEn: "Booking confirmed",
      bodyAr: "المدرس قبل الحصة",
      bodyEn: "Your tutor accepted",
      deepLink: "/booking/abc",
      siteOrigin: ORIGIN,
    });
    expect(email.subject).toBe("حجزك اتأكد");
    expect(email.html).toContain('dir="rtl"');
    expect(email.html).toContain("مرحبا منى،");
    expect(email.html).toContain(`${ORIGIN}/online/lessons/abc`);
    expect(email.text).toContain("عرض التفاصيل");
  });

  it("renders English when the user chose English", () => {
    const email = renderNotificationEmail({
      locale: "en",
      recipientName: null,
      titleAr: "حجزك اتأكد",
      titleEn: "Booking confirmed",
      bodyAr: null,
      bodyEn: "Your tutor accepted",
      deepLink: null,
      siteOrigin: ORIGIN,
    });
    expect(email.subject).toBe("Booking confirmed");
    expect(email.html).toContain('dir="ltr"');
    expect(email.html).toContain("Hi,");
  });

  it("uses the shared layout: 600px card, bulletproof CTA, preheader, support link", () => {
    const base = {
      recipientName: null,
      titleAr: "حجزك مؤكد",
      titleEn: "Booking confirmed",
      bodyAr: "نص",
      bodyEn: "Body",
      deepLink: "/booking/abc",
      siteOrigin: ORIGIN,
    };
    const ar = renderNotificationEmail({ ...base, locale: "ar" });
    expect(ar.html).toContain('lang="ar" dir="rtl"');
    expect(ar.html).toContain("max-width:560px");
    expect(ar.html).toContain("font-size:16px;line-height:1.7");
    expect(ar.html).toContain("'Noto Kufi Arabic'");
    expect(ar.html).toContain("fonts.googleapis.com");
    expect(ar.html).toContain("display:none;max-height:0");
    expect(ar.html).toContain(">عرض التفاصيل</a>");
    expect(ar.html).toContain("<v:roundrect");
    expect(ar.html).toContain(
      `<img src="${ORIGIN}/email/famy-wordmark.png" width="120" height="41" alt="فامي"`,
    );
    expect(ar.html).not.toContain(">ف</td>");
    expect(ar.html).toContain('role="presentation"');
    expect(ar.html).toContain("prefers-color-scheme:dark");
    expect(ar.html).toContain(`href="${ORIGIN}/contact"`);
    expect(ar.html).toContain("text-align:center");
    const en = renderNotificationEmail({ ...base, locale: "en" });
    expect(en.html).toContain('lang="en" dir="ltr"');
    expect(en.html).toContain(">View details</a>");
    expect(en.html).not.toContain("عرض التفاصيل");
  });

  it("shows the unsubscribe link only when it is one of ours", () => {
    const base = {
      locale: "en" as const,
      recipientName: null,
      titleAr: null,
      titleEn: "Hi",
      bodyAr: null,
      bodyEn: null,
      deepLink: null,
      siteOrigin: ORIGIN,
    };
    const ours = `${ORIGIN}/api/notifications/unsubscribe?token=t`;
    const withLink = renderNotificationEmail({ ...base, unsubscribeUrl: ours });
    expect(withLink.html).toContain(`href="${ours}"`);
    expect(withLink.text).toContain(ours);
    const foreign = renderNotificationEmail({ ...base, unsubscribeUrl: "https://evil.example/u" });
    expect(foreign.html).not.toContain("evil.example");
    expect(foreign.html).not.toContain("Unsubscribe");
  });

  it("escapes HTML in every user-controlled field", () => {
    const email = renderNotificationEmail({
      locale: "ar",
      recipientName: "<script>x</script>",
      titleAr: 'عنوان <img src=x onerror="a">',
      titleEn: null,
      bodyAr: "<b>نص</b>",
      bodyEn: null,
      deepLink: "/ok",
      siteOrigin: ORIGIN,
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<img src=x");
    expect(email.html.match(/<img /g)).toHaveLength(1);
    expect(email.html).not.toContain("<b>");
    expect(email.html).toContain("&lt;b&gt;");
  });

  it("only links same-site paths", () => {
    expect(emailActionUrl("/online/lessons/1", ORIGIN)).toBe(`${ORIGIN}/online/lessons/1`);
    expect(emailActionUrl("https://evil.example", ORIGIN)).toBe(`${ORIGIN}/`);
    expect(emailActionUrl("//evil.example/x", ORIGIN)).toBe(`${ORIGIN}/`);
    expect(emailActionUrl('/x" onclick="y', ORIGIN)).toBe(`${ORIGIN}/`);
    expect(emailActionUrl(null, `${ORIGIN}/`)).toBe(`${ORIGIN}/`);
  });
});

function deps(overrides: Partial<EmailWorkerDeps> = {}, rows: ClaimedEmailRow[] = [row()]) {
  const batches = [rows, []];
  const complete = vi.fn(async () => {});
  const recordStatus = vi.fn(async () => {});
  const send = vi.fn(async () => ({ ok: true as const, id: "msg_1" }));
  const release = vi.fn(async () => {});
  const d: EmailWorkerDeps = {
    claimBatch: vi.fn(async () => batches.shift() ?? []),
    complete,
    release,
    recordStatus,
    send,
    env: { apiKey: "re_test", from: "Famy <notifications@famy.example>", siteOrigin: ORIGIN },
    ...overrides,
  };
  return { d, complete, recordStatus, send, release };
}

describe("notification email design v2", () => {
  const base = {
    recipientName: "منى",
    titleAr: "تم تأكيد حجزك",
    titleEn: "Your booking is confirmed",
    bodyAr: "قبلت المحفظة طلبك",
    bodyEn: "Your provider accepted",
    deepLink: "/booking/abc",
    siteOrigin: ORIGIN,
  };

  it("picks the status pill and a specific button label from the notification type", () => {
    const confirmed = renderNotificationEmail({ ...base, locale: "ar", kind: "booking_confirmed" });
    expect(confirmed.html).toContain("تم تأكيد الحجز");
    expect(confirmed.html).toContain(">عرض تفاصيل الحجز</a>");
    expect(confirmed.html).not.toContain("افتح فامي");

    const cancelled = renderNotificationEmail({ ...base, locale: "en", kind: "booking_cancelled" });
    expect(cancelled.html).toContain("Booking cancelled");
    expect(cancelled.html).toContain(">View booking</a>");

    const reminder = renderNotificationEmail({ ...base, locale: "ar", kind: "payment_reminder" });
    expect(reminder.html).toContain("تذكير بالدفع");
    expect(reminder.text).toContain("أكمل الدفع:");

    expect(notificationEmailPresentation("provider_service_approved").cta.ar).toBe("افتح حسابك");
    expect(notificationEmailPresentation("provider_section_rejected").tone).toBe("warning");
    expect(notificationEmailPresentation("something_unknown").pill).toBeNull();
    expect(notificationEmailPresentation(null).cta.en).toBe("View details");
  });

  it("renders the details card, escapes it, and repeats it in the text part", () => {
    const email = renderNotificationEmail({
      ...base,
      locale: "ar",
      kind: "booking_confirmed",
      details: [
        { label: "الخدمة", value: "حصة تحفيظ" },
        { label: "المبلغ", value: '310 ج.م <img src=x onerror="1">' },
        { label: " ", value: "ignored" },
      ],
    });
    expect(email.html).toContain("حصة تحفيظ");
    expect(email.html).toContain("&lt;img src=x onerror=&quot;1&quot;&gt;");
    expect(email.html).not.toContain("<img src=x");
    expect(email.html.match(/<img /g)).toHaveLength(1);
    expect(email.html).not.toContain("ignored");
    expect(email.text).toContain("الخدمة: حصة تحفيظ");

    const plain = renderNotificationEmail({ ...base, locale: "ar" });
    expect(plain.html).not.toContain('class="fm-soft"');
  });

  it("mirrors the layout for English and keeps the preheader and sign-off", () => {
    const ar = renderNotificationEmail({ ...base, locale: "ar", kind: "campaign" });
    const en = renderNotificationEmail({
      ...base,
      recipientName: "Mona",
      locale: "en",
      kind: "campaign",
    });
    expect(ar.html).toContain('lang="ar" dir="rtl"');
    expect(ar.html).toContain("فريق فامي");
    expect(ar.html).toMatch(/display:none;max-height:0[^>]*>قبلت المحفظة طلبك/);
    expect(en.html).toContain('lang="en" dir="ltr"');
    expect(en.html).toContain("The Famy team");
    expect(en.html).toContain(">Learn more</a>");
    expect(en.html).toContain(
      `<img src="${ORIGIN}/email/famy-wordmark.png" width="120" height="41" alt="Famy"`,
    );
    expect(en.html).not.toContain(">F</td>");
    expect(en.html).not.toMatch(/[\u0600-\u06FF]/);
    expect(en.text).toContain("Contact support: " + ORIGIN + "/contact");
  });
});

const ALL_KINDS = [
  "booking_confirmed",
  "booking_request",
  "booking_declined",
  "booking_expired",
  "booking_cancelled",
  "booking_cancelled_by_you",
  "payment_received",
  "wallet_credited",
  "wallet_lesson_refund",
  "lesson_report_ready",
  "booking_reminder",
  "provider_onboarding_approved",
  "provider_onboarding_needs_changes",
  "provider_onboarding_rejected",
  "admin_test",
];

describe("notification email: auth design parity", () => {
  const base = {
    recipientName: "منى",
    titleAr: "تم تأكيد حجزك",
    titleEn: "Your booking is confirmed",
    bodyAr: "قبلت المحفظة طلبك",
    bodyEn: "Your provider accepted",
    deepLink: "/booking/abc",
    siteOrigin: "https://famyeg.com",
  };
  const visibleText = (html: string) =>
    html
      .replace(/<style[\s\S]*?<\/style>/g, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, " ");

  it.each(ALL_KINDS)("renders %s with one button, the logo and no raw URL", (kind) => {
    const email = renderNotificationEmail({ ...base, locale: "ar", kind });
    expect(email.subject).toBe("تم تأكيد حجزك");
    expect(email.html).toContain('src="https://famyeg.com/email/famy-wordmark.png"');
    expect(email.html).toContain("prefers-color-scheme:dark");
    expect(email.html).toContain("'Noto Kufi Arabic'");
    expect(email.html.match(/class="fm-btn" href=/g)).toHaveLength(1);
    expect(email.html).toContain("افتح الرابط من هنا");
    expect(email.html).toContain("open this link");
    expect(email.html).toContain("Your provider accepted");
    expect(visibleText(email.html)).not.toMatch(/https?:\/\//);
    expect(email.text.length).toBeGreaterThan(0);
  });

  it("escapes user data in the Arabic and English sections", () => {
    const email = renderNotificationEmail({
      ...base,
      locale: "ar",
      recipientName: "<b>x</b>",
      titleEn: "<script>alert(1)</script>",
      bodyEn: '"><img src=x>',
      bodyAr: "<i>y</i>",
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<i>y</i>");
    expect(email.html).not.toContain("<b>x</b>");
    expect(email.html).not.toContain("<img src=x>");
    expect(email.html.match(/<img /g)).toHaveLength(1);
  });

  it("omits the English section for English locale and when no English copy exists", () => {
    const en = renderNotificationEmail({ ...base, locale: "en" });
    expect(en.html).not.toContain("افتح الرابط من هنا");
    expect(en.html.match(/open this link/g)).toHaveLength(1);
    const noEn = renderNotificationEmail({ ...base, locale: "ar", titleEn: null, bodyEn: null });
    expect(noEn.html).not.toContain("open this link");
  });
});

describe("email worker", () => {
  it("sends with a per-notification idempotency key and records the message id", async () => {
    const { d, complete, recordStatus, send } = deps();
    const summary = await runEmailWorker(d);
    expect(recordStatus).toHaveBeenCalledWith(true, "famy.example");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "parent@example.com",
        idempotencyKey: expect.stringMatching(/^famy-notification-n-1-[0-9a-f]{32}$/),
      }),
    );
    expect(complete).toHaveBeenCalledWith("row-1", "sent", null, "msg_1");
    expect(summary).toMatchObject({ configured: true, sent: 1 });
  });

  it("closes rows as not_configured without a sender, and never calls Resend", async () => {
    const { d, complete, recordStatus, send } = deps({
      env: { apiKey: "re_test", from: undefined, siteOrigin: ORIGIN },
    });
    const summary = await runEmailWorker(d);
    expect(recordStatus).toHaveBeenCalledWith(false, null);
    expect(send).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith("row-1", "not_configured", "email_not_configured", null);
    expect(summary.notConfigured).toBe(1);
  });

  it("marks rows with no address as no_email", async () => {
    const { d, complete, send } = deps({}, [row({ to_email: null })]);
    await runEmailWorker(d);
    expect(send).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith("row-1", "no_email", null, null);
  });

  it("retries 429/5xx/network and stops on other 4xx", async () => {
    expect(classifySendFailure(429)).toEqual({ result: "retry", error: "resend_429" });
    expect(classifySendFailure(503)).toEqual({ result: "retry", error: "resend_503" });
    expect(classifySendFailure(null)).toEqual({ result: "retry", error: "network_error" });
    expect(classifySendFailure(422)).toEqual({ result: "dead", error: "resend_422" });

    const { d, complete } = deps({
      send: vi.fn(async () => ({ ok: false as const, status: 403 })),
    });
    await runEmailWorker(d);
    expect(complete).toHaveBeenCalledWith("row-1", "dead", "resend_403", null);
  });

  it("checks its time before each send and gives back the rows it did not reach", async () => {
    let clock = 0;
    const send = vi.fn(async () => {
      clock += TIME_BUDGET_MS / 2;
      return { ok: true as const, id: "msg_1" };
    });
    const rows = ["row-1", "row-2", "row-3", "row-4"].map((id) => row({ id }));
    const { d, complete, release } = deps({ send, now: () => clock }, rows);
    const summary = await runEmailWorker(d);
    expect(send).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls.map(([id]: unknown[]) => id)).toEqual(["row-1", "row-2"]);
    expect(release.mock.calls).toEqual([[["row-3", "row-4"]]]);
    expect(d.claimBatch).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ claimed: 4, sent: 2, retry: 0, dead: 0, released: 2 });
  });

  it("sends one email even when a slow database used up the time", async () => {
    let clock = 0;
    const recordStatus = async () => {
      clock += TIME_BUDGET_MS + 1_000;
    };
    const rows = ["row-1", "row-2", "row-3"].map((id) => row({ id }));
    const { d, complete, release } = deps({ recordStatus, now: () => clock }, rows);
    expect(await runEmailWorker(d)).toMatchObject({ claimed: 3, sent: 1, released: 2 });
    expect(complete).toHaveBeenCalledWith("row-1", "sent", null, "msg_1");
    expect(release).toHaveBeenCalledWith(["row-2", "row-3"]);
  });

  it("stops waiting for Resend and retries when it does not answer", async () => {
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort(new DOMException("timed out", "TimeoutError")));
    // Like fetch: rejects on an aborted signal, and without one never settles.
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) =>
        init.signal?.aborted ? Promise.reject(init.signal.reason) : new Promise(() => {}),
      ),
    );
    try {
      const { d, complete } = deps({ send: (message) => sendWithResend("re_test", message) });
      await runEmailWorker(d);
      expect(timeout).toHaveBeenCalledWith(SEND_TIMEOUT_MS);
      expect(complete).toHaveBeenCalledWith("row-1", "retry", "network_error", null);
    } finally {
      vi.unstubAllGlobals();
      timeout.mockRestore();
    }
  }, 2_000);

  it("gives its route more time than the longest run, and far less than the re-claim", () => {
    const config = readFileSync("vite.config.ts", "utf8");
    const seconds = /"\/api\/notifications\/email-worker":\s*\{\s*maxDuration:\s*(\d+)/.exec(
      config,
    );
    const bookingLookupMs = 3 * 5_000;
    // The first email of a run may start late, after a full lookup. The rest is for the database.
    expect(Number(seconds?.[1]) * 1000).toBeGreaterThan(
      TIME_BUDGET_MS + bookingLookupMs + SEND_TIMEOUT_MS,
    );
    // A run gives rows back as its own, so it must be over long before another can claim them.
    const route = readFileSync("src/routes/api.notifications.email-worker.ts", "utf8");
    const reclaimMinutes = Number(/p_stale_minutes:\s*(\d+)/.exec(route)?.[1]);
    expect(Number(seconds?.[1])).toBeLessThanOrEqual((reclaimMinutes * 60) / 2);
  });

  it("reads the sender domain only from a full address", () => {
    expect(senderDomain("Famy <notifications@mail.famy.app>")).toBe("mail.famy.app");
    expect(senderDomain("notifications@famy.app")).toBe("famy.app");
    expect(senderDomain("Famy")).toBeNull();
    expect(senderDomain(undefined)).toBeNull();
  });
});

describe("admin notification helpers", () => {
  it("maps stored error codes to readable reasons", () => {
    expect(errorKey("receipt:InvalidCredentials")).toBe("invalidCredentials");
    expect(errorKey("receipt:DeviceNotRegistered")).toBe("deviceNotRegistered");
    expect(errorKey("receipt:Weird")).toBe("receiptOther");
    expect(errorKey("web_push_not_configured")).toBe("webNotConfigured");
    expect(errorKey("resend_403")).toBe("emailRejected");
    expect(errorKey("resend_429")).toBe("emailServiceDown");
    expect(errorKey("expo_http_500")).toBe("serviceDown");
    expect(errorKey("something_new")).toBe("other");
  });

  it("offers a resend only where it can help", () => {
    expect(isRetryable({ channel: "push", status: "no_device" })).toBe(true);
    expect(isRetryable({ channel: "push", status: "sent" })).toBe(false);
    expect(isRetryable({ channel: "email", status: "not_configured" })).toBe(true);
    expect(isRetryable({ channel: "in_app", status: "unread" })).toBe(false);
    expect(notificationStatusTone("dead")).toBe("bad");
    expect(notificationStatusTone("no_device")).toBe("warn");
  });
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("status pill contrast", () => {
  it.each(["success", "warning", "neutral", "brand"] as const)(
    "%s is at least 4.5:1 in light and dark mode",
    (tone) => {
      expect(contrast(PILL_TONES[tone].fg, PILL_TONES[tone].bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(PILL_TONES_DARK[tone].fg, PILL_TONES_DARK[tone].bg)).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );

  it("emits the dark-mode override for each tone", () => {
    const email = renderNotificationEmail({
      locale: "ar",
      recipientName: null,
      titleAr: "ت",
      titleEn: null,
      bodyAr: null,
      bodyEn: null,
      deepLink: null,
      siteOrigin: ORIGIN,
      kind: "booking_confirmed",
    });
    expect(email.html).toContain('class="fm-pill-success"');
    expect(email.html).toContain(".fm-pill-success{background:#12301f !important");
  });
});
