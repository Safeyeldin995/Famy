import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getRequestBearerUserId } from "@/lib/auth/requestAuth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const BodySchema = z.object({ phone: z.string().min(1).max(40) });

/** App: send the OTP that verifies the signed-in user's contact phone. */
export const Route = createFileRoute("/api/mobile/phone/send")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }
        const userId = await getRequestBearerUserId();
        if (!userId) return json({ ok: false, error: "unauthorized" }, 401);
        try {
          const { sendContactPhoneOtp } = await import("@/lib/otp/contactPhoneVerify.server");
          const result = await sendContactPhoneOtp({
            userId,
            phone: parsed.phone,
            userAgent: request.headers.get("user-agent"),
          });
          if (result.ok) return json(result);
          const status = result.error === "rate_limited" ? 429 : result.error === "delivery_failed" ? 503 : 400;
          return json(result, status);
        } catch {
          console.error("[mobile.phone.send] failed");
          return json({ ok: false, error: "delivery_failed" }, 503);
        }
      },
    },
  },
});
