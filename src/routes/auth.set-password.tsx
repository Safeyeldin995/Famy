import { createFileRoute, redirect } from "@tanstack/react-router";
import { otpService } from "@/lib/otp/OtpService";
import { AuthSetPasswordRoute } from "@/pages/auth.set-password";

export const Route = createFileRoute("/auth/set-password")({
  beforeLoad: async () => {
    const context = await otpService.getSetPasswordContext();
    if (!context.ok) {
      throw redirect({ to: context.redirect, replace: true });
    }
    return { setPasswordContext: context };
  },
  component: AuthSetPasswordRoute,
});
