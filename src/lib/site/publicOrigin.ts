/**
 * Famy's public web origin. famyeg.com is canonical; the old Vercel host keeps
 * serving the same site as a fallback (old app builds, links already shared).
 * Safe for client bundles: no process.env access here.
 */
export const CANONICAL_SITE_ORIGIN = "https://famyeg.com";
export const CANONICAL_SITE_HOST = "famyeg.com";
export const LEGACY_SITE_HOSTS: readonly string[] = ["famy-chi.vercel.app"];

/** Hosts that serve Famy (canonical first). */
export const FAMY_WEB_HOSTS: readonly string[] = [CANONICAL_SITE_HOST, ...LEGACY_SITE_HOSTS];
