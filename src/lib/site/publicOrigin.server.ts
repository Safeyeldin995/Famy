import { CANONICAL_SITE_ORIGIN } from "./publicOrigin";

/**
 * Server-side public origin for links in emails, redirects and workers.
 * PUBLIC_SITE_URL / FAMY_PRODUCTION_APP_ORIGIN override (QA, local); otherwise
 * the canonical domain. Never the per-deployment VERCEL_URL, which would leak
 * preview hosts into customer-facing links.
 */
export function publicSiteOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [env.PUBLIC_SITE_URL, env.FAMY_PRODUCTION_APP_ORIGIN];
  const origin = candidates.map((c) => c?.trim()).find((c) => !!c) ?? CANONICAL_SITE_ORIGIN;
  return origin.replace(/\/$/, "");
}
