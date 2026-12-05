import { createFileRoute } from "@tanstack/react-router";
import { escapeHtml } from "@/lib/email/notificationEmailTemplate";
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribeToken.server";

/**
 * One-click unsubscribe for notification emails (RFC 8058).
 *
 * - POST (from the mail client's one-click button, or the button on the GET
 *   page) turns the user's notification emails off.
 * - GET only shows a confirmation page with that button: link scanners open
 *   GET links, so a GET never changes anything.
 *
 * The signed token names the user. Push, in-app notifications and sign-in
 * emails are not affected.
 */

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

type PageState = "confirm" | "done" | "invalid" | "error";

const COPY: Record<PageState, { ar: string; en: string }> = {
  confirm: {
    ar: "هل تريد إيقاف رسائل البريد الخاصة بإشعارات فامي؟ ستبقى الإشعارات داخل التطبيق مفعلة",
    en: "Stop Famy notification emails? In-app notifications stay on",
  },
  done: {
    ar: "تم إيقاف رسائل البريد الخاصة بالإشعارات، ويمكنك إعادة تفعيلها من الإعدادات ثم الإشعارات",
    en: "Done, notification emails are off. You can turn them back on in Settings, Notifications",
  },
  invalid: {
    ar: "هذا الرابط لا يعمل، ويمكنك إيقاف رسائل البريد من الإعدادات ثم الإشعارات",
    en: "This link is not valid. You can turn emails off in Settings, Notifications",
  },
  error: {
    ar: "حدثت مشكلة، حاول مرة أخرى بعد قليل",
    en: "Something went wrong, please try again shortly",
  },
};

function page(state: PageState, token: string | null, status = 200): Response {
  const copy = COPY[state];
  const action = token
    ? `/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`
    : "/api/notifications/unsubscribe";
  const form =
    state === "confirm"
      ? `<form method="post" action="${escapeHtml(action)}"><input type="hidden" name="List-Unsubscribe" value="One-Click"><button type="submit">إيقاف رسائل البريد · Unsubscribe</button></form>`
      : "";
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>فامي · Famy</title>
<style>body{margin:0;background:#f6f3f5;font-family:Almarai,Tahoma,'Segoe UI',Arial,sans-serif;color:#1f1419}main{max-width:480px;margin:40px auto;background:#fff;border-radius:16px;overflow:hidden}header{background:#d40c60;color:#fff;font-weight:700;font-size:20px;padding:16px 24px}section{padding:24px;line-height:1.8}p{margin:0 0 12px}.en{direction:ltr;text-align:left;color:#6f6168;font-size:14px}button{background:#d40c60;color:#fff;border:0;border-radius:999px;padding:12px 22px;font-weight:700;font-size:15px;cursor:pointer;margin-top:8px}</style>
</head>
<body><main><header>فامي</header><section><p>${escapeHtml(copy.ar)}</p><p class="en">${escapeHtml(copy.en)}</p>${form}</section></main></body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

function tokenFrom(request: Request): string | null {
  return new URL(request.url).searchParams.get("token");
}

export const Route = createFileRoute("/api/notifications/unsubscribe")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = tokenFrom(request);
        if (!verifyUnsubscribeToken(token)) return page("invalid", null, 400);
        return page("confirm", token);
      },
      POST: async ({ request }) => {
        const token = tokenFrom(request);
        const userId = verifyUnsubscribeToken(token);
        if (!userId) return page("invalid", null, 400);

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as unknown as RpcClient;
        const res = await admin.rpc("email_unsubscribe_user", { p_user_id: userId });
        if (res.error) {
          console.error("[api.notifications.unsubscribe] failed");
          return page("error", token, 500);
        }
        // A deleted account has nothing left to unsubscribe; report success.
        return page("done", null);
      },
    },
  },
});
