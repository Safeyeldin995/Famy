import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Decorative hero: brand gradient with composed service icons (no photos). */
export function LandingHeroVisual({ icons }: { icons: ReactNode[] }) {
  return (
    <div className="relative mx-auto aspect-[5/4] w-full max-w-md md:max-w-lg" aria-hidden="true">
      <div className="absolute inset-0 rounded-[2rem] bg-gradient-to-br from-brand/25 via-brand/10 to-lavender/20 shadow-float" />
      <div className="absolute -end-6 -top-6 h-32 w-32 rounded-full bg-mint/25 blur-2xl" />
      <div className="absolute -bottom-8 -start-4 h-40 w-40 rounded-full bg-brand/15 blur-3xl" />
      <div className="relative flex h-full flex-col items-center justify-center gap-4 p-8 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700">
        <div className="grid w-full max-w-[17rem] grid-cols-3 gap-3">
          {icons.slice(0, 3).map((icon, i) => (
            <div
              key={i}
              className="grid aspect-square place-items-center rounded-2xl bg-white/90 shadow-sm backdrop-blur"
            >
              {icon}
            </div>
          ))}
        </div>
        <div className="flex w-full max-w-[17rem] justify-center gap-3">
          {icons.slice(3, 5).map((icon, i) => (
            <div
              key={i}
              className="grid aspect-square w-[calc(50%-0.375rem)] max-w-[8rem] place-items-center rounded-2xl bg-white/90 shadow-sm backdrop-blur"
            >
              {icon}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Phone frame showing a generic service list (no fake bookings or numbers). */
export function LandingDownloadVisual({ serviceLabels }: { serviceLabels: string[] }) {
  const { t } = useTranslation();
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
          <ul className="space-y-1.5">
            {serviceLabels.map((label) => (
              <li
                key={label}
                className="rounded-xl border border-border/50 bg-surface-2/40 px-3 py-2 text-pro-12 font-bold text-foreground"
              >
                {label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
