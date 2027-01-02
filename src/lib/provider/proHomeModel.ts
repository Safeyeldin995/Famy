import {
  dedupeEligibilityReasons,
  eligibilityReasonShowsInReviewBadge,
} from "./marketplaceEligibilityReasons";
import {
  collapseEligibilityForDisplay,
  providerBookableSummary,
  type MarketplaceEligibilityRpcRow,
} from "./providerMarketplaceVisibility";

export type ProState = "draft" | "review" | "changes" | "approved" | "suspended" | "rejected";

export function proState(status?: string | null): ProState {
  if (status === "SUBMITTED" || status === "UNDER_REVIEW") return "review";
  if (status === "NEEDS_CHANGES") return "changes";
  if (status === "SUSPENDED") return "suspended";
  if (status === "REJECTED") return "rejected";
  if (status === "APPROVED") return "approved";
  return status ? "draft" : "draft";
}

export type ProNavKey = "dashboard" | "jobs" | "earnings" | "profile";

/** Fewest items: Bookings and Earnings only exist after approval. Unknown (loading) keeps the full set. */
export function proNavKeys(status?: string | null): ProNavKey[] {
  if (!status) return ["dashboard", "jobs", "earnings", "profile"];
  return proState(status) === "approved"
    ? ["dashboard", "jobs", "earnings", "profile"]
    : ["dashboard", "profile"];
}

type EligibilityRow = MarketplaceEligibilityRpcRow;

export type VisibilityGroup = {
  id: string;
  owner: "provider" | "famy";
  titleKey: string;
  bodyKey?: string;
  services: string[];
  button?: { labelKey: string; to: string };
  /** Shows «قيد المراجعة» under the title when true. */
  inReview?: boolean;
};

const FAMY_REVIEW = new Set([
  "servicePending",
  "serviceNotApproved",
  "notApproved",
  "notVerified",
]);

