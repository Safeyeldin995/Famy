import { useTranslation } from "react-i18next";
import { AdminLink as Link } from "./AdminNavigation";
import { AdminNavBadge } from "./AdminNavBadge";
import type { AdminNavSection, AdminNavTab } from "./adminNavConfig";
import { adminNavLinkProps } from "./adminNavLink";
import type { AdminNavBadges } from "./useAdminNavBadges";

/** The sibling pages of one sidebar item, under the page title. */
export function AdminPageTabs({
  section,
  activeTab,
  badges,
}: {
  section: AdminNavSection;
  activeTab: AdminNavTab;
  badges: AdminNavBadges;
}) {
  const { t } = useTranslation();
  if (section.tabs.length < 2) return null;
  return (
    <nav
      aria-label={t(section.labelKey)}
      className="flex flex-wrap gap-x-1 border-b border-border"
    >
      {section.tabs.map((tab) => {
        const active = activeTab === tab;
        return (
          <Link
            key={tab.labelKey}
            {...adminNavLinkProps(tab)}
            aria-current={active ? "page" : undefined}
            className={`focus-ring -mb-px inline-flex min-h-11 items-center gap-2 border-b-[3px] px-3 text-sm font-bold ${
              active
                ? "border-brand text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t(tab.labelKey)}
            <AdminNavBadge count={badges.tab(tab)} />
          </Link>
        );
      })}
    </nav>
  );
}
