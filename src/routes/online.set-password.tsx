import { createFileRoute, redirect } from "@tanstack/react-router";
import { SetPasswordScreen } from "@/pages/auth.set-password";
import { consumeOnlineWebReturnTo } from "@/lib/web/onlineWebReturnTo";
import { safeOnlineWebReturnTo } from "@/lib/web/onlineWebSession";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";

export const Route = createFileRoute("/online/set-password")({
  beforeLoad: async () => {
    // Loaded on demand so the OTP service stays out of the main chunk (public pages never use it).
    const { otpService } = await import("@/lib/otp/OtpService");
    const context = await otpService.getSetPasswordContext();
    if (!context.ok) {
      throw redirect({ to: "/online/login", search: { returnTo: undefined }, replace: true });
    }
    return { setPasswordContext: context };
  },
  component: OnlineSetPassword,
});

function OnlineSetPassword() {
  const { setPasswordContext } = Route.useRouteContext();
  return (
    <SetPasswordScreen
      setPasswordContext={setPasswordContext}
      customerSuccessPath={safeOnlineWebReturnTo(consumeOnlineWebReturnTo(), ONLINE_WEB_ROUTE_IDS.tutors)}
      providerSuccessPath={ONLINE_WEB_ROUTE_IDS.home}
      loginPath={ONLINE_WEB_ROUTE_IDS.login}
      forgotPath={ONLINE_WEB_ROUTE_IDS.forgotPhone}
    />
  );
}