import { useTranslation } from "react-i18next";
import { AdminLink as Link } from "./AdminNavigation";
import { AdminNavBadge } from "./AdminNavBadge";
import { ADMIN_NAV } from "./adminNavConfig";
import type { AdminNavBadges } from "./useAdminNavBadges";
import { adminNavLinkProps } from "./adminNavLink";

/** The sidebar's groups, shared by the desktop sidebar and the phone drawer. */
export function AdminNavList({
  activeKey,
  badges,
  size,
  onNavigate,
}: {
  activeKey?: string;
  badges: AdminNavBadges;
  size: "desktop" | "drawer";
  onNavigate: () => void;
}) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("admin.layout.navAria")} className="pb-2">
      {ADMIN_NAV.map((group) => (
        <div key={group.key}>
          {group.titleKey ? (
            <p className="px-3 pb-0.5 pt-2 text-[13px] font-bold leading-[18px] text-[#b9a2b0]">
              {t(group.titleKey)}
            </p>
          ) : null}
          <ul>
            {group.sections.map((section) => {
              const active = activeKey === section.key;
              return (
                <li key={section.key}>
                  <Link
                    {...adminNavLinkProps(section.tabs[0])}
                    onClick={onNavigate}
                    className={`focus-ring flex items-center justify-between gap-2 rounded-xl px-3 text-sm font-bold ${
                      size === "desktop" ? "h-[34px]" : "min-h-11"
                    } ${active ? "bg-white text-[#1a0f16]" : "text-[#e9dde4] hover:bg-white/10"}`}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="min-w-0 break-words">{t(section.labelKey)}</span>
                    <AdminNavBadge count={badges.section(section)} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
