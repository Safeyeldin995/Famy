import { useTranslation } from "react-i18next";
import { formatOtpExpiryClock, formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";

/** Issue68-only: OTP countdown copy without pulling OtpService / server OTP modules into the browser bundle. */
export function OtpCountdownProbe() {
  const { t, i18n } = useTranslation();
  const resendAvailableIn = 28;
  const otpExpiresIn = 300;

  return (
    <div data-testid="issue68-otp-ui-probe" dir={i18n.dir()}>
      <p className="text-sm font-semibold text-muted-foreground">
        {t("auth.codeExpiresIn", { time: formatOtpExpiryClock(otpExpiresIn) })}
      </p>
      <p className="mt-2 text-sm font-semibold text-muted-foreground">
        {t("auth.resendIn", { time: formatOtpSecondsDuration(resendAvailableIn, t) })}
      </p>
    </div>
  );
}
