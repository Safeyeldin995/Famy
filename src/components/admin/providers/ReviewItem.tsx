import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

export type ItemDecision = "pending" | "approved" | "rejected";

/**
 * One thing the provider submitted, with its single Accept / Reject decision.
 * Rejecting asks for the reason first. `canDecide` false shows the facts only.
 */
export function ReviewItem({
  id,
  title,
  meta,
  reason,
  decision,
  canDecide,
  busy,
  minReason = 1,
  onAccept,
  onReject,
  actions,
  media,
  children,
}: {
  id: string;
  title: string;
  meta?: ReactNode;
  /** Why it was rejected, when it was. */
  reason?: string | null;
  decision: ItemDecision;
  canDecide: boolean;
  busy: boolean;
  minReason?: number;
  onAccept: () => void;
  /** Calls `done` after the server stored the rejection. */
  onReject: (reason: string, done: () => void) => void;
  actions?: ReactNode;
  media?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [rejecting, setRejecting] = useState(false);
  const [draft, setDraft] = useState("");
  const segment =
    "focus-ring min-h-11 min-w-16 rounded-lg px-4 text-[13px] font-bold disabled:opacity-50";
  return (
    <li data-testid="review-item" className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
          {media}
          <div className="min-w-0">
            <p className="break-words text-[15px] font-bold">{title}</p>
            {meta ? <p className="break-words text-[13px] text-muted-foreground">{meta}</p> : null}
            {decision === "rejected" && reason ? (
              <p className="break-words text-[13px] text-destructive">{reason}</p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {actions}
          {canDecide ? (
            <div role="group" aria-label={title} className="flex gap-1 rounded-xl bg-muted p-1">
              <button
                type="button"
                aria-pressed={decision === "approved"}
                disabled={busy}
                onClick={() => {
                  setRejecting(false);
                  if (decision !== "approved") onAccept();
                }}
                className={`${segment} ${decision === "approved" ? "bg-success text-white" : "text-foreground"}`}
              >
                {t("adminReview.accept")}
              </button>
              <button
                type="button"
                aria-pressed={decision === "rejected"}
                disabled={busy}
                onClick={() => {
                  setDraft("");
                  setRejecting(true);
                }}
                className={`${segment} ${decision === "rejected" ? "bg-destructive text-destructive-foreground" : "text-foreground"}`}
              >
                {t("adminReview.reject")}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      {rejecting ? (
        <div className="mt-2 space-y-2">
          <label className="block text-[13px] font-semibold" htmlFor={`reason-${id}`}>
            {t("adminReview.reason")}
          </label>
          <textarea
            id={`reason-${id}`}
            autoFocus
            rows={2}
            maxLength={500}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="w-full rounded-xl border border-border bg-surface p-3 text-[15px]"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || draft.trim().length < minReason}
              onClick={() => onReject(draft.trim(), () => setRejecting(false))}
              className="focus-ring min-h-11 rounded-xl bg-destructive px-5 text-[13px] font-bold text-destructive-foreground disabled:opacity-50"
            >
              {t("common.confirm")}
            </button>
            <button
              type="button"
              onClick={() => setRejecting(false)}
              className="focus-ring min-h-11 rounded-xl px-4 text-[13px] font-bold"
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      ) : null}
      {children}
    </li>
  );
}

export function ReviewCard({
  title,
  children,
  id,
  labelled,
}: {
  title: string;
  children: ReactNode;
  id?: string;
  /** Makes the card a named region (tests and screen readers). */
  labelled?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={labelled}
      className="min-w-0 scroll-mt-24 rounded-[18px] bg-surface p-4 sm:p-5"
    >
      <h2 id={labelled} className="text-[17px] font-bold">
        {title}
      </h2>
      <div className="mt-2 min-w-0 text-[15px]">{children}</div>
    </section>
  );
}
