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
  /** Tertiary copy (`text-3` in app-v2 spec). */
  subtle: "#8F838A",
  background: "#FFFFFF",
  surface: "#FFFFFF",
  surface2: "#F7F5F8",
  border: "#EFE9EC",
  brandGradientStart: "#F10E72",
  brandGradientEnd: "#FF4F98",
  headerGlass: "rgba(255,255,255,0.2)",
  tileDecorCircle: "rgba(255,255,255,0.35)",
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
  brandPrimaryGlow: "rgba(241,14,114,0.28)",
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
  iconWashOnTile: "rgba(255,255,255,0.7)",
} as const;

export const serviceColors: Record<HomeDoorId, string> = {
  babysitting: "#CDEFF2",
  quran: "#BFE8D2",
  "elderly-care": "#CFE0FF",
  languages: "#E4D4FF",
  music: "#FFC9DC",
  tutoring: "#E4D4FF",
};

/** Darker accents for progress bars and booking chrome. */
export const serviceAccents: Record<HomeDoorId, string> = {
  babysitting: "#2E9AA6",
  quran: "#2E8B5B",
  "elderly-care": "#3D6FD1",
  languages: "#7A4FD6",
  music: "#D2437A",
  tutoring: "#7A4FD6",
};

/** Caption colour on service-coloured tiles (app-v2). */
export const serviceTileSubtitleColors: Partial<Record<HomeDoorId, string>> = {
  babysitting: "#1F5257",
  quran: "#2F4F3F",
  "elderly-care": "#334766",
  languages: "#43356A",
  music: "#6A3346",
};

export function serviceAccentForCategory(slug: string | null | undefined): string {
  if (slug && slug in serviceAccents) return serviceAccents[slug as HomeDoorId];
  return colors.brand;
}

export function serviceColorForCategory(slug: string | null | undefined): string {
  if (slug && slug in serviceColors) return serviceColors[slug as HomeDoorId];
  return colors.surface2;
}

export const radius = {
  sm: 12,
  md: 12,
  lg: 22,
  tile: 24,
  time: 14,
  serviceIcon: 16,
  xl: 22,
  sheet: 32,
  pill: 999,
  stickyTop: 24,
} as const;

export const metrics = {
  buttonHeight: 54,
  chipHeight: 40,
  serviceTileHeight: 150,
  musicTileHeight: 84,
  providerRowAvatar: 52,
  profileHeroHeight: 200,
  profileAvatar: 104,
  stickyBarPaddingBottom: 30,
  bottomNavHeight: 84,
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
  tileTitle: 17,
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
  tileTitle: 24,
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

/** Cards are flat on cream; only sticky chrome and sheets lift. */
export const shadow = {
  card: {
    shadowColor: colors.plum,
    shadowOpacity: 0.08,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  serviceIcon: {
    shadowColor: colors.plum,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  sticky: {
    shadowColor: colors.plum,
    shadowOpacity: 0.08,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
  },
  primaryButton: {
    shadowColor: colors.brand,
    shadowOpacity: 0.28,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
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
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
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