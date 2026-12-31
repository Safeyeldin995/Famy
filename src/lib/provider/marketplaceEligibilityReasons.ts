export type EligibilityReasonAction =
  | { kind: "link"; path: string; hash?: string }
  | { kind: "service"; serviceId: string }
  | { kind: "requirements"; serviceId: string }
  | { kind: "info" };

export type MappedEligibilityReason = {
  owner: "provider" | "famy";
  i18nKey: string;
  action: EligibilityReasonAction;
};

const EXACT_REASON_MAP: Record<string, MappedEligibilityReason> = {
  "Provider has no valid availability": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.noAvailability",
    action: { kind: "link", path: "/pro/setup/hours" },
  },
  "Active Provider and Service zone coverage is missing": {
    owner: "famy",
    i18nKey: "providerProfileV3.coverageReview",
    action: { kind: "info" },
  },
  "Provider price is missing or outside Admin limits": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.invalidPrice",
    action: { kind: "info" },
  },
  "No approved teaching subject with a valid session price": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.teachingPrice",
    action: { kind: "link", path: "/pro/setup/subjects" },
  },
  "Provider-service relationship is not approved": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.serviceNotApproved",
    action: { kind: "info" },
  },
  "Provider-service relationship is pending admin approval": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.servicePending",
    action: { kind: "info" },
  },
  "Provider-service relationship was rejected by admin": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.serviceRejected",
    action: { kind: "service", serviceId: "" },
  },
  "Provider is not verified or onboarding is not approved": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.notApproved",
    action: { kind: "info" },
  },
  "Provider account is inactive, not approved, deleted, or in vacation mode": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.accountInactive",
    action: { kind: "info" },
  },
  "Provider is not verified": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.notVerified",
    action: { kind: "info" },
  },
  "Mandatory Provider requirements are incomplete": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.requirementsIncomplete",
    action: { kind: "link", path: "/pro/profile", hash: "requirements" },
  },
  "Required evidence is missing or not approved": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.evidenceMissing",
    action: { kind: "link", path: "/pro/documents" },
  },
  "Service is inactive or hidden from Customers": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.serviceInactive",
    action: { kind: "info" },
  },
  "Babysitting maximum children or age-group capabilities are not declared": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.babysittingUndeclared",
    action: { kind: "link", path: "/pro/setup/babysitting" },
  },
  "Identity conflict or missing Provider role": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.identityConflict",
    action: { kind: "info" },
  },
  "Provider is suspended": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.suspended",
    action: { kind: "info" },
  },
  "This category is not enabled for online sessions": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.categoryOnlineOff",
    action: { kind: "info" },
  },
  "This service is not enabled for online sessions": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.serviceOnlineOff",
    action: { kind: "info" },
  },
  "Provider does not offer online sessions": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.noOnlineSessions",
    action: { kind: "info" },
  },
  "Provider does not offer in-person sessions": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.noInPersonSessions",
    action: { kind: "info" },
  },
  "Customer address is outside applicable active coverage": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.addressOutOfCoverage",
    action: { kind: "info" },
  },
  "Working hours do not cover this package's fixed time": {
    owner: "provider",
    i18nKey: "pro.profile.eligibilityReasons.fixedPackageHours",
    action: { kind: "link", path: "/pro/setup/hours" },
  },
  "Provider has a blocking operational incident": {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.operationalIncident",
    action: { kind: "info" },
  },
};

/** Reasons that mean this delivery mode does not apply to the service (not a provider setup step). */
const UNSUPPORTED_DELIVERY_MODE_TAILS = new Set(["categoryOnlineOff", "serviceOnlineOff"]);

/** Famy is actively reviewing; shows «قيد المراجعة» on provider home only for these tails. */
const IN_REVIEW_BADGE_TAILS = new Set([
  "servicePending",
  "serviceNotApproved",
  "subjectPending",
  "notApproved",
  "notVerified",
]);

export function eligibilityReasonI18nTail(mapped: MappedEligibilityReason): string {
  return mapped.i18nKey.split(".").pop() ?? "unmapped";
}

export function eligibilityReasonTailIsUnsupportedDeliveryMode(tail: string): boolean {
  return UNSUPPORTED_DELIVERY_MODE_TAILS.has(tail);
}

export function eligibilityReasonShowsInReviewBadge(tail: string): boolean {
  return IN_REVIEW_BADGE_TAILS.has(tail);
}

/** Every mapped tail from EXACT_REASON_MAP plus derived keys used in maps/tests. */
export function allMarketplaceEligibilityReasonTails(): string[] {
  const tails = new Set<string>(
    Object.values(EXACT_REASON_MAP).map((m) => eligibilityReasonI18nTail(m)),
  );
  tails.add("unmapped");
  tails.add("subjectPending");
  tails.add("zoneUnavailable");
  return [...tails].sort();
}

