/** Tailwind class bundles aligned with app v5 (`mobile/src/ui/theme.ts`, `siteMarketing.css`). */

export const v5SelectionSelected =
  "border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] font-bold text-[var(--site-pink-dark)]";

export const v5SelectionUnselected =
  "border border-[var(--site-line)] bg-[var(--site-soft)] text-[var(--site-ink)]";

export function v5Selection(active: boolean): string {
  return active ? v5SelectionSelected : v5SelectionUnselected;
}

export const v5Card = "rounded-[1.375rem] bg-white shadow-[var(--site-card-shadow)]";

export const v5PromoOfferCard =
  "relative overflow-hidden rounded-[1.375rem] border-2 border-dashed border-[var(--site-pink)] bg-[var(--site-pink-tint)] p-4 shadow-[var(--site-card-shadow)]";

export const v5EmptyDashed =
  "rounded-[1.25rem] border border-dashed border-[var(--site-line)] bg-[var(--site-soft)] p-6 text-center text-sm font-semibold text-muted-foreground";

export const v5SegmentedTrack = "flex gap-1 rounded-full bg-[var(--site-soft)] p-1";

export function v5SegmentedTab(active: boolean): string {
  return active
    ? "rounded-full bg-white px-4 py-2 text-pro-13 font-bold text-[var(--site-pink-dark)] shadow-sm"
    : "rounded-full px-4 py-2 text-pro-13 font-bold text-[var(--site-text-2)]";
}

export const v5StickyBar =
  "fixed inset-x-0 bottom-0 z-[100] rounded-t-3xl border-t border-[var(--site-line)] bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 shadow-[0_-8px_24px_rgba(42,15,34,0.08)]";

export const v5BrandGradientHeader =
  "rounded-b-[2rem] bg-[image:var(--site-brand-gradient)] px-5 pb-8 pt-6 text-white";

export const v5BackCircle =
  "focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--site-soft)] text-[var(--site-ink)]";
