import type { HomeDoorId } from "@shared/catalog/homeCategories";

/**
 * Design tokens aligned with the marketing site (`siteMarketing.css`) so both
 * apps look like one product. Keep names stable for shared UI imports.
 */
export const colors = {
  brand: "#F10E72",
  // 4.53:1 against brandTint and 5.22:1 against white for normal-size text.
  brandText: "#D40C60",
  brandForeground: "#FFFFFF",
  brandTint: "#FFE3EF",
  brandTintStrong: "#FFD0E4",
  ink: "#1A0F16",
  foreground: "#1A0F16",
  muted: "#5B4E56",
  background: "#FFF6EE",
  surface: "#FFFFFF",
  surface2: "#F5EBE3",
  border: "#EADFE4",
  plum: "#2A0F22",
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
  /** Online / typing indicator chip above chat threads. */
  chatPresenceNotice: "#D9F5E780",
  brandHighlightOverlay: "#F10E7208",
  statusCompletedBg: "#1F9D6326",
  statusPendingBg: "#F10E721A",
  statusActiveBg: "#1A0F161A",
  /** Apple Pay / Sign in with Apple marks (brand-mandated). */
  paymentMarkBackground: "#000000",
  paymentMarkForeground: "#FFFFFF",
  oauthAppleBackground: "#000000",
  /** Marketing site service tile fills (same as `landingServiceColors.ts`). */
  mockBar: "#D8D0D4",
  mockMuted: "#E8E0E4",
} as const;

/** Per-service door fills — same values as the website landing palette. */
export const serviceColors: Record<HomeDoorId, string> = {
  babysitting: "#FFD9A8",
  quran: "#BFE8D2",
  "elderly-care": "#CFE0FF",
  languages: "#E4D4FF",
  music: "#FFC9DC",
  tutoring: "#E4D4FF",
};

export function serviceColorForCategory(slug: string | null | undefined): string {
  if (slug && slug in serviceColors) return serviceColors[slug as HomeDoorId];
  return colors.brandTint;
}

export const radius = { sm: 12, md: 12, lg: 20, xl: 20, pill: 999 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

/**
 * Mobile type scale (phone density, smaller than the desktop web scale).
 * Arabic (IBM Plex Sans Arabic) uses the same px as Manrope via `Text`.
 */
export const fontSize = {
  xs: 11,
  sm: 12,
  /** Default body copy. */
  md: 14,
  lg: 15,
  xl: 16,
  /** Section titles. */
  xxl: 18,
  button: 15,
  title: 20,
  hero: 24,
  /** Customer hero header title on gradient screens. */
  heroTitle: 22,
  heroTitleLine: 28,
} as const;

/** Plex matches Manrope at the same token sizes; no Arabic shrink factor. */
export const ARABIC_FONT_FACTOR = 1;

/** Font size for the active language (Arabic scaled by `ARABIC_FONT_FACTOR`, rounded to 0.5). */
export function scaledFontSize(px: number, language: string): number {
  if (language === "en") return px;
  return Math.round(px * ARABIC_FONT_FACTOR * 2) / 2;
}

/** Line height: 1.35× for body sizes, 1.2× for headings (16px and up). */
export function lineHeightFor(px: number): number {
  return Math.round(px * (px >= 16 ? 1.2 : 1.35));
}

const AVATAR_INITIAL_BY_DIAMETER: { min: number; size: keyof typeof fontSize }[] = [
  { min: 64, size: "title" },
  { min: 48, size: "xxl" },
  { min: 0, size: "lg" },
];

export function fontSizeTokenForAvatarInitial(diameter: number): keyof typeof fontSize {
  return AVATAR_INITIAL_BY_DIAMETER.find((row) => diameter >= row.min)!.size;
}

export const fonts = {
  ar: {
    regular: "IBMPlexSansArabic_400Regular",
    bold: "IBMPlexSansArabic_700Bold",
    heavy: "IBMPlexSansArabic_700Bold",
  },
  en: { regular: "Manrope_400Regular", bold: "Manrope_700Bold", heavy: "Manrope_800ExtraBold" },
} as const;

/** Flat surfaces: cards rely on a 1px border only. */
export const shadow = {
  card: {
    shadowColor: "transparent",
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  /** Floating chrome (bottom tab bar, chips on Home). */
  float: {
    shadowColor: colors.ink,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
} as const;

/** Selected chips/cards: brand tint fill + accent border. */
export const selectedOutline = {
  borderWidth: 1.5,
  borderColor: colors.brand,
  backgroundColor: colors.brandTint,
} as const;
