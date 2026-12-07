/** Public marketing site design tokens (2025–26 product-site scale). */
export const sitePageBg = "bg-background";
export const siteHeroTitle =
  "font-extrabold leading-[1.1] tracking-tight text-balance text-foreground [font-size:2.5rem] md:[font-size:4.25rem]";
export const siteSectionTitle =
  "font-extrabold leading-[1.1] tracking-tight text-balance text-foreground [font-size:2rem] md:[font-size:2.75rem]";
export const siteSubpageTitle =
  "font-extrabold leading-[1.1] tracking-tight text-foreground [font-size:2rem] md:[font-size:2.5rem]";
export const siteBody = "text-[1.0625rem] leading-relaxed text-muted-foreground md:text-[1.125rem]";
export const siteSectionY = "py-14 md:py-20";
export const siteContainer = "rounded-[1.75rem] md:rounded-[2rem]";
export const sitePanel = "bg-white shadow-[0_24px_80px_-40px_rgba(33,16,28,0.18)]";
export const siteDoorCta =
  "focus-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-brand px-5 text-pro-13 font-extrabold text-brand-foreground shadow-sm transition-colors hover:bg-brand/90 md:text-pro-14";
export const siteDoorCtaGhost =
  "focus-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-brand/25 bg-white px-5 text-pro-13 font-extrabold text-brand md:text-pro-14";
export const siteIconTile =
  "grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand/12 text-brand md:h-14 md:w-14";

/** Bento cell span classes by door id (desktop 6-column grid). */
export function siteBentoCellClass(key: string, size: "large" | "small"): string {
  if (size === "large") {
    return "lg:col-span-3 lg:row-span-2 min-h-[12rem] md:min-h-[16rem]";
  }
  const colStart: Record<string, string> = {
    "elderly-care": "lg:col-start-1 lg:row-start-3",
    languages: "lg:col-start-3 lg:row-start-3",
    music: "lg:col-start-5 lg:row-start-3",
    tutoring: "lg:col-start-1 lg:row-start-3",
  };
  return `lg:col-span-2 lg:row-span-1 min-h-[9rem] ${colStart[key] ?? "lg:row-start-3"}`;
}
