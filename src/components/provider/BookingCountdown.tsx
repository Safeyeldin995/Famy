import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BookingExpirySettings } from "@/lib/booking/pending-expiry";
import { bookingCountdownLabel } from "@/lib/provider/workScreenPresentation";

export function BookingCountdown({
  createdAt,
  startAt,
  settings,
}: {
  createdAt: string;
  startAt: string;
  settings?: BookingExpirySettings;
}) {
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const label = now
    ? bookingCountdownLabel(createdAt, startAt, settings, now, i18n.language, t)
    : null;
  return label ? (
    <span
      className="rounded-full bg-warning/10 px-2.5 py-1 text-pro-12 font-bold text-warning-text"
      data-testid="respond-within"
    >
      {label}
    </span>
  ) : null;
}
