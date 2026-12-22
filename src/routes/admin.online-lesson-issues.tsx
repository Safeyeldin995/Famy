import { adminErrorKey, adminErrorText } from "@/lib/admin/adminErrorText";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { operationDate, bookingCode } from "@/components/admin/operations";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import {
  useOnlineLessonUpholdPreview,
  useResolveOnlineLessonIssue,
  useUpholdOnlineLessonIssue,
} from "@/lib/db/admin-online-lesson-queries";
import { formatEGP } from "@/lib/format/egp";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/online-lesson-issues")({
  component: AdminOnlineLessonIssues,
});

type IssueRow = {
  id: string;
  booking_id: string;
  category: string;
  priority: string;
  minor_involved: boolean;
  reporter_role: string;
  description: string;
  created_at: string;
  booking: {
    price_total: number | string | null;
    customer: { full_name: string | null } | null;
    provider: { profile: { full_name: string | null } | null } | null;
  } | null;
};

function partyNames(row: IssueRow, unknown: string) {
  return {
    customer: row.booking?.customer?.full_name?.trim() || unknown,
    tutor: row.booking?.provider?.profile?.full_name?.trim() || unknown,
  };
}

function AdminOnlineLessonIssues() {
  const { t, i18n } = useTranslation();
  const resolve = useResolveOnlineLessonIssue();
  const [sheet, setSheet] = useState<{
    id: string;
    status: "resolved" | "rejected";
  } | null>(null);
  const [upholdRow, setUpholdRow] = useState<IssueRow | null>(null);
  const egp = (n: number) => formatEGP(n, undefined, i18n.language);
  const q = useQuery({
    queryKey: ["admin-online-lesson-issues"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("online_lesson_issue_reports" as never)
        .select(
          "id, booking_id, category, priority, minor_involved, reporter_role, description, created_at, booking:bookings(price_total, customer:profiles!bookings_customer_id_fkey(full_name), provider:providers(profile:profiles(full_name)))",
        )
        .eq("status", "open")
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as IssueRow[];
    },
  });

  return (
    <div className="px-4 py-5 sm:px-6">
      {q.isLoading ? <p className="mt-6">{t("common.loading")}</p> : null}
      {q.isError ? (
        <div className="mt-6">
          <AdminQueryError message={t("common.error")} onRetry={() => q.refetch()} />
        </div>
      ) : null}
      {!q.isLoading && !q.isError && !(q.data ?? []).length ? (
        <p className="mt-6 text-sm text-muted-foreground">{t("admin.onlineLessonIssues.empty")}</p>
      ) : null}
      <ul className="mt-6 space-y-3">
        {(q.data ?? []).map((row) => (
          <li key={row.id} data-testid="admin-row" className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {t(`admin.onlineLessonIssues.categories.${row.category}`)}
              </span>
              <span className="text-xs text-muted-foreground">
                {operationDate(row.created_at, i18n.language)}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              <Link
                to="/admin/bookings"
                search={{ booking: row.booking_id }}
                className="font-mono text-brand-text hover:underline"
              >
                {bookingCode(row.booking_id)}
              </Link>
              {" · "}
              {t(`admin.onlineLessonIssues.roles.${row.reporter_role}`)}
              {row.priority === "high" ? ` · ${t("admin.onlineLessonIssues.highPriority")}` : ""}
              {row.minor_involved ? ` · ${t("admin.onlineLessonIssues.minorInvolved")}` : ""}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "admin.onlineLessonIssues.parties",
                partyNames(row, t("admin.onlineLessonIssues.unknownName")),
              )}
              {row.booking?.price_total != null
                ? ` · ${t("admin.onlineLessonIssues.paid", {
                    amount: egp(Number(row.booking.price_total)),
                  })}`
                : ""}
            </p>
            <p className="mt-2 text-sm">{row.description}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground"
                onClick={() => setSheet({ id: row.id, status: "resolved" })}
              >
                {t("admin.onlineLessonIssues.resolve")}
              </button>
              <button
                type="button"
                className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-bold"
                onClick={() => setSheet({ id: row.id, status: "rejected" })}
              >
                {t("admin.onlineLessonIssues.reject")}
              </button>
              {row.reporter_role === "customer" ? (
                <button
                  type="button"
                  className="focus-ring rounded-lg border border-coral px-3 py-1.5 text-xs font-bold text-brand-text"
                  onClick={() => setUpholdRow(row)}
                >
                  {t("admin.onlineLessonIssues.uphold")}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {sheet ? (
        <AdminReasonSheet
          title={
            sheet.status === "resolved"
              ? t("admin.onlineLessonIssues.resolve")
              : t("admin.onlineLessonIssues.reject")
          }
          description={
            sheet.status === "resolved"
              ? t("admin.onlineLessonIssues.resolveMoneyHint")
              : t("admin.onlineLessonIssues.rejectMoneyHint")
          }
          busy={resolve.isPending}
          onClose={() => setSheet(null)}
          onConfirm={(reason) => {
            resolve.mutate(
              { id: sheet.id, status: sheet.status, adminNotes: reason },
              {
                onSuccess: () => {
                  setSheet(null);
                  toast.success(t("admin.onlineLessonIssues.closed"));
                },
                onError: (e: any) => toast.error(adminErrorText(t, e, t("common.error"))),
              },
            );
          }}
        />
      ) : null}
      {upholdRow ? (
        <UpholdModal row={upholdRow} egp={egp} onClose={() => setUpholdRow(null)} />
      ) : null}
    </div>
  );
}

/**
 * «تأييد البلاغ»: the customer is refunded to their wallet from the tutor's
 * share. The amount defaults to the most that can still be refunded; the
 * server caps it again and never deducts more than the tutor share (Famy
 * covers the rest from its commission).
 */
function UpholdModal({
  row,
  egp,
  onClose,
}: {
  row: IssueRow;
  egp: (n: number) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const money = useOnlineLessonUpholdPreview(row.id);
  const uphold = useUpholdOnlineLessonIssue();
  const [amount, setAmount] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const p = money.data;
  // Only a completed lesson with completed refund terms and nothing blocking.
  const ready =
    !!p &&
    !p.blocked &&
    p.bookingStatus === "completed" &&
    p.mode === "completed" &&
    p.maxRefundable > 0;
  const max = ready && p ? p.maxRefundable : 0;
  const shareLeft = Math.max(p?.tutorShareLeft ?? 0, 0);
  const amountText = amount ?? (ready ? String(max) : "");
  const value = Number(amountText);
  const badDecimals = !/^\d+(\.\d{1,2})?$/.test(amountText.trim());
  const invalidAmount = badDecimals || !Number.isFinite(value) || value <= 0 || value > max;
  const missingNotes = notes.trim().length === 0;
  const debit = invalidAmount ? 0 : Math.min(value, shareLeft);
  const famyPart = invalidAmount ? 0 : Math.max(value - shareLeft, 0);
  const blockedKey = p?.blocked ? adminErrorKey(p.blocked) : null;

  return (
    <AdminConfirmModal
      open
      destructive
      title={t("admin.onlineLessonIssues.upholdTitle")}
      body={t(
        "admin.onlineLessonIssues.parties",
        partyNames(row, t("admin.onlineLessonIssues.unknownName")),
      )}
      confirmLabel={
        ready && !invalidAmount
          ? t("admin.onlineLessonIssues.upholdConfirm", { amount: egp(value) })
          : t("admin.onlineLessonIssues.upholdTitle")
      }
      confirmDisabled={!ready || invalidAmount || missingNotes}
      busy={uphold.isPending}
      onCancel={onClose}
      onConfirm={() =>
        uphold.mutate(
          { id: row.id, bookingId: row.booking_id, amount: value, adminNotes: notes.trim() },
          {
            onSuccess: (res) => {
              toast.success(
                t("admin.onlineLessonIssues.upholdDone", {
                  amount: egp(Number(res?.refund_amount ?? value)),
                  debit: egp(Number(res?.provider_debit_amount ?? 0)),
                }),
              );
              onClose();
            },
            onError: (e) => toast.error(adminErrorText(t, e, t("common.error"))),
          },
        )
      }
    >
      {money.isLoading ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {t("admin.onlineLessonIssues.upholdLoading")}
        </p>
      ) : money.isError ? (
        <div className="mt-3">
          <AdminQueryError message={t("common.error")} onRetry={() => money.refetch()} />
        </div>
      ) : !ready ? (
        <p className="mt-3 text-sm font-semibold text-brand-text">
          {blockedKey ? t(blockedKey) : t("admin.onlineLessonIssues.upholdBlocked")}
        </p>
      ) : (
        <div className="mt-3 grid gap-2">
          <label className="text-xs font-semibold" htmlFor="uphold-amount">
            {t("admin.onlineLessonIssues.upholdAmount")}
          </label>
          <input
            id="uphold-amount"
            type="number"
            inputMode="decimal"
            min="0"
            max={max}
            step="0.01"
            dir="ltr"
            value={amountText}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={invalidAmount}
            aria-describedby="uphold-amount-hint"
            className="h-10 rounded-lg border border-border bg-surface px-3 text-sm"
          />
          <p
            id="uphold-amount-hint"
            className={`text-xs ${invalidAmount ? "font-semibold text-brand-text" : "text-muted-foreground"}`}
          >
            {badDecimals && amountText.trim() !== ""
              ? t("admin.onlineLessonIssues.upholdAmountDecimals")
              : invalidAmount
                ? t("admin.onlineLessonIssues.upholdAmountInvalid", { amount: egp(max) })
                : t("admin.onlineLessonIssues.upholdMax", { amount: egp(max) })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("admin.onlineLessonIssues.upholdShare", { amount: egp(p?.tutorShare ?? 0) })}
            {(p?.earlierTutorDebits ?? 0) > 0
              ? ` · ${t("admin.onlineLessonIssues.upholdEarlier", {
                  amount: egp(p?.earlierTutorDebits ?? 0),
                  left: egp(shareLeft),
                })}`
              : ""}
          </p>
          {!invalidAmount ? (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm font-semibold">
              {t("admin.onlineLessonIssues.upholdSummary", {
                refund: egp(value),
                debit: egp(debit),
              })}
              {famyPart > 0 ? (
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  {t("admin.onlineLessonIssues.upholdFamyPart", { amount: egp(famyPart) })}
                </span>
              ) : null}
            </p>
          ) : null}
          <label className="text-xs font-semibold" htmlFor="uphold-notes">
            {t("admin.onlineLessonIssues.upholdNotes")}
          </label>
          <textarea
            id="uphold-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            aria-invalid={missingNotes}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          />
          {missingNotes ? (
            <p className="text-xs font-semibold text-brand-text">
              {t("admin.onlineLessonIssues.upholdNotesRequired")}
            </p>
          ) : null}
        </div>
      )}
    </AdminConfirmModal>
  );
}
