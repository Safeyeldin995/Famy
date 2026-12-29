import { elderCareProviderPassesDiscoverySafety } from "@/lib/booking/elderCareDiscoverySafety";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";

export type DiscoverySearchProvider = {
  id: string;
  is_verified?: boolean;
  services: { service: { category?: { slug?: string | null } } }[];
};

export type ElderCareTermsLookup = {
  provider_id: string;
  care_type: "nurse" | "companion" | null;
  licensed: boolean | null;
};

function elderTermsFor(
  providerId: string,
  terms: readonly ElderCareTermsLookup[] | undefined,
): { care_type: "nurse" | "companion"; licensed: boolean } | null {
  const row = terms?.find((t) => t.provider_id === providerId);
  if (!row?.care_type) return null;
  return { care_type: row.care_type, licensed: !!row.licensed };
}

/** Drops elder-care rows that fail the door safety rule; other categories are kept. */
export function safeElderCareSearchRows<T extends DiscoverySearchProvider>(
  rows: readonly T[],
  terms: readonly ElderCareTermsLookup[] | undefined,
  needsNursing: boolean | null,
): T[] {
  return rows.filter((row) => {
    const slug = row.services[0]?.service?.category?.slug;
    if (slug !== "elderly-care") return true;
    return elderCareProviderPassesDiscoverySafety(elderTermsFor(row.id, terms), needsNursing, {
      verified: !!row.is_verified,
    });
  });
}

export function mergeDiscoverySearchProviders<T extends DiscoverySearchProvider>(args: {
  filter: string;
  babysitting: readonly T[];
  teaching: readonly T[];
  elderCare: readonly T[];
  elderTerms?: readonly ElderCareTermsLookup[];
  needsNursing?: boolean | null;
  unique: (rows: T[]) => T[];
}): T[] {
  const safeElder = safeElderCareSearchRows(args.elderCare, args.elderTerms, args.needsNursing ?? null);
  const merged =
    args.filter === "tutoring"
      ? [...args.teaching, ...args.babysitting]
      : args.filter === "elderly-care"
        ? [...safeElder]
        : args.filter === "babysitting"
          ? [...args.babysitting]
          : [...args.babysitting, ...args.teaching, ...safeElder];
  return args.unique(merged);
}

/** Whether a merged provider row matches the search type chip (including elder care). */
export function discoverySearchCategoryMatches(
  filter: string,
  provider: DiscoverySearchProvider,
  sources: readonly DiscoverySearchProvider[],
): boolean {
  if (filter === "all") return true;
  if (filter === "top") return false;
  return sources.some((row) => {
    if (row.id !== provider.id) return false;
    const slug = row.services[0]?.service?.category?.slug;
    if (filter === "tutoring") return isTutoringCategorySlug(slug);
    return slug === filter;
  });
}