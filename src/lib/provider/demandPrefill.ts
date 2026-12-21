// Light module: route files read these in validateSearch, so they must not pull the demand insight helpers.

/** Search params carried to the add-subject screens (both apps read the same names). */
export type DemandPrefill = {
  service?: string;
  subject?: string;
  curriculum?: string;
  level?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads prefill search params defensively: anything that isn't a uuid is dropped. */
export function readDemandPrefill(raw: Record<string, unknown> | null | undefined): DemandPrefill {
  const out: DemandPrefill = {};
  for (const key of ["service", "subject", "curriculum", "level"] as const) {
    const v = raw?.[key];
    const s = Array.isArray(v) ? v[0] : v;
    if (typeof s === "string" && UUID.test(s)) out[key] = s;
  }
  return out;
}
