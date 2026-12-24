import { describe, expect, it, vi } from "vitest";
import { renderNotificationEmail, safeUnsubscribeUrl } from "../notificationEmailTemplate";
import {
  listUnsubscribeHeaders,
  runEmailWorker,
  sendWithResend,
  type ClaimedEmailRow,
  type EmailWorkerDeps,
} from "../notificationEmailWorker.server";
import {
  createUnsubscribeToken,
  unsubscribeUrl,
  verifyUnsubscribeToken,
} from "../unsubscribeToken.server";
import { renderParentGuardianEmail } from "../parentGuardianEmail.server";

const FONTS = "https://fonts.googleapis.com/css2?";
const ORIGIN = "https://famyeg.com";
const USER = "4b1d7f0e-2c3a-4f5e-9a8b-1c2d3e4f5a6b";
const ENV = { AUTH_INTENT_SECRET: "test-secret-value" } as NodeJS.ProcessEnv;

describe("unsubscribe tokens", () => {
  it("round-trips a user id and rejects tampering", () => {
    const token = createUnsubscribeToken(USER, ENV)!;
    expect(token).toMatch(new RegExp(`^${USER}\\.`));
    expect(verifyUnsubscribeToken(token, ENV)).toBe(USER);
    const otherUser = "00000000-0000-4000-8000-000000000000";
    expect(verifyUnsubscribeToken(`${otherUser}.${token.split(".")[1]}`, ENV)).toBeNull();
    expect(verifyUnsubscribeToken(`${token}x`, ENV)).toBeNull();
    expect(
      verifyUnsubscribeToken(token, { AUTH_INTENT_SECRET: "other" } as NodeJS.ProcessEnv),
    ).toBeNull();
    expect(verifyUnsubscribeToken("", ENV)).toBeNull();
    expect(verifyUnsubscribeToken("not-a-token", ENV)).toBeNull();
  });

  it("gives no token without a server secret, and never puts the secret in the token", () => {
    expect(createUnsubscribeToken(USER, {} as NodeJS.ProcessEnv)).toBeNull();
    expect(createUnsubscribeToken("not-a-uuid", ENV)).toBeNull();
    expect(createUnsubscribeToken(USER, ENV)).not.toContain("test-secret-value");
  });

  it("builds a famyeg.com link", () => {
    expect(unsubscribeUrl(`${ORIGIN}/`, "a.b")).toBe(
      `${ORIGIN}/api/notifications/unsubscribe?token=a.b`,
    );
  });
});

describe("notification email content", () => {
  const base = {
    locale: "ar" as const,
    recipientName: "منى",
    titleAr: "حجزك اتأكد",
    titleEn: "Booking confirmed",
    bodyAr: "المدرس قبل الحصة",
    bodyEn: null,
    deepLink: "/booking/abc",
    siteOrigin: ORIGIN,
  };

  it("has a preheader, an unsubscribe link, and an Arabic footer with no trailing period", () => {
    const link = unsubscribeUrl(ORIGIN, createUnsubscribeToken(USER, ENV)!);
    const email = renderNotificationEmail({ ...base, unsubscribeUrl: link });
    expect(email.html).toContain('lang="ar" dir="rtl"');
    expect(email.html).toContain("<title>حجزك اتأكد</title>");
    expect(email.html).toContain("display:none;max-height:0");
    expect(email.html).toContain(link);
    expect(email.html).toContain("إيقاف رسائل البريد");
    expect(email.text).toContain(`إيقاف رسائل البريد: ${link}`);
    expect(email.html).not.toMatch(/الإشعارات\.</);
    expect(email.text).not.toMatch(/الإشعارات\.$/m);
  });

  it("only links to famyeg.com", () => {
    const email = renderNotificationEmail({
      ...base,
      unsubscribeUrl: unsubscribeUrl(ORIGIN, "a.b"),
    });
    const hrefs = [...email.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs)
      expect(href.startsWith(`${ORIGIN}/`) || href.startsWith(FONTS)).toBe(true);
  });

  it("drops an unsubscribe link that is not ours", () => {
    expect(
      safeUnsubscribeUrl("https://evil.example/api/notifications/unsubscribe?token=x", ORIGIN),
    ).toBeNull();
    expect(safeUnsubscribeUrl(`${ORIGIN}/other?token=x`, ORIGIN)).toBeNull();
    expect(
      safeUnsubscribeUrl(`${ORIGIN}/api/notifications/unsubscribe?token="x`, ORIGIN),
    ).toBeNull();
    const email = renderNotificationEmail({ ...base, unsubscribeUrl: "https://evil.example/u" });
    expect(email.html).not.toContain("evil.example");
  });
});

