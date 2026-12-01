/** OTP timer copy for mobile (no web-only @/lib/format imports). */
import { waitDuration } from "@shared/auth/waitDuration";

/** Seconds under a minute, then minutes, then hours and minutes (see waitDuration). */
export function formatOtpSecondsDuration(
  seconds: number,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const wait = waitDuration(seconds);
  return t(wait.key, wait.params);
}

export function formatOtpExpiryClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${minutes}:${secs < 10 ? "0" : ""}${secs}`;
}
