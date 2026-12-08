/** App v2 UI fragments for the marketing landing (no fake names, prices, or ratings). */

import { LANDING_SERVICE_COLORS } from "@/components/site/landingServiceColors";
import type { HomeDoorId } from "@/lib/catalog/homeCategories";

const cream = "var(--site-cream)";
const ink = "var(--site-ink)";
const line = "var(--site-line)";
const PHONE_SHELL =
  "mx-auto w-[18rem] max-w-full overflow-hidden rounded-[2.75rem] bg-[var(--site-cream)] shadow-[var(--site-mock-shadow)] md:w-[20rem]";

function StatusBar() {
  return (
    <div
      className="flex h-11 items-center justify-between px-7 font-[family-name:var(--font-manrope)] text-sm font-bold"
      dir="ltr"
      aria-hidden="true"
    >
      <span>9:41</span>
      <span>●●●</span>
    </div>
  );
}

export function LandingV2HomePhone({ className = "" }: { className?: string }) {
  const tiles: { id: HomeDoorId; title: string; sub?: string; wide?: boolean }[] = [
    { id: "babysitting", title: "جليسة أطفال", sub: "بالساعة أو يوم كامل" },
    { id: "quran", title: "حصة تحفيظ" },
    { id: "elderly-care", title: "رعاية كبار السن" },
    { id: "languages", title: "مدرس لغات" },
    { id: "music", title: "مدرس موسيقى", wide: true },
  ];
  return (
    <div
      className={`${PHONE_SHELL} ${className}`}
      data-testid="landing-v2-hero-phone"
      aria-hidden="true"
    >
      <StatusBar />
      <div className="px-5 pb-6">
        <div className="flex items-center justify-between gap-3 py-2">
          <div className="inline-flex max-w-[70%] items-center gap-1.5 rounded-full bg-white px-3 py-2 text-sm font-bold text-[var(--site-ink)]">
            <span className="opacity-70">📍</span>
            <span className="truncate">الشيخ زايد</span>
          </div>
          <div className="grid h-11 w-11 place-items-center rounded-full bg-white" />
        </div>
        <p className="mt-2 text-sm text-[var(--site-text-2)]">مرحبا</p>
        <h2 className="mt-1 text-2xl font-bold leading-9 text-[var(--site-ink)]">
          ماذا تحتاج اليوم؟
        </h2>
        <div className="mt-5 flex flex-wrap gap-3">
          {tiles.map((tile) => (
            <div
              key={tile.id}
              className={`flex flex-col justify-between rounded-3xl p-4 ${tile.wide ? "h-[4.75rem] w-full flex-row items-center" : "h-32 min-w-[calc(50%-0.375rem)] flex-1"}`}
              style={{ background: LANDING_SERVICE_COLORS[tile.id] }}
            >
              <div className="grid h-11 w-11 place-items-center rounded-full bg-white/70 text-lg">
                ◦
              </div>
              <div>
                <p className="text-base font-bold text-[var(--site-ink)]">{tile.title}</p>
                {tile.sub ? <p className="text-xs text-[#1f5257]">{tile.sub}</p> : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function LandingV2ServiceTilesFragment({ className = "" }: { className?: string }) {
  const ids: HomeDoorId[] = ["babysitting", "quran", "elderly-care", "languages"];
  const titles = ["جليسة أطفال", "حصة تحفيظ", "رعاية كبار السن", "مدرس لغات"];
  return (
    <div
      className={`rounded-[1.25rem] bg-[${cream}] p-5 ${className}`}
      style={{ background: cream }}
      data-testid="landing-v2-service-tiles"
      aria-hidden="true"
    >
      <div className="grid grid-cols-2 gap-3">
        {ids.map((id, i) => (
          <div
            key={id}
            className="flex h-32 flex-col justify-between rounded-3xl p-4"
            style={{ background: LANDING_SERVICE_COLORS[id] }}
          >
            <div className="h-11 w-11 rounded-full bg-white/70" />
            <p className="text-base font-bold" style={{ color: ink }}>
              {titles[i]}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LandingV2WhenFragment({ className = "" }: { className?: string }) {
  const days = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس"];
  const times = ["8:00", "9:00", "10:00", "11:00", "12:00", "1:00"];
  return (
    <div
      className={`rounded-[1.25rem] bg-white p-5 ${className}`}
      data-testid="landing-v2-when"
      aria-hidden="true"
    >
      <div className="flex gap-2 overflow-hidden">
        {days.map((d, i) => (
          <div
            key={d}
            className={`flex h-[4.75rem] min-w-16 flex-col items-center justify-center rounded-[1.25rem] text-sm font-bold ${i === 1 ? "border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] text-[var(--site-pink-dark)]" : "bg-[var(--site-soft)] text-[var(--site-text-2)]"}`}
          >
            <span>{d}</span>
            <span className="font-[family-name:var(--font-manrope)] text-xl font-bold">
              {(8 + i).toString()}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-6 text-sm font-bold text-[var(--site-ink)]">وقت البداية</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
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
      className={`rounded-[1.25rem] bg-white p-5 ${className}`}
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
  return (
    <div
      className={`${PHONE_SHELL} ${className}`}
      data-testid="landing-v2-app-band"
      aria-hidden="true"
    >
      <div style={{ background: fill }} className="pb-4">
        <StatusBar />
        <div className="px-5 pb-2">
          <div className="h-11 w-11" />
          <h2 className="mt-2 text-2xl font-bold text-[var(--site-ink)]">جليسة أطفال</h2>
          <p className="text-sm text-[var(--site-text-2)]">مقدمون بالقرب منك</p>
        </div>
      </div>
      <div className="mx-5 -mt-2 rounded-[1.25rem] bg-white p-4">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className={`flex items-center gap-3 py-4 ${row < 2 ? "border-b border-[var(--site-line)]" : ""}`}
          >
            <div
              className="grid h-[3.25rem] w-[3.25rem] place-items-center rounded-full text-lg font-bold"
              style={{ background: fill, color: ink }}
            >
              ؟
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-2.5 w-24 rounded-full bg-[color-mix(in_srgb,var(--site-ink)_12%,transparent)]" />
              <div className="h-2 w-40 max-w-full rounded-full bg-[color-mix(in_srgb,var(--site-ink)_8%,transparent)]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