/** Collapses per-service failures into one sentence per reason. */
export function visibilityModel(
  rows: EligibilityRow[],
  opts: {
    zoneCount?: number;
    pendingTeaching?: ReadonlySet<string>;
    vacation?: boolean;
    lang: "ar" | "en";
    offeringMode?: string | null;
  },
) {
  const displayRows = opts.offeringMode
    ? collapseEligibilityForDisplay(rows, opts.offeringMode)
    : rows;
  const summary = opts.offeringMode ? providerBookableSummary(rows, opts.offeringMode) : null;
  const name = (id: string) => {
    const r = displayRows.find((x) => x.service_id === id);
    return (
      (opts.lang === "ar" ? r?.service_name_ar : r?.service_name_en) ||
      r?.service_name_ar ||
      r?.service_name_en ||
      ""
    );
  };
  const visibleCount =
    summary?.visibleServiceCount ??
    new Set(displayRows.filter((r) => r.is_eligible).map((r) => r.service_id)).size;
  const failing = displayRows.filter((r) => !r.is_eligible);
  const groups = new Map<string, VisibilityGroup>();
  const add = (g: Omit<VisibilityGroup, "services">, ids: string[]) => {
    const cur = groups.get(g.id) ?? { ...g, services: [] };
    for (const id of ids) {
      const n = name(id);
      if (n && !cur.services.includes(n)) cur.services.push(n);
    }
    groups.set(g.id, cur);
  };
  for (const entry of dedupeEligibilityReasons(
    failing,
    opts.zoneCount ?? 0,
    opts.pendingTeaching,
  )) {
    const tail = entry.mapped.i18nKey.split(".").pop() as string;
    const ids = entry.serviceIds;
    const link = entry.mapped.action.kind === "link" ? entry.mapped.action.path : undefined;
    const inReview = eligibilityReasonShowsInReviewBadge(tail);
    if (tail === "accountInactive" && opts.vacation)
      add(
        {
          id: "vacation",
          owner: "provider",
          titleKey: "proHome.vac.title",
          button: { labelKey: "proHome.vac.btn", to: "/pro/availability" },
        },
        ids,
      );
    else if (tail === "noAvailability")
      add(
        {
          id: "hours",
          owner: "provider",
          titleKey: "proHome.hours.title",
          button: { labelKey: "proHome.hours.btn", to: link ?? "/pro/setup/hours" },
        },
        ids,
      );
    else if (tail === "subjectPending")
      add(
        {
          id: "subjectPending",
          owner: "famy",
          titleKey: "proHome.subjectPriceReview",
          inReview: true,
        },
        ids,
      );
    else if (tail === "invalidPrice" || tail === "teachingPrice")
      add(
        {
          id: "price",
          owner: "provider",
          titleKey: "proHome.price.title",
          button: { labelKey: "proHome.price.btn", to: link ?? "/pro/profile?page=services" },
        },
        ids,
      );
    else if (tail === "requirementsIncomplete" || tail === "babysittingUndeclared")
      add(
        {
          id: "details",
          owner: "provider",
          titleKey: "proHome.details.title",
          button: { labelKey: "proHome.details.btn", to: link ?? "/pro/profile?page=services" },
        },
        ids,
      );
    else if (tail === "evidenceMissing")
      add(
        {
          id: "doc",
          owner: "provider",
          titleKey: "proHome.doc.title",
          button: { labelKey: "proHome.doc.btn", to: link ?? "/pro/documents" },
        },
        ids,
      );
    else if (tail === "serviceRejected")
      add(
        {
          id: "rejected",
          owner: "provider",
          titleKey: "proHome.rejected.title",
          button: { labelKey: "proHome.rejected.btn", to: "/pro/profile?page=services" },
        },
        ids,
      );
    else if (tail === "zoneUnavailable" || tail === "coverageReview")
      add(
        { id: "zone", owner: "famy", titleKey: "proHome.zone.title", bodyKey: "proHome.zone.body" },
        ids,
      );
    else if (tail === "serviceInactive")
      add({ id: "paused", owner: "famy", titleKey: "proHome.paused" }, ids);
    else if (FAMY_REVIEW.has(tail) || (tail === "accountInactive" && !opts.vacation))
      add(
        { id: "review", owner: "famy", titleKey: "proHome.reviewingServices", inReview: true },
        ids,
      );
    else if (tail === "unmapped")
      add(
        { id: "unknown", owner: "famy", titleKey: "pro.profile.eligibilityReasons.unmapped" },
        ids,
      );
    else
      add({ id: tail, owner: entry.mapped.owner, titleKey: entry.mapped.i18nKey, inReview }, ids);
  }
  const ordered = [...groups.values()].sort((a, b) =>
    a.owner === b.owner ? 0 : a.owner === "provider" ? -1 : 1,
  );
  const total = new Set(displayRows.map((r) => r.service_id)).size;
  const firstOwned = ordered.findIndex((g) => g.owner === "provider");
  return {
    visibleCount,
    visible: summary ? summary.bookable : visibleCount > 0,
    headlineKey: summary?.headlineKey,
    groups: ordered.map((g, i) => ({
      ...g,
      services: g.services.length >= total && total > 1 ? [] : g.services,
      button: g.owner === "provider" ? g.button : undefined,
      primary: i === firstOwned,
    })),
  };
}

export type ProfileRowKey = "photo" | "about" | "hours" | "services";

/** What the profile page shows per state: pill wording, editable rows, read-only rows. */
export function profileStateModel(status?: string | null, reasonCode?: string | null) {
  const state = proState(status);
  const flagged: Record<string, string> = {
    identity_documents: "/pro/apply?step=3",
    personal_details: "/pro/apply?step=1",
    services_prices: "/pro/apply?step=2",
    hours_zones: "/pro/setup/hours",
    references: "/pro/setup/reference",
    babysitting_ages: "/pro/setup/babysitting",
    teaching_groups: "/pro/setup/subjects",
  };
  const pillKey =
    state === "review"
      ? "proHome.profileReviewLine"
      : state === "changes"
        ? "proHome.profileChangesLine"
        : state === "rejected"
          ? "proHome.profileRejectedLine"
          : state === "suspended"
            ? "proHome.profileSuspendedLine"
            : null;
  const editable: ProfileRowKey[] =
    state === "review"
      ? ["photo", "about", "hours"]
      : state === "approved"
        ? ["photo", "about", "hours", "services"]
        : [];
  return {
    state,
    pillKey,
    editable,
    servicesReadOnly: state !== "approved",
    areasSupportLink: state === "approved",
    flaggedHref: state === "changes" && reasonCode ? (flagged[reasonCode] ?? "/pro/apply") : null,
    readOnly: state === "rejected" || state === "suspended",
  };
}
