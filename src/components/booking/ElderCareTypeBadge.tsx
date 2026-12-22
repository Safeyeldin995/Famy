import { useTranslation } from "react-i18next";
import { elderCareTypeLabelKey, type ElderCareProviderType } from "@/lib/booking/elderCareDetails";

/** Shows «ممرض / ممرضة» or «مرافق / مرافقة» on elder-care provider cards and profiles. */
export function ElderCareTypeBadge({
  careType,
  gender,
  className = "",
}: {
  careType: ElderCareProviderType | null | undefined;
  gender?: string | null;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!careType) return null;
  return (
    <span
      data-testid="elder-care-type-badge"
      className={`inline-flex items-center rounded-full bg-brand/10 px-2.5 py-0.5 text-pro-12 font-bold text-brand-text ${className}`}
    >
      {t(elderCareTypeLabelKey(careType, gender))}
    </span>
  );
}

/** Companion bookings: what a companion does not do, and who to call in an emergency. */
export function CompanionCareNotice({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p
      role="note"
      data-testid="elder-care-companion-notice"
      className={`rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm text-foreground ${className}`}
    >
      {t("elderCareBooking.companionNotice")}
    </p>
  );
}