export function mapMarketplaceEligibilityFailureReason(
  reason: string,
  serviceId?: string,
  providerZoneCount = 0,
  teachingPending = false,
): MappedEligibilityReason {
  if (/requirement/i.test(reason) && /complete|declare/i.test(reason)) {
    return {
      owner: "provider",
      i18nKey: "pro.profile.eligibilityReasons.requirementsIncomplete",
      action: serviceId
        ? { kind: "requirements", serviceId }
        : { kind: "link", path: "/pro/profile", hash: "requirements" },
    };
  }
  if (reason === "No approved teaching subject with a valid session price" && teachingPending) {
    return { owner: "famy", i18nKey: "providerProfileV3.subjectPending", action: { kind: "info" } };
  }
  if (/zone coverage/i.test(reason) && providerZoneCount > 0) {
    return {
      owner: "famy",
      i18nKey: "pro.profile.eligibilityReasons.zoneUnavailable",
      action: { kind: "info" },
    };
  }
  const exact = EXACT_REASON_MAP[reason];
  if (exact) {
    if (exact.i18nKey === "pro.profile.eligibilityReasons.invalidPrice" && serviceId) {
      return { ...exact, action: { kind: "service", serviceId } };
    }
    if (exact.i18nKey === "pro.profile.eligibilityReasons.serviceRejected" && serviceId) {
      return { ...exact, action: { kind: "service", serviceId } };
    }
    return exact;
  }
  if (/price/i.test(reason) && serviceId) {
    return {
      owner: "provider",
      i18nKey: "pro.profile.eligibilityReasons.invalidPrice",
      action: { kind: "service", serviceId },
    };
  }
  if (/zone coverage/i.test(reason)) {
    return EXACT_REASON_MAP["Active Provider and Service zone coverage is missing"];
  }
  if (/not approved|not verified/i.test(reason)) {
    return EXACT_REASON_MAP["Provider is not verified or onboarding is not approved"];
  }
  return {
    owner: "famy",
    i18nKey: "pro.profile.eligibilityReasons.unmapped",
    action: { kind: "info" },
  };
}

export function dedupeEligibilityReasons(
  rows: Array<{ service_id: string; failure_reasons?: string[] | null }>,
  providerZoneCount = 0,
  pendingTeachingServices: ReadonlySet<string> = new Set(),
): Array<{ reason: string; serviceIds: string[]; mapped: MappedEligibilityReason }> {
  const byKey = new Map<
    string,
    { reason: string; serviceIds: Set<string>; mapped: MappedEligibilityReason }
  >();
  for (const row of rows) {
    for (const reason of row.failure_reasons ?? []) {
      const mapped = mapMarketplaceEligibilityFailureReason(
        reason,
        row.service_id,
        providerZoneCount,
        pendingTeachingServices.has(row.service_id),
      );
      if (eligibilityReasonTailIsUnsupportedDeliveryMode(eligibilityReasonI18nTail(mapped))) {
        continue;
      }
      const key = `${mapped.i18nKey}::${mapped.action.kind}::${
        mapped.action.kind === "link"
          ? `${mapped.action.path}#${mapped.action.hash ?? ""}`
          : mapped.action.kind === "service"
            ? "service"
            : mapped.action.kind === "requirements"
              ? "requirements"
              : "info"
      }`;
      const existing = byKey.get(key);
      if (existing) {
        existing.serviceIds.add(row.service_id);
      } else {
        byKey.set(key, {
          reason,
          serviceIds: new Set([row.service_id]),
          mapped,
        });
      }
    }
  }
  return [...byKey.values()].map((entry) => ({
    reason: entry.reason,
    serviceIds: [...entry.serviceIds],
    mapped: entry.mapped,
  }));
}

export function marketplaceEligibilityStatus(
  rows: Array<{ service_id: string; is_eligible: boolean; failure_reasons?: string[] | null }>,
  providerZoneCount = 0,
  pendingTeachingServices: ReadonlySet<string> = new Set(),
) {
  const visible = rows.some((row) => row.is_eligible);
  return {
    visible,
    i18nKey: visible ? "pro.profile.visibleToCustomers" : "pro.profile.notVisibleToCustomers",
    stepsLeft: visible
      ? 0
      : dedupeEligibilityReasons(rows, providerZoneCount, pendingTeachingServices).filter(
          (entry) => entry.mapped.owner === "provider",
        ).length,
  };
}
