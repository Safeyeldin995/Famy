import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { siteContainer, siteIconTile } from "@/components/site/siteStyles";

export function LandingServiceIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className={siteIconTile}>
      <Icon className="h-6 w-6 md:h-7 md:w-7" strokeWidth={2} aria-hidden="true" />
    </span>
  );
}

/** Large phone mock with all services visible (picker UI, no fake bookings). */
export function LandingPhoneMock({ serviceLabels }: { serviceLabels: string[] }) {
  const { t } = useTranslation();

  return (
    <div
      className="relative mx-auto w-full max-w-[15rem] md:max-w-[18rem]"
      aria-hidden="true"
      data-testid="landing-download-visual"
    >
      <div
        className={`${siteContainer} border-[0.4rem] border-foreground/8 bg-gradient-to-b from-white to-surface-2 p-4 shadow-[0_32px_64px_-24px_rgba(241,14,114,0.35)] md:p-5`}
      >
        <div className="mx-auto mb-4 h-2 w-14 rounded-full bg-foreground/10" />
        <p className="mb-3 text-center text-pro-14 font-extrabold text-foreground">
          {t("site.download.mockTitle")}
        </p>
        <ul className="space-y-2" data-testid="landing-download-service-list">
          {serviceLabels.map((label) => (
            <li
              key={label}
              className="rounded-2xl bg-brand/[0.07] px-4 py-2.5 text-pro-13 font-bold text-foreground md:text-pro-14"
            >
              {label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
