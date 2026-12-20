import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getRequestBearerUserId } from "@/lib/auth/requestAuth.server";
import type { CaptureAppleTokenResult } from "@/lib/auth/appleSignInTokens.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const BodySchema = z.object({
  authorizationCode: z.string().min(10).max(2048),
});

const STATUS_BY_ERROR: Record<Exclude<CaptureAppleTokenResult, { ok: true }>["error"], number> = {
  not_configured: 503,
  not_apple_user: 400,
  identity_mismatch: 400,
  exchange_failed: 502,
  store_failed: 500,
};

/**
 * App (iOS, Sign in with Apple): exchange Apple's one-time authorization code
 * for a refresh token and keep it server-side, so account deletion can revoke
 * it (issue #509). The response never contains the token.
 */
export const Route = createFileRoute("/api/mobile/apple-token")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const userId = await getRequestBearerUserId();
        if (!userId) return json({ ok: false, error: "unauthorized" }, 401);
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }
        try {
          const [{ captureAppleSignInToken }, { supabaseAdmin }] = await Promise.all([
            import("@/lib/auth/appleSignInTokens.server"),
            import("@/integrations/supabase/client.server"),
          ]);
          const result = await captureAppleSignInToken({
            admin: supabaseAdmin,
            userId,
            authorizationCode: parsed.authorizationCode,
          });
          if (result.ok) return json({ ok: true });
          return json({ ok: false, error: result.error }, STATUS_BY_ERROR[result.error]);
        } catch {
          console.error("[mobile.apple-token] failed");
          return json({ ok: false, error: "failed" }, 500);
        }
      },
    },
  },
});
