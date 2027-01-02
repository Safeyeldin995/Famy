import { normalizeAvatarStyle, type AvatarStyle } from "@/lib/avatar/avatarStyle";
import { isFixedPackage, packageLabel, type PackageService } from "@/lib/pricing/servicePackages";
import { formatEGP } from "@/lib/utils";
import {
  formatProviderPriceWithAmount,
  type ProviderPriceService,
} from "@/lib/pricing/providerPriceUnit";
/**
 * Map raw Supabase rows into the UI shapes the Famy screens already render.
 * Keeping this in one place lets the rest of the app stay decoupled from the
 * exact database schema.
 */
import { currentLang } from "@/lib/i18n";

export interface UIProvider {
  id: string;
  name: string;
  category: string;
  categorySlug: string;
  role: "Professional" | "Angel";
  avatar: string;
  /** `profiles.avatar_style` (picture shown without a photo). */
  avatarStyle: string | null;
  rating: number;
  reviews: number;
  yearsExp: number;
  jobs: number;
  hourlyRate: number;
  servicePricing?: PackageService;
  bio: string;
  /** The provider's own bio columns (either may hold either language). */
  bioAr?: string | null;
  bioEn?: string | null;
  languages: string[];
  areas: string[];
  badges: string[];
  trustScore: number;
  /** The gender chosen by the provider (`profiles.avatar_style`); null when not chosen. */
  gender: AvatarStyle | null;
  services: { name: string; status: "pending" | "approved" | "rejected" }[];
  gallery: string[];
  featured?: boolean;
}

function avatarFor(profile: any, _providerId: string): string {
  return profile?.avatar_url ?? "";
}

/** Map a Supabase provider row (with joined profile/ratings/trust/services) to UIProvider. */
export function toUIProvider(row: any): UIProvider {
  const lang = currentLang();
  const profile = row.profile ?? {};
  const ratings = Array.isArray(row.ratings) ? row.ratings[0] : row.ratings;
  const trust = Array.isArray(row.trust) ? row.trust[0] : row.trust;
  const firstService = row.services?.[0]?.service;
  const categorySlug: string = firstService?.category?.slug ?? "home-cleaning";
  const isKids = categorySlug === "babysitting";
  const bio = (lang === "ar" ? row.bio_ar : row.bio_en) || row.bio_en || row.bio_ar || "";

  // Only facts the platform has actually verified. Never add marketing badges
  // (background check, first aid, ...) without a real verified record.
  const badges: string[] = [];
  if (row.is_verified) badges.push("ID Verified");

  return {
    id: row.id,
    name: profile.full_name || "",
    category: categorySlug,
    categorySlug,
    role: isKids ? "Angel" : "Professional",
    avatar: avatarFor(profile, row.id),
    avatarStyle: profile.avatar_style ?? null,
    rating: Number(ratings?.rating_avg ?? 0),
    reviews: Number(ratings?.rating_count ?? 0),
    yearsExp: row.years_experience ?? 0,
    jobs: Number(ratings?.rating_count ?? 0),
    hourlyRate: Number(row.hourly_rate ?? 0),
    servicePricing: firstService,
    bio,
    bioAr: row.bio_ar ?? null,
    bioEn: row.bio_en ?? null,
    languages: row.languages ?? [],
    areas: [row.city ?? "Cairo"],
    badges,
    trustScore: Math.round(Number(trust?.score ?? 0)),
    gender: normalizeAvatarStyle(profile.avatar_style),
    services: (row.services ?? [])
      .filter((ps: any) => ps.status === "approved" || ps.status === "pending")
      .map((ps: any) => ({
        name: (lang === "ar" ? ps.service?.name_ar : ps.service?.name_en) || ps.service?.name_en || "",
        status: ps.status,
      })),
    // Providers cannot upload work photos yet; never show stock images.
    gallery: [],
    featured: !!row.is_top_pro,
  };
}

export interface UICategory {
  id: string; // slug
  title: string;
  subtitle: string;
  description: string;
  tint: string;
  color: string;
  fromPrice: number;
}

const CATEGORY_VISUALS: Record<string, { tint: string; color: string; fromPrice: number }> = {
  "home-cleaning": { tint: "oklch(0.96 0.04 235)", color: "var(--brand)", fromPrice: 150 },
  babysitting: { tint: "oklch(0.96 0.04 25)", color: "var(--brand)", fromPrice: 180 },
  "elderly-care": { tint: "oklch(0.96 0.04 160)", color: "var(--mint)", fromPrice: 220 },
  cooking: { tint: "oklch(0.96 0.05 80)", color: "var(--warning)", fromPrice: 200 },
  tutoring: { tint: "oklch(0.96 0.04 290)", color: "var(--ink)", fromPrice: 250 },
  "pet-care": { tint: "oklch(0.96 0.04 200)", color: "var(--ink)", fromPrice: 140 },
};

export function toUICategory(row: any): UICategory {
  const lang = currentLang();
  const visuals = CATEGORY_VISUALS[row.slug] ?? CATEGORY_VISUALS["home-cleaning"];
  return {
    id: row.slug,
    title: (lang === "ar" ? row.name_ar : row.name_en) || row.name_en,
    subtitle: (lang === "ar" ? row.name_ar : row.name_en) || row.name_en,
    description:
      (lang === "ar" ? row.description_ar : row.description_en) ||
      row.description_en ||
      "",
    ...visuals,
  };
}

export function providerPriceLabel(
  provider: UIProvider,
  t: (key: string, options?: Record<string, unknown>) => string,
  service?: ProviderPriceService | null,
) {
  const pricingService = service ?? provider.servicePricing;
  if (isFixedPackage(pricingService)) {
    const label = packageLabel(pricingService!);
    return `${formatEGP(provider.hourlyRate)} · ${t(label.key, label.values)}`;
  }
  return formatProviderPriceWithAmount(t, provider.hourlyRate, pricingService, currentLang());
}
