import type { AvatarArtColor } from "@shared/avatar/avatarArt";
import type { HomeDoorId } from "@shared/catalog/homeCategories";

/**
 * App v4 design tokens (issue #847). Aligned with `siteMarketing.css` and
 * `docs/design/app-v2/screens4.html`. Page background is always white.
 */
export const colors = {
  brand: "#E60D6D",
  brandText: "#C10B5B",
  brandForeground: "#FFFFFF",
  brandTint: "#FFE3EF",
  brandTintStrong: "#FFD0E4",
  brandPressed: "#C10B5B",
  brandGradientEnd: "#FF4F98",
  ink: "#1A0F16",
  foreground: "#1A0F16",
  muted: "#5B4E56",
  mutedLight: "#8F838A",
  background: "#FFFFFF",
  surface: "#FFFFFF",
  /** Soft fills (chips, icon circles, fields). */
  surface2: "#F7F5F8",
  border: "#EFE9EC",
  plum: "#2A0F22",
  /** Text and fills on the dark plum band (provider home, v5). */
  onPlumMuted: "#FFFFFFCC",
  plumRing: "#FFFFFF66",
  plumFill: "#FFFFFF1F",
  plumPill: "#FFFFFF1A",
  onlineDot: "#3DDC84",
  dangerAction: "#B3261E",
  disabledFill: "#EFE9EC",
  success: "#1F9D63",
  warning: "#D88A0B",
  /** Contrast-safe on `warningTint` (matches site `warning-text`). */
  warningText: "#945800",
  ratingGold: "#F5B301",
  destructive: "#D6342C",
  lavender: "#8E6CD8",
  lavenderTint: "#EFEAFB",
  destructiveTint: "#FBE7E6",
  successTint: "#E7F7EF",
  warningTint: "#FFF5DF",
  composerWarningTint: "#FEF3C7",
  chatPresenceNotice: "#D9F5E780",
  brandHighlightOverlay: "#E60D6D08",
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
  oauthFacebookBlue: "#1877F2",
  /** Unselected payment-radio ring and muted promo dashes (v5). */
  selectionRadioOff: "#D9D0D5",
  /** Official OAuth brand marks (login buttons only). */
  brandFacebook: "#1877F2",
  brandGoogleYellow: "#FFC107",
  brandGoogleRed: "#FF3D00",
  brandGoogleGreen: "#4CAF50",
  brandGoogleBlue: "#1976D2",
  /** Frosted white over service-colour bands (v5 profile/detail). */
  overlayWhite70: "#FFFFFFB3",
  overlayWhite35: "#FFFFFF59",
  overlayWhite60: "#FFFFFF99",
  /** Dim layer behind bottom sheets (neutral and promo-picker plum). */
  scrimNeutral: "#00000059",
  scrimPlum: "#2A0F2273",
  mockBar: "#D8D0D4",
  mockMuted: "#E8E0E4",
  /** Illustrated avatars (no photo). Same values as `AVATAR_ART_PALETTE` on the website. */
  avatarInk: "#2B2330",
  avatarNeutralBg: "#ECE6EA",
  avatarNeutralFigure: "#BBAEB6",
  avatarMaleBg: "#DCE8FF",
  avatarMaleSkin: "#E8B48A",
  avatarMaleSkinShade: "#D49A70",
  avatarMaleHair: "#2A1D1F",
  avatarMaleShirt: "#3D6FD1",
  avatarMaleCollar: "#FFFFFF",
  avatarMaleBlush: "#E08A73",
  avatarFemaleBg: "#FFE3EF",
  avatarFemaleSkin: "#F2C4A0",
  avatarFemaleBlush: "#E98A8A",
  avatarFemaleClothes: "#F4A9C0",
  avatarFemaleSkinShade: "#DDA77F",
  avatarFemaleHair: "#2A1D1F",
} as const;