function row(): ClaimedEmailRow {
  return {
    id: "row-1",
    notification_id: "n-1",
    recipient_user_id: USER,
    attempts: 0,
    to_email: "parent@example.com",
    recipient_name: null,
    locale: "ar",
    type: "booking_confirmed",
    title_ar: "حجزك اتأكد",
    title_en: null,
    body_ar: null,
    body_en: null,
    deep_link: null,
  };
}

describe("parent guardian email design v2", () => {
  it("has a specific button, a details card, a secondary link and an English block", () => {
    const email = renderParentGuardianEmail({
      studentName: "يوسف <b>",
      flagLink: "https://famyeg.com/parent-guardian/flag?token=t",
      downloadLink: "https://famyeg.com/#download",
    });
    expect(email.html).toContain('lang="ar" dir="rtl"');
    expect(email.html).toContain(">حمل تطبيق فامي</a>");
    expect(email.html).toContain("<v:roundrect");
    expect(email.html).toContain("يوسف &lt;b&gt;");
    expect(email.html).not.toContain("<b>");
    expect(email.html).toContain('href="https://famyeg.com/parent-guardian/flag?token=t"');
    expect(email.html).toContain("This is not my child");
    expect(email.html).toContain('href="https://famyeg.com/contact"');
    expect(email.text).toContain("https://famyeg.com/#download");
  });
});

describe("email worker unsubscribe headers", () => {
  it("sends RFC 8058 one-click headers with the recipient's signed link", async () => {
    const send = vi.fn(async () => ({ ok: true as const, id: "msg_1" }));
    const batches = [[row()], []];
    const deps: EmailWorkerDeps = {
      claimBatch: vi.fn(async () => batches.shift() ?? []),
      complete: vi.fn(async () => {}),
      release: vi.fn(async () => {}),
      recordStatus: vi.fn(async () => {}),
      send,
      env: { apiKey: "re_test", from: "فامي <noreply@famyeg.com>", siteOrigin: ORIGIN },
      unsubscribeUrlFor: (userId) => unsubscribeUrl(ORIGIN, createUnsubscribeToken(userId, ENV)!),
    };
    await runEmailWorker(deps);
    const message = (send.mock.calls[0] as unknown as [Parameters<EmailWorkerDeps["send"]>[0]])[0];
    expect(message.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(message.headers?.["List-Unsubscribe"]).toMatch(
      new RegExp(`^<${ORIGIN}/api/notifications/unsubscribe\\?token=${USER}\\.`),
    );
    expect(message.html).toContain("إيقاف رسائل البريد");
  });

  it("sends no header when no signed link is available", () => {
    expect(listUnsubscribeHeaders(null)).toBeUndefined();
  });

  it("passes the headers to Resend and requests no tracking", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await sendWithResend("re_test", {
        from: "a@famyeg.com",
        to: "b@example.com",
        subject: "s",
        html: "<p>h</p>",
        text: "h",
        idempotencyKey: "k",
        headers: listUnsubscribeHeaders(`${ORIGIN}/api/notifications/unsubscribe?token=a.b`),
      });
      const body = JSON.parse(
        (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
      );
      expect(body.headers["List-Unsubscribe"]).toBe(
        `<${ORIGIN}/api/notifications/unsubscribe?token=a.b>`,
      );
      expect(JSON.stringify(body)).not.toMatch(/track/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("parent guardian email", () => {
  it("is a full Arabic-first document with a text part, escaped names and only our links", () => {
    const email = renderParentGuardianEmail({
      studentName: "<b>سارة</b>",
      flagLink: `${ORIGIN}/parent-guardian/flag?token=t1`,
      downloadLink: `${ORIGIN}/#download`,
    });
    expect(email.html).toContain('lang="ar" dir="rtl"');
    expect(email.html).toContain("<title>");
    expect(email.html).toContain("display:none;max-height:0");
    expect(email.html).not.toContain("<b>سارة</b>");
    expect(email.text).toContain(`${ORIGIN}/parent-guardian/flag?token=t1`);
    expect(email.text).toContain(`${ORIGIN}/#download`);
    const hrefs = [...email.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs)
      expect(href.startsWith(`${ORIGIN}/`) || href.startsWith(FONTS)).toBe(true);
    // Arabic sentences end without a period.
    expect(
      email.text.split("\n").filter((l) => /[؀-ۿ]$/.test(l.replace(/\.$/, "")) && l.endsWith(".")),
    ).toEqual([]);
  });
});
