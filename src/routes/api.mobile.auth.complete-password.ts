import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isPasswordValid } from "@/lib/auth/passwordRule";
import { AVATAR_STYLES } from "@/lib/avatar/avatarStyle";
import { mobileJson, runWithMobileAuthCookies } from "@/lib/mobile/mobileJson.server";
import { completePasswordSetupHandler } from "@/lib/otp/otpHandlers.server";

const BodySchema = z.object({
  password: z.string().refine(isPasswordValid),
  /** «النوع» chosen at sign-up; optional so older app builds keep working. */
  avatarStyle: z.enum(AVATAR_STYLES).optional(),
});

export const Route = createFileRoute("/api/mobile/auth/complete-password")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return mobileJson({ ok: false, error: "invalid_request" }, 400);
        }

        try {
          const { result, intents } = await runWithMobileAuthCookies(() =>
            completePasswordSetupHandler(parsed),
          );
          if (!result.ok) {
            const status =
              result.error === "authorization_missing"
                ? 401
                : result.error === "restart_required"
                  ? 409
                  : 400;
            return mobileJson(result, status, intents);
          }
          return mobileJson(result, 200, intents);
        } catch {
          console.error("[mobile.auth.complete-password] failed");
          return mobileJson({ ok: false, error: "password_failed" }, 500);
        }
      },
    },
  },
});