/** Colour names of the shared avatar art (`@shared/avatar/avatarArt`) mapped to tokens. */
export const avatarArtColors: Record<AvatarArtColor, string> = {
  ink: colors.avatarInk,
  neutralBg: colors.avatarNeutralBg,
  neutralFigure: colors.avatarNeutralFigure,
  maleBg: colors.avatarMaleBg,
  maleSkin: colors.avatarMaleSkin,
  maleSkinShade: colors.avatarMaleSkinShade,
  maleHair: colors.avatarMaleHair,
  maleShirt: colors.avatarMaleShirt,
  maleCollar: colors.avatarMaleCollar,
  maleBlush: colors.avatarMaleBlush,
  femaleBg: colors.avatarFemaleBg,
  femaleSkin: colors.avatarFemaleSkin,
  femaleBlush: colors.avatarFemaleBlush,
  femaleClothes: colors.avatarFemaleClothes,
  femaleSkinShade: colors.avatarFemaleSkinShade,
  femaleHair: colors.avatarFemaleHair,
};

export const serviceColors: Record<HomeDoorId, string> = {
  babysitting: "#CDEFF2",
  quran: "#BFE8D2",
  "elderly-care": "#CFE0FF",
  languages: "#E4D4FF",
  music: "#FFC9DC",
  tutoring: "#E4D4FF",
};

/** Service accent (icons, progress) — app v4. */
export const serviceAccentColors: Record<HomeDoorId, string> = {
  babysitting: "#2E9AA6",
  quran: "#2E8B5B",
  "elderly-care": "#3D6FD1",
  languages: "#7A4FD6",
  music: "#D2437A",
  tutoring: "#7A4FD6",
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
  lg: 22,
  xl: 22,
  card: 22,
  tile: 24,
  iconTile: 16,
  time: 14,
  sheet: 28,
  headerCurve: 32,
  stickyBar: 24,
  pill: 999,
} as const;

/** 4, 8, 12, 16, 24, 32 — screen margin 20, section gap 24. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const sectionGap = space.xxl;
export const screenMargin = space.xl;

/** Type scale: nothing below 13px. */
export const fontSize = {
  /** Big money figure on the provider home band. */
  numeral: 34,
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
  numeral: 44,
  display: 40,
  h1: 36,
  h2: 28,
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

/**
 * iOS cuts a line shorter than the font's own from the top. Noto Kufi keeps 0.615 of the font
 * size below the baseline and draws «أ» 0.974 above it, so an Arabic line needs 1.6.
 */
export function minIosArabicLine(px: number): number {
  return Math.ceil(px * 1.6);
}

/** @deprecated Prefer `lineHeights` from the type scale. */
export function lineHeightFor(px: number): number {
  return Math.round(px * (px >= 16 ? 1.5 : 1.35));
}

export const fonts = {
  ar: {
    regular: "NotoKufiArabic_400Regular",
    bold: "NotoKufiArabic_700Bold",
    heavy: "NotoKufiArabic_700Bold",
  },
  en: { regular: "Manrope_400Regular", bold: "Manrope_700Bold", heavy: "Manrope_800ExtraBold" },
} as const;

/** App v4: white cards lift with shared shadow; sticky bars cast upward. */
export const shadow = {
  card: {
    shadowColor: colors.plum,
    shadowOpacity: 0.08,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  iconTile: {
    shadowColor: colors.plum,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  primaryButton: {
    shadowColor: colors.brand,
    shadowOpacity: 0.28,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  sticky: {
    shadowColor: colors.plum,
    shadowOpacity: 0.08,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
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

/** PO override (v4): selected chips/cells use light pink, not ink. */
export const selectionControl = {
  selected: {
    backgroundColor: colors.brandTint,
    borderColor: colors.brand,
    borderWidth: 2,
  },
  unselected: {
    backgroundColor: colors.surface2,
    borderColor: "transparent",
    borderWidth: 2,
  },
} as const;

/** @deprecated Use `selectionControl.selected` */
export const chipSelected = selectionControl.selected;
