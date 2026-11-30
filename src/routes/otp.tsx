import { createFileRoute, redirect } from "@tanstack/react-router";
import { otpService } from "@/lib/otp/OtpService";
import { Otp } from "@/pages/otp";

export const Route = createFileRoute("/otp")({
  beforeLoad: async () => {
    const context = await otpService.getOtpScreenContext();
    if (!context.ok) {
      throw redirect({ to: context.redirect, replace: true });
    }
    return { otpContext: context };
  },
  component: Otp,
});
