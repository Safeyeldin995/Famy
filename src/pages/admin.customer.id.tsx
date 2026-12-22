import { adminErrorText } from "@/lib/admin/adminErrorText";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { adminDate, adminLabel } from "@/components/admin/adminPresentation";
import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { paymentStatusLabel } from "@/lib/settlement/moneyText";
import { useAdminCustomer, useSetCustomerSuspended } from "@/lib/db/admin-queries";
import { AdminWalletPanel } from "@/components/admin/AdminWalletPanel";
import { bookingCode } from "@/components/admin/operations";
import {
  useAdminCustomerLinkedStudents,
  useAdminCustomerParentLink,
  useAdminRevokeStudentLink,
} from "@/lib/db/student-parent-link-queries";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { ChevronLeft } from "lucide-react";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { OpsCard, OpsList, OpsPage, opsDanger, opsPrimary } from "@/components/admin/ops/OpsKit";
import { toast } from "sonner";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { bookingAmountDue } from "@/lib/payments/amountDue";
import { formatEGP } from "@/lib/format/egp";


const routeApi = getRouteApi("/admin/customer/$id");
export function AdminCustomer({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const q = useAdminCustomer(id);
  const parentLinkQ = useAdminCustomerParentLink(id);
  const linkedStudentsQ = useAdminCustomerLinkedStudents(id);
  const revokeLink = useAdminRevokeStudentLink();
  const setSuspended = useSetCustomerSuspended();
  const [showConfirm, setShowConfirm] = useState(false);
  const [revokeLinkId, setRevokeLinkId] = useState<string | null>(null);

  if (q.isLoading)
    return <div className="p-6 text-sm text-muted-foreground">{t("common.loading")}</div>;
  if (q.isError)
    return (
      <div className="p-6">
        <AdminQueryError
          message={t("admin.customers.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      </div>
    );
  const { profile, bookings, payments } = q.data ?? {
    profile: null,
    bookings: [],
    payments: [],
  };
  if (!profile)
    return <div className="p-6 text-sm text-muted-foreground">{t("admin.customer.notFound")}</div>;

  const isSuspended = !!profile.is_suspended;
  const toggleSuspend = () => {
    setSuspended.mutate(
      { id, suspended: !isSuspended },
      {
        onSuccess: () => setShowConfirm(false),
        onError: (e: any) => toast.error(adminErrorText(t, e, t("admin.customer.suspendError"))),
      },
    );
  };

  const name = profile.full_name || t("admin.provider.unnamed");

  return (
    <OpsPage>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Link
            to={"/admin/customers" as "/admin/customers"}
            className="focus-ring inline-flex min-h-11 items-center gap-1 text-[13px] font-bold text-muted-foreground"
            aria-label={t("common.back")}
          >
            <ChevronLeft className="rtl-flip h-4 w-4" aria-hidden="true" /> {t("common.back")}
          </Link>
          <h1 className="min-w-0 break-words text-[26px] font-bold">{name}</h1>
          <AdminStatusBadge tone={isSuspended ? "danger" : "success"}>
            {isSuspended ? t("admin.providers.suspended") : t("admin.customers.active")}
          </AdminStatusBadge>
        </div>
        <button
          type="button"
          onClick={() => setShowConfirm(true)}
          disabled={setSuspended.isPending}
          className={isSuspended ? opsPrimary : opsDanger}
        >
          {isSuspended ? t("admin.customer.unsuspendAccount") : t("admin.customer.suspendAccount")}
        </button>
      </header>

      <OpsCard>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[14px]">
          <bdi dir="ltr">{profile.phone}</bdi>
          {profile.email && (
            <bdi dir="ltr" className="break-all">
              {profile.email}
            </bdi>
          )}
          <span className="text-muted-foreground">
            {t("admin.customer.joined", {
              date: adminDate(profile.created_at, i18n.language, false),
            })}
          </span>
        </div>
      </OpsCard>

      {parentLinkQ.data ? (
        <OpsCard title={t("admin.customer.parentLinkTitle")}>
          <p className="text-[15px] font-bold">
            {parentLinkQ.data.parent_id ? (
              <Link
                to="/admin/customer/$id"
                params={{ id: parentLinkQ.data.parent_id }}
                className="hover:text-brand-text"
              >
                {parentLinkQ.data.parent_name || t("admin.studentLinks.parent")}
              </Link>
            ) : (
              t("admin.studentLinks.parentNotOnFamy")
            )}
          </p>
          <p dir="ltr" className="text-[13px] text-muted-foreground">
            {t("admin.customer.guardianMaskedContact", {
              phone: parentLinkQ.data.parent_phone_masked,
              email: parentLinkQ.data.parent_email_masked,
            })}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {t(`admin.studentLinks.status.${parentLinkQ.data.status}`)}
            {" · "}
            {adminDate(parentLinkQ.data.requested_at, i18n.language)}
            {parentLinkQ.data.decided_at
              ? ` · ${adminDate(parentLinkQ.data.decided_at, i18n.language)}`
              : ""}
          </p>
          {parentLinkQ.data.status === "notified" ||
          parentLinkQ.data.status === "linked" ||
          parentLinkQ.data.status === "flagged_not_my_child" ? (
            <button
              type="button"
              className={`${opsDanger} mt-3`}
              onClick={() => setRevokeLinkId(parentLinkQ.data!.link_id)}
            >
              {t("admin.studentLinks.revoke")}
            </button>
          ) : null}
        </OpsCard>
      ) : null}

      {(linkedStudentsQ.data ?? []).length > 0 ? (
        <OpsCard title={t("admin.customer.linkedStudentsTitle")}>
          <ul className="divide-y divide-border/60 text-[14px]">
            {(linkedStudentsQ.data ?? []).map((row) => (
              <li key={row.link_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link
                  to="/admin/customer/$id"
                  params={{ id: row.student_id }}
                  className="font-bold hover:text-brand-text"
                >
                  {row.student_name}
                </Link>
                <span className="text-muted-foreground">
                  {t(`admin.studentLinks.status.${row.status}`)}
                </span>
              </li>
            ))}
          </ul>
        </OpsCard>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-[17px] font-bold">
          {t("admin.customer.recentBookings", { count: bookings.length })}
        </h2>
        {bookings.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{t("admin.customer.noBookings")}</p>
        ) : (
          <OpsList
            label={t("admin.ops.bookingsList")}
            rows={bookings as any[]}
            rowKey={(b) => b.id}
            columns={[
              {
                key: "code",
                header: t("adminOps.booking"),
                cell: (b) => (
                  <Link
                    to={"/admin/bookings" as const}
                    search={{ booking: b.id } as never}
                    className="focus-ring inline-flex min-h-8 items-center font-mono font-bold text-brand-text hover:underline"
                  >
                    <bdi dir="ltr">{bookingCode(b.id)}</bdi>
                  </Link>
                ),
              },
              { key: "when", header: t("admin.ops.time"), cell: (b) => adminDate(b.start_at, i18n.language) },
              {
                key: "amount",
                header: t("admin.ops.amount"),
                cell: (b) => (
                  <span className="font-bold tabular-nums">
                    {formatEGP(Number(bookingAmountDue(b)), undefined, i18n.language)}
                  </span>
                ),
              },
              {
                key: "status",
                header: t("admin.ops.status"),
                cell: (b) => (
                  <AdminStatusBadge status={b.status}>
                    {t("adminOps.status." + b.status, { defaultValue: t("adminOps.unknown") })}
                  </AdminStatusBadge>
                ),
              },
            ]}
          />
        )}
      </section>

      <AdminWalletPanel customerId={id} customerName={name} />

      <section className="space-y-2">
        <h2 className="text-[17px] font-bold">
          {t("admin.customer.paymentHistory", { count: payments.length })}
        </h2>
        {payments.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{t("admin.customer.noPayments")}</p>
        ) : (
          <OpsList
            label={t("admin.ops.paymentsList")}
            rows={payments as any[]}
            rowKey={(pay) => pay.id}
            columns={[
              {
                key: "method",
                header: t("admin.ops.method"),
                cell: (pay) =>
                  (i18n.language.startsWith("ar")
                    ? pay.payment_method_name_ar
                    : pay.payment_method_name_en) || adminLabel(pay.method, i18n.language),
              },
              {
                key: "amount",
                header: t("admin.ops.amount"),
                cell: (pay) => (
                  <span className="font-bold tabular-nums">
                    {formatEGP(Number(pay.amount), undefined, i18n.language)}
                  </span>
                ),
              },
              { key: "when", header: t("admin.ops.time"), cell: (pay) => adminDate(pay.created_at, i18n.language) },
              {
                key: "status",
                header: t("admin.ops.status"),
                cell: (pay) => (
                  <AdminStatusBadge status={pay.status}>
                    {paymentStatusLabel(pay.status, t)}
                  </AdminStatusBadge>
                ),
              },
            ]}
          />
        )}
      </section>

      {revokeLinkId ? (
        <AdminReasonSheet
          title={t("admin.studentLinks.revoke")}
          description={t("admin.studentLinks.revokeHint")}
          busy={revokeLink.isPending}
          onClose={() => setRevokeLinkId(null)}
          onConfirm={(reason) => {
            revokeLink.mutate(
              { linkId: revokeLinkId, reason },
              {
                onSuccess: () => {
                  setRevokeLinkId(null);
                  toast.success(t("admin.studentLinks.revokeSuccess"));
                  void parentLinkQ.refetch();
                  void linkedStudentsQ.refetch();
                },
                onError: (e: Error) =>
                  toast.error(adminErrorText(t, e, t("admin.studentLinks.revokeError"))),
              },
            );
          }}
        />
      ) : null}

      <AdminConfirmModal
        open={showConfirm}
        title={
          isSuspended
            ? t("admin.customer.unsuspendConfirmTitle")
            : t("admin.customer.suspendConfirmTitle")
        }
        body={
          <div className="space-y-1">
            <p className="font-bold text-foreground">{name}</p>
            <p>
              {isSuspended
                ? t("admin.customer.unsuspendConfirmBody")
                : t("admin.customer.suspendConfirmBody")}
            </p>
          </div>
        }
        confirmLabel={
          isSuspended ? t("admin.customer.unsuspendAccount") : t("admin.provider.confirmSuspend")
        }
        cancelLabel={t("common.cancel")}
        destructive={!isSuspended}
        busy={setSuspended.isPending}
        onCancel={() => setShowConfirm(false)}
        onConfirm={toggleSuspend}
      />
    </OpsPage>
  );
}

export function AdminCustomerRoute() {
  const { id } = routeApi.useParams();
  return <AdminCustomer id={id} />;
}
