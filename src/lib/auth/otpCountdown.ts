import type { TFunction } from "i18next";
import { formatNumber } from "@/lib/format";
import { waitDuration } from "@/lib/auth/waitDuration";

/**
 * Wait time for OTP resend and rate limits: seconds under a minute, then minutes, then
 * hours and minutes («حاول مرة تانية بعد 51 دقيقة», not «بعد 3017 ثانية»).
 */
export function formatOtpSecondsDuration(seconds: number, t: TFunction): string {
  const wait = waitDuration(seconds);
  const params =
    wait.key === "auth.durationSeconds"
      ? { ...wait.params, formatted: formatNumber(Number(wait.params.count)) }
      : wait.params;
  return t(wait.key, params);
}

function formatTwoDigitSeconds(secs: number): string {
  if (secs >= 10) return formatNumber(secs);
  return `${formatNumber(0)}${formatNumber(secs)}`;
}

/** Localized mm:ss display for OTP expiry (locale numerals throughout). */
export function formatOtpExpiryClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${formatNumber(minutes)}:${formatTwoDigitSeconds(secs)}`;
}
