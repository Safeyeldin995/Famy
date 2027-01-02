/**
 * «حاول مرة تانية بعد …» copy for OTP cooldowns and rate limits. Under a minute it counts
 * seconds; under an hour, minutes (rounded up); beyond that, hours and minutes. Arabic
 * locale strings read the *Ar params and English ones the *En params, so the same call
 * works in both languages. Pure: shared by the website and the app.
 */

function arabicCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function arabicSecondsLabel(n: number): string {
  return arabicCount(n, "ثانية", "ثانيتين", "ثوان", "ثانية");
}

export function arabicMinutesLabel(n: number): string {
  return arabicCount(n, "دقيقة واحدة", "دقيقتين", "دقائق", "دقيقة");
}

export function arabicHoursLabel(n: number): string {
  return arabicCount(n, "ساعة", "ساعتين", "ساعات", "ساعة");
}

function englishLabel(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export type WaitDuration = {
  key: "auth.durationSeconds" | "auth.waitMinutes" | "auth.waitHours" | "auth.waitHoursMinutes";
  params: Record<string, string | number>;
};

export function waitDuration(totalSeconds: number): WaitDuration {
  const seconds = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  if (seconds < 60) {
    return {
      key: "auth.durationSeconds",
      params: {
        formatted: String(seconds),
        count: seconds,
        secondsAr: arabicSecondsLabel(seconds),
        secondsEn: englishLabel(seconds, "second"),
      },
    };
  }
  const totalMinutes = Math.ceil(seconds / 60);
  if (totalMinutes < 60) {
    return {
      key: "auth.waitMinutes",
      params: {
        minutesAr: arabicMinutesLabel(totalMinutes),
        minutesEn: englishLabel(totalMinutes, "minute"),
      },
    };
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hourParams = { hoursAr: arabicHoursLabel(hours), hoursEn: englishLabel(hours, "hour") };
  if (minutes === 0) return { key: "auth.waitHours", params: hourParams };
  return {
    key: "auth.waitHoursMinutes",
    params: {
      ...hourParams,
      minutesAr: arabicMinutesLabel(minutes),
      minutesEn: englishLabel(minutes, "minute"),
    },
  };
}
