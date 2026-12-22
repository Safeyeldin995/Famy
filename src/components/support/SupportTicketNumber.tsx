import { useState } from "react";
import { useTranslation } from "react-i18next";

/** «رقم البلاغ» with a copy button, shown after a support ticket is sent. */
export function SupportTicketNumber({ ticketNumber }: { ticketNumber: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="space-y-2 rounded-xl bg-[var(--site-soft,#f4f6f8)] p-4">
      <p className="text-pro-14 font-bold">{t("helpC.reportSent")}</p>
      <p className="text-pro-16 font-extrabold">
        {t("helpC.reportNumberLabel")}{" "}
        <span dir="ltr" data-testid="support-ticket-number" className="tabular-nums">
          {ticketNumber}
        </span>
      </p>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(ticketNumber);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
        className="focus-ring inline-flex min-h-11 items-center rounded-full border border-[var(--site-line)] bg-white px-4 text-pro-14 font-bold"
      >
        {copied ? t("helpC.reportCopied") : t("helpC.reportCopy")}
      </button>
    </div>
  );
}
