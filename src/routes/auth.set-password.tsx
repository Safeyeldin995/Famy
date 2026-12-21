import { createFileRoute, redirect } from "@tanstack/react-router";
import { AuthSetPasswordRoute } from "@/pages/auth.set-password";

export const Route = createFileRoute("/auth/set-password")({
  beforeLoad: async () => {
    // Loaded on demand so the OTP service stays out of the main chunk (public pages never use it).
    const { otpService } = await import("@/lib/otp/OtpService");
    const context = await otpService.getSetPasswordContext();
    if (!context.ok) {
      throw redirect({ to: context.redirect, replace: true });
    }
    return { setPasswordContext: context };
  },
  component: AuthSetPasswordRoute,
});
