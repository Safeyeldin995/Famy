import { useTranslation } from "react-i18next";
import { AdminFilterPills } from "@/components/admin/AdminFilterPills";
import { useAdminProviders, type AdminProviderFilter } from "@/lib/db/admin-queries";

/** Page size 1: only the total is used. Invalidated with the rest of ["admin"]. */
function useTotal(filter: AdminProviderFilter) {
  return useAdminProviders(filter, undefined, "", 0, 1).data?.total;
}

/** One level of status filters, each with its count. */
export function ProviderTabs({
  value,
  onChange,
}: {
  value: AdminProviderFilter;
  onChange: (value: AdminProviderFilter) => void;
}) {
  const { t } = useTranslation();
  const pending = useTotal("pending");
  const verified = useTotal("verified");
  const suspended = useTotal("suspended");
  const all = useTotal("all");
  return (
    <AdminFilterPills
      value={value}
      onChange={onChange}
      options={[
        { value: "pending", label: t("admin.providers.filterPending"), count: pending },
        { value: "verified", label: t("admin.providers.filterVerified"), count: verified },
        { value: "suspended", label: t("admin.providers.filterSuspended"), count: suspended },
        { value: "all", label: t("admin.providers.filterAll"), count: all },
      ]}
    />
  );
}
