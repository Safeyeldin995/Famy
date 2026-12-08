import type { HomeDoorId } from "@shared/catalog/homeCategories";

/**
 * Design tokens aligned with the marketing site (`siteMarketing.css`) and the
 * consolidated mobile design spec (Dec 2026). Screens must import colours from here.
 */
export const colors = {
  brand: "#F10E72",
  brandText: "#C10B5B",
  brandForeground: "#FFFFFF",
  brandTint: "#FFE3EF",
  brandTintStrong: "#FFD0E4",
  brandPressed: "#C10B5B",
  ink: "#1A0F16",
  foreground: "#1A0F16",
  muted: "#5B4E56",
  background: "#FFF6EE",
  surface: "#FFFFFF",
  surface2: "#F5EBE3",
  border: "#EADFE4",
  plum: "#2A0F22",
  dangerAction: "#B3261E",
  disabledFill: "#EADFE4",
  success: "#1F9D63",
  warning: "#D88A0B",
  ratingGold: "#F5B301",
  destructive: "#D6342C",
  lavender: "#8E6CD8",
  lavenderTint: "#EFEAFB",
  destructiveTint: "#FBE7E6",
  successTint: "#E7F7EF",
  warningTint: "#FFF5DF",
  composerWarningTint: "#FEF3C7",
  brandGradientStart: "#F32B88",
  chatPresenceNotice: "#D9F5E780",
  brandHighlightOverlay: "#F10E7208",
  /** Status chip fills (fixed map in the design spec). */
  chipPendingBg: "#FFF1CC",
  chipPendingFg: "#7A5200",
  chipConfirmedBg: "#D9F2E3",
  chipConfirmedFg: "#0F5A32",
  chipCancelledBg: "#F0E6EA",
  chipCancelledFg: "#5B4E56",
  chipPaymentDueBg: "#FFE3EF",
  chipPaymentDueFg: "#C10B5B",
  /** Legacy status pill tokens (prefer `statusChipStyle`). */
  statusCompletedBg: "#D9F2E3",
  statusPendingBg: "#FFF1CC",
  statusActiveBg: "#D9F2E3",
  paymentMarkBackground: "#000000",
  paymentMarkForeground: "#FFFFFF",
  oauthAppleBackground: "#000000",
  mockBar: "#D8D0D4",
  mockMuted: "#E8E0E4",
} as const;

export const serviceColors: Record<HomeDoorId, string> = {
  babysitting: "#CDEFF2",
  quran: "#BFE8D2",
  "elderly-care": "#CFE0FF",
  languages: "#E4D4FF",
  music: "#FFC9DC",
  tutoring: "#E4D4FF",
};

/** Darker accent for progress bars and focused booking chrome (app v2). */
export const serviceAccentColors: Record<HomeDoorId, string> = {
  babysitting: "#4FB3BD",
  quran: "#3D9E6E",
  "elderly-care": "#6B9AE8",
  languages: "#9B7AE8",
  music: "#E88AAB",
  tutoring: "#9B7AE8",
};

/** Body copy on service-coloured tiles (app v2). */
export const serviceOnColor: Partial<Record<HomeDoorId, string>> = {
  babysitting: "#1F5257",
};

export function serviceColorForCategory(slug: string | null | undefined): string {
  if (slug && slug in serviceColors) return serviceColors[slug as HomeDoorId];
  return colors.surface2;
}

export function serviceAccentForCategory(slug: string | null | undefined): string {
  if (slug && slug in serviceAccentColors) return serviceAccentColors[slug as HomeDoorId];
  return colors.ink;
}

export const radius = {
  sm: 12,
  md: 12,
  lg: 20,
  card: 22,
  xl: 20,
  tile: 24,
  time: 14,
  sheet: 28,
  pill: 999,
} as const;

/** 4, 8, 12, 16, 24, 32 — screen margin 20, section gap 24. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const sectionGap = space.xxl;
export const screenMargin = space.xl;

/** Type scale: nothing below 13px. */
export const fontSize = {
  display: 28,
  h1: 24,
  h2: 18,
  body: 15,
  label: 14,
  caption: 13,
  nav: 12,
  /** Legacy aliases mapped to the new scale. */
  xs: 13,
  sm: 13,
  md: 16,
  lg: 16,
  xl: 16,
  xxl: 18,
  button: 14,
  title: 22,
  hero: 28,
  heroTitle: 22,
  heroTitleLine: 30,
} as const;

export const lineHeights: { [K in keyof typeof fontSize]: number } = {
  display: 40,
  h1: 36,
  h2: 26,
  body: 24,
  label: 20,
  caption: 18,
  nav: 16,
  xs: 18,
  sm: 18,
  md: 24,
  lg: 24,
  xl: 24,
  xxl: 26,
  button: 20,
  title: 30,
  hero: 36,
  heroTitle: 30,
  heroTitleLine: 36,
};

/** Noto Kufi is wider/taller than Plex; scale Arabic UI type slightly. */
export const ARABIC_FONT_FACTOR = 0.92;

export function scaledFontSize(px: number, language: string): number {
  if (language === "en") return px;
  return Math.round(px * ARABIC_FONT_FACTOR * 2) / 2;
}

/** @deprecated Prefer `lineHeights` from the type scale. */
export function lineHeightFor(px: number): number {
  return Math.round(px * (px >= 16 ? 1.5 : 1.35));
}

const AVATAR_INITIAL_BY_DIAMETER: { min: number; size: keyof typeof fontSize }[] = [
  { min: 64, size: "h1" },
  { min: 48, size: "h2" },
  { min: 0, size: "body" },
];

export function fontSizeTokenForAvatarInitial(diameter: number): keyof typeof fontSize {
  return AVATAR_INITIAL_BY_DIAMETER.find((row) => diameter >= row.min)!.size;
}

export const fonts = {
  ar: {
    regular: "NotoKufiArabic_400Regular",
    bold: "NotoKufiArabic_700Bold",
    heavy: "NotoKufiArabic_700Bold",
  },
  en: { regular: "Manrope_400Regular", bold: "Manrope_700Bold", heavy: "Manrope_800ExtraBold" },
} as const;

/** Card lift on white surfaces; sticky chrome and sheets use stronger shadows. */
export const shadow = {
  card: {
    shadowColor: colors.ink,
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  sticky: {
    shadowColor: colors.ink,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 4,
  },
  sheet: {
    shadowColor: colors.ink,
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -4 },
    elevation: 4,
  },
} as const;

export const surfaces = {
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.md,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
} as const;

export const chipSelected = {
  backgroundColor: colors.ink,
  borderColor: colors.ink,
} as const;
