import { createFileRoute, redirect } from "@tanstack/react-router";
import { Otp } from "@/pages/otp";

export const Route = createFileRoute("/otp")({
  beforeLoad: async () => {
    // Loaded on demand so the OTP service stays out of the main chunk (public pages never use it).
    const { otpService } = await import("@/lib/otp/OtpService");
    const context = await otpService.getOtpScreenContext();
    if (!context.ok) {
      throw redirect({ to: context.redirect, replace: true });
    }
    return { otpContext: context };
  },
  component: Otp,
});
