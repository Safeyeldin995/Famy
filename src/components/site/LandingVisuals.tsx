import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export type LandingHeroTile = {
  label: string;
  icon: ReactNode;
};

/** Five equal tiles with icon + service name; compact on mobile (≤220px). */
export function LandingHeroVisual({ tiles }: { tiles: LandingHeroTile[] }) {
  const items = tiles.slice(0, 5);
  if (!items.length) return null;

  return (
    <div
      className="mx-auto w-full max-w-md max-md:max-h-[220px] max-md:overflow-hidden md:max-w-lg"
      aria-hidden="true"
      data-testid="landing-hero-visual"
    >
      <div className="rounded-2xl border border-border/70 bg-white p-2 shadow-float md:p-4">
        <div className="grid grid-cols-5 gap-1.5 md:gap-2.5">
          {items.map((tile) => (
            <div
              key={tile.label}
              className="flex min-h-0 flex-col items-center justify-start gap-1 rounded-xl bg-surface-2/60 px-1 py-2 text-center md:gap-2 md:px-1.5 md:py-3"
            >
              <div className="grid h-8 w-8 shrink-0 place-items-center md:h-10 md:w-10">
                {tile.icon}
              </div>
              <span className="line-clamp-2 text-[0.625rem] font-extrabold leading-snug text-foreground md:text-pro-12">
                {tile.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Phone frame with a scrollable service list (all services visible via scroll). */
export function LandingDownloadVisual({ serviceLabels }: { serviceLabels: string[] }) {
  const { t } = useTranslation();
  const scrollable = serviceLabels.length > 4;

  return (
    <div
      className="relative mx-auto w-full max-w-[16rem]"
      aria-hidden="true"
      data-testid="landing-download-visual"
    >
      <div className="rounded-[2rem] border-[0.35rem] border-foreground/10 bg-gradient-to-b from-surface-2 to-white p-3 shadow-card">
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-foreground/10" />
        <div className="space-y-2 rounded-2xl bg-white p-3">
          <p className="text-center text-pro-12 font-extrabold text-foreground">
            {t("site.download.mockTitle")}
          </p>
          <div className="relative">
            <ul
              className={`space-y-1.5 ${scrollable ? "max-h-[10.5rem] overflow-y-auto pe-0.5" : ""}`}
              data-testid="landing-download-service-list"
            >
              {serviceLabels.map((label) => (
                <li
                  key={label}
                  className="rounded-xl border border-border/50 bg-surface-2/40 px-3 py-2 text-pro-12 font-bold text-foreground"
                >
                  {label}
                </li>
              ))}
            </ul>
            {scrollable ? (
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-white to-transparent"
                aria-hidden="true"
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
