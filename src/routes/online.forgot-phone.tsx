import { createFileRoute } from "@tanstack/react-router";
import { Forgot } from "@/pages/auth.forgot";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";
import { siteHeadPrivate, siteLanguage } from "@/lib/site/seo";

/**
 * Phone-account password reset on the website: code by SMS → `/online/otp` →
 * `/online/set-password` → back to the online page the user came from.
 */
export const Route = createFileRoute("/online/forgot-phone")({
  head: ({ matches }) =>
    siteHeadPrivate(
      "/online/forgot-phone",
      {
        ar: {
          title: "استعادة كلمة المرور | فامي",
          description: "أدخل رقم هاتفك لتصلك رسالة برمز التحقق وتضع كلمة مرور جديدة",
        },
        en: {
          title: "Reset password | Famy",
          description: "Enter your phone number to get a code and set a new password.",
        },
      },
      siteLanguage(matches),
    ),
  validateSearch: (search: Record<string, unknown> = {}): { phone?: string } => ({
    phone: typeof search.phone === "string" ? search.phone : undefined,
  }),
  component: OnlineForgotPhone,
});

function OnlineForgotPhone() {
  const { phone } = Route.useSearch();
  return (
    <Forgot
      backPath={ONLINE_WEB_ROUTE_IDS.login}
      otpPath={ONLINE_WEB_ROUTE_IDS.otp}
      signupPath={ONLINE_WEB_ROUTE_IDS.login}
      initialPhone={phone ?? ""}
    />
  );
}
