import { useTranslation } from "react-i18next";

export function AdminCustomerNotes({ notes }: { notes?: string | null }) {
  const { t } = useTranslation();
  const text = notes?.trim();
  if (!text) return null;

  return (
    <div className="mb-3 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("admin.bookings.customerNotes")}
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words">{text}</p>
    </div>
  );
}
