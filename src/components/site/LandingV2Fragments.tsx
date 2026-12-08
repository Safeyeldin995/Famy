/** App v4 UI fragments for the marketing landing (no fake names, prices, ratings, or counts). */

import {
  LANDING_SERVICE_ACCENTS,
  LANDING_SERVICE_COLORS,
} from "@/components/site/landingServiceColors";
import type { HomeDoorId } from "@/lib/catalog/homeCategories";

const ink = "var(--site-ink)";
const soft = "var(--site-soft)";
const PHONE_SHELL =
  "mx-auto w-[18rem] max-w-full overflow-hidden rounded-[2.75rem] bg-white shadow-[var(--site-mock-shadow)] md:w-[20rem]";

function StatusBar({ light = false }: { light?: boolean }) {
  return (
    <div
      className={`flex h-11 items-center justify-between px-7 font-[family-name:var(--font-manrope)] text-sm font-bold ${light ? "text-white" : "text-[var(--site-ink)]"}`}
      dir="ltr"
      aria-hidden="true"
    >
      <span>9:41</span>
      <span>●●●</span>
    </div>
  );
}

function ServiceTileDecor() {
  return (
    <div
      className="pointer-events-none absolute -bottom-[2.125rem] -left-[1.625rem] h-[6.875rem] w-[6.875rem] rounded-full bg-white/35"
      aria-hidden="true"
    />
  );
}

function ServiceIconTile({ accent }: { accent: string }) {
  return (
    <div
      className="relative z-[1] grid h-[3.25rem] w-[3.25rem] place-items-center rounded-2xl bg-white shadow-[0_4px_12px_rgba(42,15,34,0.06)]"
      aria-hidden="true"
    >
      <span className="h-7 w-7 rounded-lg opacity-90" style={{ background: accent }} />
    </div>
  );
}

function HomeServiceTile({
  id,
  title,
  sub,
  wide,
}: {
  id: HomeDoorId;
  title: string;
  sub?: string;
  wide?: boolean;
}) {
  const fill = LANDING_SERVICE_COLORS[id];
  const accent = LANDING_SERVICE_ACCENTS[id];
  return (
    <div
      className={`relative overflow-hidden rounded-3xl p-4 shadow-[var(--site-card-shadow)] ${wide ? "col-span-2 flex h-[5.25rem] items-center gap-3.5" : "flex h-[9.375rem] flex-col justify-between"}`}
      style={{ background: fill }}
    >
      <ServiceTileDecor />
      <ServiceIconTile accent={accent} />
      <div className={wide ? "relative min-w-0 flex-1" : "relative"}>
        <p className="text-lg font-bold leading-7 text-[var(--site-ink)]">{title}</p>
        {sub ? (
          <p className="text-[0.8125rem] leading-5 text-[var(--site-ink)] opacity-70">{sub}</p>
        ) : null}
      </div>
    </div>
  );
}

export function LandingV2HomePhone({ className = "" }: { className?: string }) {
  const tiles: { id: HomeDoorId; title: string; sub?: string; wide?: boolean }[] = [
    { id: "babysitting", title: "جليسة أطفال", sub: "بالساعة أو يوم كامل" },
    { id: "quran", title: "حصة تحفيظ", sub: "في المنزل أو أونلاين" },
    { id: "elderly-care", title: "رعاية كبار السن", sub: "مرافقة وتمريض" },
    { id: "languages", title: "مدرس لغات", sub: "للصغار والكبار" },
    { id: "music", title: "مدرس موسيقى", wide: true },
  ];
  return (
    <div
      className={`${PHONE_SHELL} ${className}`}
      data-testid="landing-v2-hero-phone"
      aria-hidden="true"
    >
      <div
        className="rounded-b-[2rem] pb-10"
        style={{ background: "var(--site-brand-gradient)" }}
      >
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
          <p className="text-sm opacity-90">مرحبا</p>
          <h2 className="mt-1 text-2xl font-bold leading-9">ماذا تحتاج اليوم؟</h2>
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
  const items: { id: HomeDoorId; title: string }[] = [
    { id: "babysitting", title: "جليسة أطفال" },
    { id: "quran", title: "حصة تحفيظ" },
    { id: "elderly-care", title: "رعاية كبار السن" },
    { id: "languages", title: "مدرس لغات" },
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
  const accent = LANDING_SERVICE_ACCENTS[id];
  return (
    <div
      className="relative flex h-[9.375rem] flex-col justify-between overflow-hidden rounded-3xl p-4 shadow-[var(--site-card-shadow)]"
      style={{ background: fill }}
    >
      <ServiceTileDecor />
      <ServiceIconTile accent={accent} />
      <p className="relative text-base font-bold" style={{ color: ink }}>
        {title}
      </p>
    </div>
  );
}

export function LandingV2WhenFragment({ className = "" }: { className?: string }) {
  const days = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس"];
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
      <p className="mt-6 text-lg font-bold text-[var(--site-ink)]">وقت البداية</p>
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
  const steps = [
    { title: "تم إرسال الطلب", done: true },
    { title: "قبل مقدم الخدمة الحجز", done: true },
    { title: "في انتظار الدفع", done: false },
    { title: "مؤكد", done: false },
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

export function LandingV2ProviderListFragment({ className = "" }: { className?: string }) {
  const fill = LANDING_SERVICE_COLORS.babysitting;
  const accent = LANDING_SERVICE_ACCENTS.babysitting;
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
          <div className="grid h-11 w-11 place-items-center rounded-full bg-white/70" aria-hidden="true">
            ◦
          </div>
          <h2 className="mt-3 text-2xl font-bold text-[var(--site-ink)]">جليسة أطفال</h2>
          <p className="text-sm text-[var(--site-text-2)]">اختر مقدم الخدمة المناسب</p>
        </div>
      </div>
      <div className="mx-5 -mt-2 flex flex-col gap-3 pb-5 pt-2">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="rounded-[1.375rem] bg-white p-3.5 shadow-[var(--site-card-shadow)]"
          >
            <div className="flex items-center gap-3">
              <div
                className="grid h-16 w-16 shrink-0 place-items-center rounded-full"
                style={{ background: fill }}
                aria-hidden="true"
              >
                <span
                  className="h-8 w-8 rounded-full opacity-55"
                  style={{ background: accent }}
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold text-[var(--site-ink)]">مقدم الخدمة</p>
                <p className="mt-1 text-[0.8125rem] text-[var(--site-text-2)]">جليسة أطفال</p>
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