/** App v4 UI fragments for the marketing landing (no fake names, prices, ratings, or counts). */

import { BadgeCheck, Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LANDING_SERVICE_COLORS } from "@/components/site/landingServiceColors";
import { LandingServiceDecor, LandingServiceIcon } from "@/components/site/LandingServiceIcon";
import {
  SampleAvatarDarkHair,
  SampleAvatarPinkHijab,
  SampleAvatarTealHijabGlasses,
} from "@/components/site/LandingSampleAvatars";
import type { HomeDoorId } from "@/lib/catalog/homeCategories";

const ink = "var(--site-ink)";
const soft = "var(--site-soft)";
const PHONE_SHELL =
  "mx-auto w-[20rem] max-w-full overflow-hidden rounded-[2.75rem] bg-white shadow-[var(--site-mock-shadow)] md:w-[22rem]";

function StatusBar({ light = false }: { light?: boolean }) {
  return (
    <div
      className={`flex h-11 items-center justify-between px-7 font-[family-name:var(--font-manrope)] text-sm font-bold ${light ? "text-white" : "text-[var(--site-ink)]"}`}
      dir="ltr"
      aria-hidden="true"
    >
      <span>9:41</span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-current opacity-80" />
        <span className="h-2.5 w-6 rounded-sm bg-current opacity-80" />
      </span>
    </div>
  );
}

function HomeServiceTile({ id, title, wide }: { id: HomeDoorId; title: string; wide?: boolean }) {
  const fill = LANDING_SERVICE_COLORS[id];
  return (
    <div
      className={`relative overflow-hidden rounded-3xl p-4 shadow-[var(--site-card-shadow)] ${wide ? "col-span-2 flex h-[5.25rem] items-center gap-3.5" : "flex h-[7.75rem] flex-col justify-between"}`}
      style={{ background: fill }}
    >
      <LandingServiceDecor />
      <LandingServiceIcon id={id} />
      <p className="relative whitespace-nowrap text-base font-bold leading-6 text-[var(--site-ink)]">
        {title}
      </p>
    </div>
  );
}

