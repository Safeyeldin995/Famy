import { createFileRoute, redirect } from "@tanstack/react-router";
import { OtpScreen } from "@/pages/otp";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";

export const Route = createFileRoute("/online/otp")({
  beforeLoad: async () => {
    // Loaded on demand so the OTP service stays out of the main chunk (public pages never use it).
    const { otpService } = await import("@/lib/otp/OtpService");
    const context = await otpService.getOtpScreenContext();
    if (!context.ok) {
      throw redirect({
        to:
          context.redirect === "/auth/forgot"
            ? ONLINE_WEB_ROUTE_IDS.forgotPhone
            : ONLINE_WEB_ROUTE_IDS.login,
        replace: true,
      });
    }
    return { otpContext: context };
  },
  component: OnlineOtp,
});

function OnlineOtp() {
  const { otpContext } = Route.useRouteContext();
  return (
    <OtpScreen
      otpContext={otpContext}
      loginPath={ONLINE_WEB_ROUTE_IDS.login}
      setPasswordPath={ONLINE_WEB_ROUTE_IDS.setPassword}
      forgotPath={ONLINE_WEB_ROUTE_IDS.forgotPhone}
    />
  );
}