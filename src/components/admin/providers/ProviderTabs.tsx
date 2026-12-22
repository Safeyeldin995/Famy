import { useTranslation } from "react-i18next";
import { useAdminProviders, type AdminProviderFilter } from "@/lib/db/admin-queries";

const TABS: { key: AdminProviderFilter; labelKey: string }[] = [
  { key: "pending", labelKey: "admin.providers.filterPending" },
  { key: "verified", labelKey: "admin.providers.filterVerified" },
  { key: "suspended", labelKey: "admin.providers.filterSuspended" },
  { key: "all", labelKey: "admin.providers.filterAll" },
];

function Tab({
  tab,
  active,
  onClick,
}: {
  tab: (typeof TABS)[number];
  active: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  // Page size 1: only the total is used. Invalidated with the rest of ["admin"].
  const total = useAdminProviders(tab.key, undefined, "", 0, 1).data?.total;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`focus-ring flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-[14px] font-bold ${
        active ? "border-brand text-foreground" : "border-transparent text-muted-foreground"
      }`}
    >
      {t(tab.labelKey)}
      {total != null ? (
        <span
          data-testid={`provider-tab-count-${tab.key}`}
          className={`rounded-full px-2 text-[13px] ${active ? "bg-brand text-brand-foreground" : "bg-muted"}`}
        >
          {total.toLocaleString("en-US")}
        </span>
      ) : null}
    </button>
  );
}

/** One level of tabs, each with its count. */
export function ProviderTabs({
  value,
  onChange,
}: {
  value: AdminProviderFilter;
  onChange: (value: AdminProviderFilter) => void;
}) {
  return (
    <div className="flex flex-wrap border-b border-border/60">
      {TABS.map((tab) => (
        <Tab key={tab.key} tab={tab} active={tab.key === value} onClick={() => onChange(tab.key)} />
      ))}
    </div>
  );
}
