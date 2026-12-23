/** Public marketing site design tokens (2025–26 product-site scale). */
export const sitePageBg = "";
export const siteHeroTitle = "site-h1";
export const siteSectionTitle = "site-h2";
export const siteSubpageTitle = "site-h2";
export const siteBody = "site-body";
export const siteSectionY = "py-16 md:py-[7.5rem]";
export const siteContainer = "";
/** v5 card: white, 22px radius, soft shadow — no border. */
export const siteCard = "site-card";
export const sitePanel = "site-card";
export const siteDoorCta =
  "focus-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-brand px-5 text-pro-13 font-extrabold text-brand-foreground shadow-sm transition-colors hover:bg-[var(--site-pink-dark)] md:text-pro-14";
export const siteIconTile =
  "grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand/12 text-brand md:h-14 md:w-14";

/** Bento cell span classes by door id (desktop 6-column grid). */
export function siteBentoCellClass(key: string, size: "large" | "small"): string {
  if (size === "large") {
    return "lg:col-span-3 lg:row-span-2";
  }
  const colStart: Record<string, string> = {
    "elderly-care": "lg:col-start-1 lg:row-start-3",
    languages: "lg:col-start-3 lg:row-start-3",
    music: "lg:col-start-5 lg:row-start-3",
    tutoring: "lg:col-start-1 lg:row-start-3",
  };
  return `lg:col-span-2 lg:row-span-1 ${colStart[key] ?? "lg:row-start-3"}`;
}
