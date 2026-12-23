import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { respondWithinLabel, type BookingExpirySettings } from "@/lib/booking/pending-expiry";

export function BookAnotherProviderLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Link to={"/home"} className={className} data-testid="book-another-provider">
      {t("bookingDetail.bookAnotherProvider")}
    </Link>
  );
}

export function RespondWithinHint({
  createdAt,
  startAt,
  settings,
}: {
  createdAt: Date | string;
  startAt: Date | string;
  settings?: BookingExpirySettings;
}) {
  const { t } = useTranslation();
  return (
    <p className="text-pro-12 font-bold text-warning-text" data-testid="respond-within">
      {respondWithinLabel(createdAt, startAt, t, settings)}
    </p>
  );
}
