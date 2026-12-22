import { AdminResponsiveTable } from "@/components/admin/AdminTable";
import { QueryError } from "@/components/famio/QueryError";
import { adminDate } from "@/components/admin/adminPresentation";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import {
  rowButton,
  sectionTitle,
  settingsCard,
  settingsScreen,
} from "@/components/admin/settings/ui";
import {
  useAdminAreaRequests,
  useAdminAreaRequestSummary,
} from "@/lib/db/admin-area-request-queries";
import { governorateName } from "@/lib/geo/egyptGovernorates";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

export const Route = createFileRoute("/admin/area-requests")({
  component: AdminAreaRequests,
});

function AdminAreaRequests() {
  const { t, i18n } = useTranslation();
  const q = useAdminAreaRequests();

  if (q.isLoading) return <p className="text-sm">{t("common.loading")}</p>;
  if (q.isError) return <QueryError onRetry={() => q.refetch()} />;

  const clusters = q.data ?? [];
  const date = (iso: string) => adminDate(iso, i18n.language, false);

  return (
    <div className={settingsScreen}>
      <AreaRequestSummary date={date} />
      {clusters.length === 0 ? (
        <AdminEmptyState title={t("adminAreaRequests.empty")} />
      ) : (
        <div className={settingsCard}>
          <AdminResponsiveTable
            rows={clusters}
            rowKey={(c) => c.key}
            columns={[
              {
                key: "customers",
                primary: true,
                header: t("onlineNationwide.adminWaitlistCustomers"),
                cell: (c) => t("adminAreaRequests.customers", { count: c.customers }),
              },
              {
                key: "requests",
                header: t("onlineNationwide.adminWaitlistLatest"),
                cell: (c) =>
                  t("adminAreaRequests.requestsLatest", {
                    count: c.requests,
                    date: date(c.latestAt),
                  }),
              },
              {
                key: "point",
                header: t("adminSettingsUi.location"),
                nowrap: true,
                cell: (c) => <bdi dir="ltr">{`${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`}</bdi>,
              },
            ]}
            actions={(c) => (
              <a
                href={`https://www.google.com/maps?q=${c.lat},${c.lng}`}
                target="_blank"
                rel="noreferrer"
                className={rowButton}
              >
                {t("adminAreaRequests.openMap")}
              </a>
            )}
          />
        </div>
      )}
    </div>
  );
}

/** "Tell me when you arrive" requests by governorate and service. */
function AreaRequestSummary({ date }: { date: (iso: string) => string }) {
  const { t, i18n } = useTranslation();
  const q = useAdminAreaRequestSummary();
  const ar = i18n.language.startsWith("ar");

  if (q.isLoading) return <p className="text-sm">{t("common.loading")}</p>;
  if (q.isError) return <QueryError onRetry={() => q.refetch()} />;
  const rows = q.data ?? [];

  return (
    <section className={`${settingsCard} space-y-3`}>
      <h2 className={sectionTitle}>{t("onlineNationwide.adminWaitlistTitle")}</h2>
      {rows.length === 0 ? (
        <AdminEmptyState title={t("onlineNationwide.adminWaitlistEmpty")} />
      ) : (
        <AdminResponsiveTable
          rows={rows}
          rowKey={(r) => `${r.governorate}:${r.service_id ?? "any"}`}
          columns={[
            {
              key: "governorate",
              primary: true,
              header: t("onlineNationwide.adminWaitlistGovernorate"),
              cell: (r) =>
                governorateName(r.governorate, i18n.language) ||
                t("onlineNationwide.adminWaitlistUnknown"),
            },
            {
              key: "service",
              header: t("onlineNationwide.adminWaitlistService"),
              cell: (r) =>
                (ar ? r.service_name_ar : r.service_name_en) ||
                t("onlineNationwide.adminWaitlistAnyService"),
            },
            {
              key: "customers",
              header: t("onlineNationwide.adminWaitlistCustomers"),
              align: "end",
              nowrap: true,
              cell: (r) => r.customer_count,
            },
            {
              key: "latest",
              header: t("onlineNationwide.adminWaitlistLatest"),
              align: "end",
              nowrap: true,
              cell: (r) => date(r.last_requested_at),
            },
          ]}
        />
      )}
    </section>
  );
}
