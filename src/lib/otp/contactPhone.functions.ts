/**
 * Website: verify the signed-in user's contact phone by OTP.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const SendSchema = z.object({ phone: z.string().min(1).max(40) });
const VerifySchema = z.object({
  phone: z.string().min(1).max(40),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  idToken: z.string().min(20).max(8000).optional(),
});

export const sendContactPhoneOtpFn = createServerFn({ method: "POST" })
  .inputValidator((d) => SendSchema.parse(d))
  .handler(async ({ data }) => {
    const { getRequestBearerUserId } = await import("@/lib/auth/requestAuth.server");
    const { sendContactPhoneOtp } = await import("@/lib/otp/contactPhoneVerify.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const request = getRequest();
    return sendContactPhoneOtp({
      userId: await getRequestBearerUserId(),
      phone: data.phone,
      userAgent: request?.headers.get("user-agent") ?? null,
    });
  });

export const verifyContactPhoneOtpFn = createServerFn({ method: "POST" })
  .inputValidator((d) => VerifySchema.parse(d))
  .handler(async ({ data }) => {
    const { getRequestBearerUserId } = await import("@/lib/auth/requestAuth.server");
    const { verifyContactPhoneOtp } = await import("@/lib/otp/contactPhoneVerify.server");
    return verifyContactPhoneOtp({
      userId: await getRequestBearerUserId(),
      phone: data.phone,
      code: data.code,
      idToken: data.idToken,
    });
  });
