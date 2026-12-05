import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getRequestBearerUserId } from "@/lib/auth/requestAuth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const BodySchema = z.object({
  phone: z.string().min(1).max(40),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  idToken: z.string().min(20).max(8000).optional(),
});

/** App: check the OTP and mark the signed-in user's contact phone verified. */
export const Route = createFileRoute("/api/mobile/phone/verify")({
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
          const { verifyContactPhoneOtp } = await import("@/lib/otp/contactPhoneVerify.server");
          const result = await verifyContactPhoneOtp({ userId, ...parsed });
          return json(result, result.ok ? 200 : result.error === "failed" ? 500 : 400);
        } catch {
          console.error("[mobile.phone.verify] failed");
          return json({ ok: false, error: "failed" }, 500);
        }
      },
    },
  },
});