export function LandingV2HomePhone({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const tiles: { id: HomeDoorId; title: string; wide?: boolean }[] = [
    { id: "babysitting", title: t("site.landingMock.babysitter") },
    { id: "quran", title: t("site.landingMock.quran") },
    { id: "elderly-care", title: t("site.landingMock.elderCare") },
    { id: "languages", title: t("site.landingMock.languages") },
    { id: "music", title: t("site.landingMock.music"), wide: true },
  ];
  return (
    <div
      className={`${PHONE_SHELL} ${className}`}
      data-testid="landing-v2-hero-phone"
      aria-hidden="true"
    >
      <div className="rounded-b-[2rem] pb-10" style={{ background: "var(--site-brand-gradient)" }}>
        <StatusBar light />
        <div className="flex items-center justify-end px-5 pt-1">
          <div
            className="grid h-11 w-11 place-items-center rounded-full bg-white/20 text-white"
            aria-hidden="true"
          >
            ◦
          </div>
        </div>
        <div className="px-5 pt-2 text-white">
          <p className="text-sm opacity-90">{t("site.landingMock.greeting")}</p>
          <h2 className="mt-1 text-2xl font-bold leading-9">{t("site.landingMock.whatNeed")}</h2>
        </div>
      </div>
      <div className="-mt-11 px-5 pb-6">
        <div className="grid grid-cols-2 gap-3">
          {tiles.map((tile) => (
            <HomeServiceTile key={tile.id} {...tile} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function LandingV2ServiceTilesFragment({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const items: { id: HomeDoorId; title: string }[] = [
    { id: "babysitting", title: t("site.landingMock.babysitter") },
    { id: "quran", title: t("site.landingMock.quran") },
    { id: "elderly-care", title: t("site.landingMock.elderCare") },
    { id: "languages", title: t("site.landingMock.languages") },
  ];
  return (
    <div
      className={`rounded-[1.375rem] p-5 ${className}`}
      style={{ background: soft }}
      data-testid="landing-v2-service-tiles"
      aria-hidden="true"
    >
      <div className="grid grid-cols-2 gap-3">
        {items.map(({ id, title }) => (
          <ServiceTileMini key={id} id={id} title={title} />
        ))}
      </div>
    </div>
  );
}

function ServiceTileMini({ id, title }: { id: HomeDoorId; title: string }) {
  const fill = LANDING_SERVICE_COLORS[id];
  return (
    <div
      className="relative flex h-[9.375rem] flex-col justify-between overflow-hidden rounded-3xl p-4 shadow-[var(--site-card-shadow)]"
      style={{ background: fill }}
    >
      <LandingServiceDecor />
      <LandingServiceIcon id={id} />
      <p className="relative whitespace-nowrap text-base font-bold" style={{ color: ink }}>
        {title}
      </p>
    </div>
  );
}

export function LandingV2WhenFragment({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const days = [t("site.landingMock.dayMon"), t("site.landingMock.dayTue"), t("site.landingMock.dayWed"), t("site.landingMock.dayThu")];
  const times = ["8:00", "9:00", "10:00", "11:00", "12:00", "1:00"];
  return (
    <div
      className={`rounded-[1.375rem] bg-white p-5 shadow-[var(--site-card-shadow)] ${className}`}
      data-testid="landing-v2-when"
      aria-hidden="true"
    >
      <div className="flex gap-2 overflow-hidden">
        {days.map((d, i) => (
          <div
            key={d}
            className={`flex h-20 min-w-[3.875rem] flex-col items-center justify-center gap-0.5 rounded-[1.25rem] text-xs font-bold ${i === 1 ? "border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] text-[var(--site-pink-dark)]" : "bg-[var(--site-soft)] text-[var(--site-text-2)]"}`}
          >
            <span>{d}</span>
            <span className="font-[family-name:var(--font-manrope)] text-xl font-bold">
              {(8 + i).toString()}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-6 text-lg font-bold text-[var(--site-ink)]">{t("site.landingMock.startTime")}</p>
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {times.map((time, i) => (
          <div
            key={time}
            className={`grid h-12 place-items-center rounded-[0.875rem] text-sm font-bold font-[family-name:var(--font-manrope)] ${i === 2 ? "border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] text-[var(--site-pink-dark)]" : "bg-[var(--site-soft)] text-[var(--site-ink)]"}`}
          >
            {time}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LandingV2TimelineFragment({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const steps = [
    { title: t("site.landingMock.stepSent"), done: true },
    { title: t("site.landingMock.stepAccepted"), done: true },
    { title: t("site.landingMock.stepAwaitingPayment"), done: false },
    { title: t("site.landingMock.stepConfirmed"), done: false },
  ];
  return (
    <div
      className={`rounded-[1.375rem] bg-white p-5 shadow-[var(--site-card-shadow)] ${className}`}
      data-testid="landing-v2-timeline"
      aria-hidden="true"
    >
      <ul className="space-y-4">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <div className="flex flex-col items-center">
              <div
                className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${step.done ? "bg-[#D9F2E3] text-[#0F5A32]" : "border border-[var(--site-line)] bg-white"}`}
              >
                {step.done ? "✓" : ""}
              </div>
              {i < steps.length - 1 ? (
                <div className="my-1 w-px flex-1 bg-[var(--site-line)]" />
              ) : null}
            </div>
            <p
              className={`pt-0.5 text-sm ${step.done ? "font-bold text-[var(--site-ink)]" : "text-[var(--site-text-2)]"}`}
            >
              {step.title}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

const EXAMPLE_PROVIDERS = [
  { nameKey: "site.landingMock.name1", Avatar: SampleAvatarPinkHijab, rating: "4.9", reviews: 32, price: 200 },
  { nameKey: "site.landingMock.name2", Avatar: SampleAvatarDarkHair, rating: "4.8", reviews: 21, price: 180 },
  { nameKey: "site.landingMock.name3", Avatar: SampleAvatarTealHijabGlasses, rating: "5.0", reviews: 9, price: 220 },
];

export function LandingV2ProviderListFragment({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const fill = LANDING_SERVICE_COLORS.babysitting;
  return (
    <div
      className={`${PHONE_SHELL} ${className}`}
      data-testid="landing-v2-app-band"
      aria-hidden="true"
    >
      <div className="relative overflow-hidden rounded-b-[2rem] pb-5" style={{ background: fill }}>
        <ServiceHeaderDecor />
        <StatusBar />
        <div className="relative px-5 pb-1 pt-1">
          <LandingServiceIcon id="babysitting" />
          <h2 className="mt-3 text-2xl font-bold text-[var(--site-ink)]">{t("site.landingMock.babysitter")}</h2>
          <p className="text-sm text-[var(--site-text-2)]">{t("site.landingMock.chooseProvider")}</p>
        </div>
      </div>
      <div className="mx-5 -mt-2 flex flex-col gap-3 pb-5 pt-2">
        {EXAMPLE_PROVIDERS.map((p) => (
          <div
            key={p.nameKey}
            className="rounded-[1.375rem] bg-white p-3.5 shadow-[var(--site-card-shadow)]"
          >
            <div className="flex items-center gap-3">
              <p.Avatar
                background={fill}
                className="h-12 w-12 shrink-0 rounded-full"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-base font-bold text-[var(--site-ink)]">{t(p.nameKey)}.</p>
                  <BadgeCheck
                    className="h-4 w-4 shrink-0 text-[var(--site-pink)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-0.5 text-[0.8125rem] text-[var(--site-text-2)]">{t("site.landingMock.babysitter")}</p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-xs text-[var(--site-text-2)]">
                    <Star
                      className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                      aria-hidden="true"
                    />
                    <span>
                      {p.rating} ({t("site.landingMock.reviews", { n: p.reviews })})
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-xs font-bold text-[var(--site-ink)]">
                    {t("site.landingMock.pricePerHour", { price: p.price })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ServiceHeaderDecor() {
  return (
    <div
      className="pointer-events-none absolute -left-10 top-5 h-[11.25rem] w-[11.25rem] rounded-full bg-white/35"
      aria-hidden="true"
    />
  );
}
