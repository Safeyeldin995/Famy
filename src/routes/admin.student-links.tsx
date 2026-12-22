import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminPage } from "@/components/admin/AdminPage";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { adminDate } from "@/components/admin/adminPresentation";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  OpsList,
  OpsSelect,
  OpsSkeleton,
  OpsToolbar,
  opsDanger,
} from "@/components/admin/ops/OpsKit";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  useAdminRevokeStudentLink,
  useAdminStudentLinks,
  type StudentParentLinkStatusName,
} from "@/lib/db/student-parent-link-queries";

export const Route = createFileRoute("/admin/student-links")({
  component: AdminStudentLinks,
});

const STATUSES: Array<StudentParentLinkStatusName | ""> = [
  "",
  "notified",
  "linked",
  "flagged_not_my_child",
  "revoked",
];

const REVOKABLE: StudentParentLinkStatusName[] = [
  "notified",
  "linked",
  "flagged_not_my_child",
];

function AdminStudentLinks() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<string>("");
  const [search, setSearch] = useState("");
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const q = useAdminStudentLinks(status, search.trim());
  const revoke = useAdminRevokeStudentLink();
  const rows = q.data ?? [];


  return (
    <AdminPage>
      <OpsToolbar
        search={search}
        onSearch={setSearch}
        placeholder={t("admin.studentLinks.searchPlaceholder")}
        activeFilters={status ? 1 : 0}
        filters={
          <OpsSelect label={t("admin.studentLinks.filterStatus")} value={status} onChange={setStatus}>
            {STATUSES.map((value) => (
              <option key={value || "all"} value={value}>
                {value
                  ? t(`admin.studentLinks.status.${value}`)
                  : t("admin.studentLinks.statusAll")}
              </option>
            ))}
          </OpsSelect>
        }
      />

      {q.isLoading ? (
        <OpsSkeleton />
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.studentLinks.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : rows.length === 0 ? (
        <AdminEmptyState title={t("admin.studentLinks.empty")} />
      ) : (
        <OpsList
          label={t("admin.studentLinks.title")}
          rows={rows}
          rowKey={(row) => row.link_id}
          rowAttrs={(row) => ({
            "data-flagged":
              row.status === "flagged_not_my_child" || row.removed_by_student || undefined,
          })}
          columns={[
            {
              key: "student",
              header: t("admin.ops.student"),
              cell: (row) => (
                <Link
                  to="/admin/customer/$id"
                  params={{ id: row.student_id }}
                  className="inline-flex min-h-8 items-center font-bold text-brand-text hover:underline"
                >
                  {row.student_name}
                </Link>
              ),
            },
            {
              key: "parent",
              header: t("admin.studentLinks.parent"),
              cell: (row) => (
                <div>
                  {row.parent_id ? (
                    <Link
                      to="/admin/customer/$id"
                      params={{ id: row.parent_id }}
                      className="font-bold hover:text-brand-text"
                    >
                      {row.parent_name || t("admin.studentLinks.parent")}
                    </Link>
                  ) : (
                    t("admin.studentLinks.parentNotOnFamy")
                  )}
                  <p dir="ltr" className="break-all text-[13px] text-muted-foreground">
                    {t("admin.studentLinks.parentMasked", {
                      phone: row.parent_phone_masked ?? "—",
                      email: row.parent_email_masked ?? "—",
                    })}
                  </p>
                </div>
              ),
            },
            {
              key: "when",
              header: t("admin.ops.time"),
              cell: (row) => (
                <p className="text-[13px]">
                  {adminDate(row.requested_at, i18n.language)}
                  {row.decided_at ? ` · ${adminDate(row.decided_at, i18n.language)}` : ""}
                </p>
              ),
            },
            {
              key: "status",
              header: t("admin.ops.status"),
              cell: (row) => (
                <div className="flex flex-col items-start gap-1">
                  <AdminStatusBadge
                    tone={row.status === "flagged_not_my_child" ? "problem" : row.status === "linked" ? "ok" : "neutral"}
                  >
                    {t(`admin.studentLinks.status.${row.status}`)}
                  </AdminStatusBadge>
                  {row.removed_by_student ? (
                    <AdminStatusBadge tone="problem">
                      {t("admin.studentLinks.removedByStudent")}
                    </AdminStatusBadge>
                  ) : null}
                </div>
              ),
            },
          ]}
          actions={(row) =>
            REVOKABLE.includes(row.status) ? (
              <button type="button" className={opsDanger} onClick={() => setRevokeId(row.link_id)}>
                {t("admin.studentLinks.revoke")}
              </button>
            ) : null
          }
        />
      )}

      {revokeId ? (
        <AdminReasonSheet
          title={t("admin.studentLinks.revoke")}
          description={t("admin.studentLinks.revokeHint")}
          busy={revoke.isPending}
          onClose={() => setRevokeId(null)}
          onConfirm={(reason) => {
            revoke.mutate(
              { linkId: revokeId, reason },
              {
                onSuccess: () => {
                  setRevokeId(null);
                  toast.success(t("admin.studentLinks.revokeSuccess"));
                },
                onError: (e: Error) =>
                  toast.error(adminErrorText(t, e, t("admin.studentLinks.revokeError"))),
              },
            );
          }}
        />
      ) : null}
    </AdminPage>
  );
}
