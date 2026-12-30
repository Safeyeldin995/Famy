import { governorateName, isEgyptGovernorateCode } from "./egyptGovernorates";

/** Chosen governorate for display; never falls back to the legacy default city. */
export function providerGovernorateCode(
  provider:
    | { governorate?: string | null; city?: string | null }
    | null
    | undefined,
  details?: { governorate?: string | null } | null,
): string | null {
  const fromProvider = provider?.governorate?.trim();
  if (fromProvider && isEgyptGovernorateCode(fromProvider)) return fromProvider;
  const fromDetails = details?.governorate?.trim();
  if (fromDetails && isEgyptGovernorateCode(fromDetails)) return fromDetails;
  return null;
}

export function providerGovernorateLabel(
  provider:
    | { governorate?: string | null; city?: string | null }
    | null
    | undefined,
  details: { governorate?: string | null } | null | undefined,
  language: string,
): string {
  const code = providerGovernorateCode(provider, details);
  return code ? governorateName(code, language) : "";
}