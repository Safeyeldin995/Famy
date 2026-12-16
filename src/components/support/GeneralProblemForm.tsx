import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateSupportTicket } from "@/lib/db/case-queries";
import {
  GENERAL_TICKET_CATEGORIES,
  generalTicketErrorKey,
  supportTicketNumber,
  type GeneralTicketCategory,
} from "@/lib/support/generalTicket";

const MIN_DESCRIPTION = 10;

/** «الإبلاغ عن مشكلة» without a booking: opens a general support ticket. */
export function GeneralProblemForm() {
  const { t } = useTranslation();
  const create = useCreateSupportTicket();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<GeneralTicketCategory>("app_issue");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ticketNumber, setTicketNumber] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const valid = text.trim().length >= MIN_DESCRIPTION;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="focus-ring inline-flex min-h-12 items-center rounded-full border border-[var(--site-line)] bg-white px-6 text-pro-16 font-extrabold"
      >
        {t("helpC.reportIssue")}
      </button>
    );
  }

  const close = () => {
    setOpen(false);
    setText("");
    setError(null);
    setTicketNumber(null);
    setCopied(false);
  };

  return (
    <form
      className="max-w-xl space-y-4 rounded-2xl border border-[var(--site-line)] bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        setError(null);
        try {
          const id = await create.mutateAsync({
            bookingId: null,
            category,
            subject: t(`helpC.reportCategories.${category}`),
            description: text.trim(),
          });
          setTicketNumber(supportTicketNumber(id));
        } catch (err) {
          setError(t(generalTicketErrorKey(err)));
        }
      }}
    >
      <h2 className="text-pro-18 font-extrabold">{t("helpC.reportIssue")}</h2>
      {ticketNumber ? (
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
      ) : (
        <>
          <p className="text-pro-14 text-muted-foreground">{t("helpC.reportHint")}</p>
          <fieldset className="space-y-2">
            <legend className="text-pro-14 font-bold">{t("helpC.reportCategoryLabel")}</legend>
            <div className="flex flex-wrap gap-2">
              {GENERAL_TICKET_CATEGORIES.map((c) => (
                <label
                  key={c}
                  className="focus-within:ring-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-[var(--site-line)] px-4 text-pro-14"
                >
                  <input
                    type="radio"
                    name={`${ids}-category`}
                    value={c}
                    checked={category === c}
                    onChange={() => setCategory(c)}
                  />
                  {t(`helpC.reportCategories.${c}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-2">
            <label htmlFor={`${ids}-details`} className="block text-pro-14 font-bold">
              {t("helpC.reportDetails")}
            </label>
            <textarea
              id={`${ids}-details`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              className="focus-ring w-full rounded-xl border border-[var(--site-line)] p-3 text-pro-14"
            />
            {text.length > 0 && !valid ? (
              <p className="text-pro-12 text-muted-foreground">{t("helpC.reportMinLength")}</p>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-pro-14 font-bold text-destructive">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={!valid || create.isPending}
            className="focus-ring inline-flex min-h-12 items-center rounded-full bg-brand px-6 text-pro-16 font-extrabold text-brand-foreground disabled:opacity-50"
          >
            {t("helpC.reportSend")}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={close}
        className="focus-ring ms-3 inline-flex min-h-12 items-center px-2 text-pro-14 font-bold text-muted-foreground"
      >
        {t("helpC.reportClose")}
      </button>
    </form>
  );
}
