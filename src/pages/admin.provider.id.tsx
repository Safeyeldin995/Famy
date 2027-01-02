import { adminDate, adminLabel } from "@/components/admin/adminPresentation";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { getRouteApi } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronLeft } from "lucide-react";
import {
  useAdminBabysittingAgeGroups,
  useAdminProvider,
  useApproveProviderApplicationAll,
  useDocumentSignedUrl,
  useProviderEligibility,
  useSetProviderActive,
} from "@/lib/db/admin-queries";
import {
  useAdminOnboardingAction,
  useAdminOnboardingReview,
} from "@/lib/provider/onboarding-queries";
import { useAdminReviewSection } from "@/lib/db/admin-section-reviews";
import { useAdminTeachingCapabilities } from "@/lib/db/teaching-queries";
import { useAdminProviderCredentials } from "@/lib/db/credential-queries";
import { groupTeachingRows } from "@/lib/tutoring/teachingGroups";
import {
  collapseEligibilityForDisplay,
  providerBookableSummary,
} from "@/lib/provider/providerMarketplaceVisibility";
import { mapMarketplaceEligibilityFailureReason } from "@/lib/provider/marketplaceEligibilityReasons";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminProviderCredentials } from "@/components/admin/AdminProviderCredentials";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { adminLocationLabel } from "@/components/admin/adminLocationLabel";
import {
  TeachingCapabilityReviewQueue,
  teachingGroupDecision,
  teachingGroupLabel,
} from "@/components/admin/TeachingCapabilityReviewQueue";
import { ProviderWalletPanel } from "@/components/provider/ProviderWalletPanel";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { AdminDocumentViewer } from "@/components/admin/AdminDocumentViewer";
import { ProviderPayoutMethodsPanel } from "@/components/provider/ProviderPayoutMethodsPanel";
import { AdminProviderStatementPanel } from "@/components/admin/AdminProviderStatementPanel";
import { RequestUpdatedDetailsAction } from "@/components/admin/RequestUpdatedDetailsAction";
import { DecisionPanel } from "@/components/admin/providers/DecisionPanel";
import { DocumentsReview, documentDecision } from "@/components/admin/providers/DocumentsReview";
import { HoursCard } from "@/components/admin/providers/HoursCard";
import { RequestChangesSheet } from "@/components/admin/providers/RequestChangesSheet";
import { ReviewCard } from "@/components/admin/providers/ReviewItem";
import {
  isInactiveServiceStatus,
  reviewableServices,
  serviceDecision,
  serviceName,
  ServicesReview,
} from "@/components/admin/providers/ServicesReview";
import {
  documentName,
  excludedFromApproval,
  itemsAllowApproval,
  sortDocuments,
  unsentRejections,
  type DecisionItem,
} from "@/components/admin/providers/reviewItems";
import { UnsentChangesGuard } from "@/components/admin/providers/UnsentChangesGuard";
import { providerStatusTone } from "@/components/admin/providers/providerStatus";
import {
  deriveAdminApprovalDecision,
  formatAdminActionErrorMessage,
  onboardingCompletionErrorKey,
  type OnboardingCompletionPayload,
} from "@/lib/admin/providerApprovalReview";
import { currentLang } from "@/lib/i18n";

const routeApi = getRouteApi("/admin/provider/$id");
/** The group's latest decision time (its rows are decided together). */
function latestReviewedAt(rows: Array<{ reviewed_at?: string | null }>): string | null {
  let latest: string | null = null;
  for (const row of rows) {
    if (row.reviewed_at && (latest == null || Date.parse(row.reviewed_at) > Date.parse(latest)))
      latest = row.reviewed_at;
  }
  return latest;
}
/** Long values get two columns so they are not broken mid-word. */
const WIDE_FACTS = new Set(["email", "address", "previous"]);
type ReviewPayload = {
  completion?: OnboardingCompletionPayload & { missing?: string[] };
  details?: {
    date_of_birth?: string | null;
    governorate?: string | null;
    area?: string | null;
    full_address?: string | null;
    previous_work?: string | null;
  } | null;
  documents?: Array<{ id?: string; type?: string; status?: string }>;
  references?: Array<{ id: string; full_name?: string; relationship?: string; phone?: string }>;
  zones?: Array<{ id: string; name_en?: string; name_ar?: string }>;
  events?: Array<{
    action?: string;
    new_status?: string;
    created_at?: string;
    actor_role?: string;
  }>;
};

function eligibilityServiceModeLabel(mode: string | null | undefined, lang: "ar" | "en") {
  if (mode === "online") return lang === "ar" ? "أونلاين" : "Online";
  if (mode === "in_person") return lang === "ar" ? "في المنزل" : "At home";
  return lang === "ar" ? "الوضع الافتراضي" : "Default mode";
}

function EligibilityDetails({
  providerId,
  offeringMode,
}: {
  providerId: string;
  offeringMode?: string | null;
}) {
  const { t } = useTranslation();
  const q = useProviderEligibility(providerId);
  const lang = currentLang() === "ar" ? "ar" : "en";
  if (q.isError)
    return (
      <AdminQueryError
        compact
        message={t("admin.providers.loadError")}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    );
  const raw = (q.data ?? []) as Array<{
    service_id: string;
    service_mode?: string | null;
    is_eligible: boolean;
    failure_reasons?: string[] | null;
    service_name_ar?: string | null;
    service_name_en?: string | null;
  }>;
  const displayRows = collapseEligibilityForDisplay(raw, offeringMode);
  const summary = providerBookableSummary(raw, offeringMode);
  const byService = new Map<string, typeof displayRows>();
  for (const row of displayRows) {
    const list = byService.get(row.service_id) ?? [];
    list.push(row);
    byService.set(row.service_id, list);
  }
  return (
    <div className="space-y-3 text-[13px]">
      <p>
        {summary.bookable
          ? t(
              summary.headlineKey === "proHome.visibleTitleOnline"
                ? "proHome.visibleTitleOnline"
                : "proHome.visibleTitle",
            )
          : t("proHome.notVisibleTitle")}
      </p>
      <ul className="space-y-2">
        {[...byService.entries()].map(([serviceId, modeRows]) => {
          const nameRow = modeRows[0];
          const name =
            lang === "ar"
              ? nameRow?.service_name_ar || nameRow?.service_name_en
              : nameRow?.service_name_en;
          const visible = modeRows.some((r) => r.is_eligible);
          return (
            <li key={serviceId} className="rounded-xl border border-border p-3 text-[15px]">
              <span className="font-semibold">{name}</span>
              <span className="ms-2 text-[13px]">
                {visible ? t("adminReview.approved") : t("adminReview.blocked")}
              </span>
              <ul className="mt-2 space-y-1 text-[13px] text-muted-foreground">
                {modeRows.map((row) => {
                  const reasonKeys = row.is_eligible
                    ? []
                    : (row.failure_reasons ?? []).map(
                        (reason) =>
                          mapMarketplaceEligibilityFailureReason(reason, row.service_id).i18nKey,
                      );
                  const reasonText = row.is_eligible
                    ? t("adminReview.approved")
                    : reasonKeys.map((key) => t(key)).join(" · ") || t("adminReview.blocked");
                  return (
                    <li key={`${serviceId}-${row.service_mode ?? "legacy"}`}>
                      <span className="font-medium">
                        {eligibilityServiceModeLabel(row.service_mode, lang)}
                      </span>
                      {": "}
                      {reasonText}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AdminProvider({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const provider = useAdminProvider(id);
  const onboarding = useAdminOnboardingReview(id);
  const action = useAdminOnboardingAction();
  const sectionReview = useAdminReviewSection();
  const approveAll = useApproveProviderApplicationAll();
  const ages = useAdminBabysittingAgeGroups(id);
  const teaching = useAdminTeachingCapabilities(id);
  const credentials = useAdminProviderCredentials(id);
  const signing = useDocumentSignedUrl();
  const setActive = useSetProviderActive();
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirmReject, setConfirmReject] = useState(false);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const [requestingChanges, setRequestingChanges] = useState(false);
  const [viewer, setViewer] = useState<{ path: string; url: string | null } | null>(null);
  const p: any = provider.data;
  const payload = onboarding.data as ReviewPayload | undefined;
  const decision = useMemo(
    () =>
      deriveAdminApprovalDecision({
        onboardingStatus: p?.onboarding_status,
        completion: payload?.completion,
        reviewDocuments: payload?.documents ?? p?.documents,
        isLoading: onboarding.isLoading,
        isError: onboarding.isError,
      }),
    [p?.onboarding_status, p?.documents, payload, onboarding.isLoading, onboarding.isError],
  );

  if (provider.isLoading) return <div className="p-5 text-[15px]">{t("common.loading")}</div>;
  if (provider.isError)
    return (
      <div className="p-5">
        <AdminQueryError
          message={t("admin.providers.loadError")}
          error={provider.error}
          onRetry={() => provider.refetch()}
        />
      </div>
    );
  if (!p) return <div className="p-5 text-[15px]">{t("admin.provider.notFound")}</div>;
  if (onboarding.isLoading) return <div className="p-5 text-[15px]">{t("common.loading")}</div>;
  if (onboarding.isError || !payload)
    return (
      <div className="p-5">
        <AdminQueryError
          message={t("admin.provider.approvalReview.loadError")}
          error={onboarding.error}
          onRetry={() => onboarding.refetch()}
        />
      </div>
    );

  const lang = currentLang() === "ar" ? "ar" : "en";
  const status: string = p.onboarding_status ?? "";
  const canReview = ["SUBMITTED", "UNDER_REVIEW"].includes(status);
  const name = p.profile?.full_name || t("admin.provider.unnamed");
  const details = payload.details;
  const documents = sortDocuments(p.documents ?? []);
  const services: any[] = p.services ?? [];
  const certificates = credentials.data?.certificates ?? [];
  const teachingGroups = groupTeachingRows(teaching.data ?? []);
  // Paused or removed services keep their status and are not decided again.
  const decidedServices = reviewableServices(services);
  const skippedServiceIds = new Set(
    services
      .filter((row) => row.status === "rejected" || isInactiveServiceStatus(row.status))
      .map((row) => row.service?.id),
  );
  const items: DecisionItem[] = [
    ...documents.map((document) => ({
      kind: "document" as const,
      name: documentName(t, document),
      decision: documentDecision(document.status),
      reason: document.rejected_reason,
      decidedAt: document.reviewed_at,
    })),
    ...decidedServices.map((row) => ({
      kind: "service" as const,
      name: serviceName(row.service),
      decision: serviceDecision(row.status),
      reason: row.rejection_reason,
      decidedAt: row.reviewed_at,
    })),
    // A rejected service already carries its groups' rejection: list it once.
    // Groups of a paused or removed service are left out with it.
    ...teachingGroups
      .filter((group) => !skippedServiceIds.has(group.first.service_id))
      .map((group) => ({
        kind: "teaching" as const,
        name: teachingGroupLabel(t, group, lang),
        decision: teachingGroupDecision(group.rows),
        reason: group.first.review_note,
        decidedAt: latestReviewedAt(group.rows),
      })),
    ...certificates.map((certificate) => ({
      kind: "certificate" as const,
      name: certificate.title,
      decision:
        certificate.status === "verified"
          ? ("approved" as const)
          : certificate.status === "rejected"
            ? ("rejected" as const)
            : ("pending" as const),
      reason: certificate.review_note,
    })),
  ];
  const rejected = items.filter((item) => item.decision === "rejected");
  const requestLabel =
    rejected.length === 0
      ? t("adminReview.askChanges")
      : rejected.length <= 2
        ? t("adminReview.askChangesFor", {
            items: rejected.map((item) => item.name).join(t("adminReview.listComma")),
          })
        : t("adminReview.askChangesCount", { count: rejected.length });
  // Partial approval (PO, December 2026): the profile is complete, the identity
  // documents are accepted, nothing is pending and at least one service is
  // accepted. Rejected services and teaching groups stay rejected.
  const canApprove =
    decision.canApprove && !teaching.isLoading && !teaching.isError && itemsAllowApproval(items);
  const excluded = excludedFromApproval(items);
  // Per-item rejections reach the provider only with «اطلب تعديل» (it moves the
  // application to NEEDS_CHANGES, where the provider can edit). Only items
  // rejected since the provider's latest submission count: an item still
  // rejected from an earlier round was in that round's change request.
  const submittedAt = p.resubmitted_at ?? p.submitted_at;
  const unsentChanges = canReview && unsentRejections(items, submittedAt).length > 0;
  const completionCodes =
    payload.completion?.missing ?? Object.values(payload.completion?.errors ?? {});
  const missing = completionCodes.map((code) => {
    const key = onboardingCompletionErrorKey(code);
    const translated = String(t(key));
    return translated === key
      ? String(t("admin.provider.approvalReview.unknownErrorCode", { code }))
      : translated;
  });

  const statusLabel = status
    ? String(t("pro.onboardingWizard.status." + status, status))
    : String(t("admin.provider.approvalReview.statusUnknown"));
  const waitingHours = submittedAt
    ? Math.max(0, Math.floor((Date.now() - new Date(submittedAt).getTime()) / 3600000))
    : null;
  const waiting =
    canReview && waitingHours != null
      ? waitingHours >= 48
        ? t("adminReview.sinceDays", { count: Math.floor(waitingHours / 24) })
        : t("adminReview.sinceHours", { count: waitingHours })
      : null;

  const location = (value: string | null | undefined) =>
    value ? adminLocationLabel(value, currentLang(), t, payload.zones) : null;
  const zoneNames = (payload.zones ?? [])
    .map((zone) => (lang === "ar" ? zone.name_ar || zone.name_en : zone.name_en || zone.name_ar))
    .join(t("adminReview.listComma"));
  const experienceLabel = (value: unknown) =>
    Number.isFinite(Number(value))
      ? String(t("adminReview.yearsExperience", { count: Math.round(Number(value)) }))
      : null;
  const ageLabels = (ages.data ?? [])
    .map((age: any) => {
      const label = String(
        t("pro.onboardingWizard.ageGroups." + age.age_group_code, age.age_group_code),
      );
      return age.years_experience != null
        ? `${label} · ${experienceLabel(age.years_experience)}`
        : label;
    })
    .join(t("adminReview.listComma"));
  // Only what the provider actually gave: empty facts are not listed.
  const facts = (
    [
      ["phone", t("adminReview.phone"), p.profile?.phone],
      ["email", t("adminReview.email"), p.profile?.email],
      [
        "birth",
        t("adminReview.birthDate"),
        details?.date_of_birth ? adminDate(details.date_of_birth, currentLang(), false) : null,
      ],
      ["governorate", t("adminReview.governorate"), location(details?.governorate)],
      ["zones", t("adminReview.workZones"), zoneNames],
      ["area", t("adminReview.area"), location(details?.area ?? p.city)],
      ["address", t("adminReview.address"), details?.full_address],
      [
        "experience",
        t("admin.provider.experience"),
        p.years_experience ? experienceLabel(p.years_experience) : null,
      ],
      ["previous", t("adminReview.previousWork"), details?.previous_work],
      [
        "children",
        t("adminReview.maxChildrenLabel"),
        p.max_children_per_booking != null
          ? Number(p.max_children_per_booking).toLocaleString("en-US")
          : null,
      ],
      ["ages", t("adminReview.babysittingAges"), ageLabels],
    ] as Array<[string, string, string | null | undefined]>
  ).filter(([, , value]) => Boolean(value));
  const deliveryLabel =
    p.offering_mode === "online"
      ? t("adminReview.deliveryOnline")
      : p.offering_mode === "both"
        ? `${t("adminReview.deliveryHome")}${t("adminReview.listComma")}${t("adminReview.deliveryOnline")}`
        : p.offering_mode
          ? t("adminReview.deliveryHome")
          : null;
  const summary = [
    services.map((row) => serviceName(row.service)).join(t("adminReview.listComma")),
    deliveryLabel,
  ]
    .filter(Boolean)
    .join(" · ");

  // Documents open beside the review, not in a new tab (#779): a pop-up opened
  // after an await is blocked on phones and Safari.
  const openDocument = async (path: string) => {
    setViewer({ path, url: null });
    try {
      const url = await signing.mutateAsync(path);
      setViewer((current) => (current?.path === path ? { path, url } : current));
    } catch {
      setViewer(null);
      toast.error(t("adminReview.documentOpenError"));
    }
  };

  const primary =
    "focus-ring min-h-12 rounded-full bg-brand px-4 text-[15px] font-bold text-brand-foreground disabled:bg-muted disabled:text-muted-foreground";
  const secondary =
    "focus-ring min-h-12 rounded-full border border-foreground px-4 py-2 text-[15px] font-bold disabled:opacity-50";

  return (
    <div className="mx-auto w-full max-w-[72rem] space-y-4 px-3 py-4 sm:px-6 sm:py-5">
      <header>
        <Link
          to={"/admin/providers" as const}
          className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-lg text-[13px] font-semibold text-muted-foreground"
        >
          <ChevronLeft className="rtl-flip h-4 w-4" aria-hidden="true" />
          {canReview ? t("adminReview.backToApplications") : t("adminReview.backToProviders")}
        </Link>
        <AdminPageHeader
          title={name}
          status={{
            tone: providerStatusTone(status),
            label: waiting ? `${statusLabel} ${waiting}` : statusLabel,
          }}
        />
      </header>

      {unsentChanges ? (
        <div
          role="status"
          data-testid="unsent-change-request"
          className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-[18px] border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50"
        >
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-[15px] font-bold">{t("adminReview.unsentChanges")}</p>
            <p className="text-[13px]">
              {/* Approving without them is offered only when approval is possible. */}
              {t(
                canApprove
                  ? "adminReview.unsentChangesHintCanApprove"
                  : "adminReview.unsentChangesHint",
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={sectionReview.isPending}
            onClick={() => setRequestingChanges(true)}
            className={secondary}
          >
            {t("adminReview.sendChangeRequest")}
          </button>
        </div>
      ) : null}
      <UnsentChangesGuard
        active={unsentChanges && !sectionReview.isPending && !approveAll.isPending}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Teaching groups and certificates load after the provider: busy until every item is listed. */}
        <div
          data-testid="provider-review-items"
          aria-busy={teaching.isLoading || credentials.isLoading}
          className="min-w-0 space-y-4"
        >
          <section
            id="admin-onboarding-details"
            aria-label={t("adminReview.personalDetails")}
            className="scroll-mt-24 rounded-[18px] bg-surface p-4 sm:p-5"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-mint/20 text-[17px] font-bold text-success"
              >
                {String(name).trim().charAt(0)}
              </span>
              <div className="min-w-0">
                <p className="break-words text-[17px] font-bold">{name}</p>
                {summary ? (
                  <p className="break-words text-[13px] text-muted-foreground">{summary}</p>
                ) : null}
              </div>
            </div>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {facts.map(([key, label, value]) => (
                <div
                  key={key}
                  className={`min-w-0 rounded-xl bg-muted/60 p-3 ${WIDE_FACTS.has(key) ? "sm:col-span-2" : ""}`}
                >
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className="break-words text-[15px] font-bold">
                    {key === "phone" || key === "email" ? <bdi dir="ltr">{value}</bdi> : value}
                  </dd>
                </div>
              ))}
            </dl>
            {ages.isError ? (
              <AdminQueryError
                compact
                message={t("admin.providers.loadError")}
                error={ages.error}
                onRetry={() => ages.refetch()}
              />
            ) : null}
          </section>

          {status === "APPROVED" && (
            <>
              <AdminProviderStatementPanel providerId={id} providerName={name} />
              <ProviderWalletPanel providerId={id} audience="admin" />
              <ProviderPayoutMethodsPanel providerId={id} audience="admin" />
            </>
          )}

          <DocumentsReview
            documents={documents}
            canReview={canReview}
            openDocument={openDocument}
          />
          <ServicesReview provider={p} canReview={canReview} />
          <TeachingCapabilityReviewQueue
            providerId={id}
            canReview={canReview}
            lockedServiceIds={skippedServiceIds}
          />
          <AdminProviderCredentials providerId={id} />
          {payload.references?.length ? (
            <ReviewCard
              title={`${t("adminReview.references")} (${t("providerApply.optionalBadge")})`}
            >
              <ul className="divide-y divide-border/60">
                {payload.references.map((reference) => (
                  <li key={reference.id} className="py-3">
                    <p className="break-words font-bold">
                      {reference.full_name} · {reference.relationship}
                    </p>
                    <p dir="ltr" className="text-start text-[13px]">
                      {reference.phone}
                    </p>
                  </li>
                ))}
              </ul>
            </ReviewCard>
          ) : null}
          <HoursCard providerId={id} />

          <details id="marketplace-eligibility" className="rounded-[18px] bg-surface p-4">
            <summary className="min-h-11 cursor-pointer text-[15px] font-bold">
              {t("admin.provider.approvalReview.technicalEligibility")}
            </summary>
            <EligibilityDetails providerId={id} offeringMode={p?.offering_mode} />
          </details>
          {payload.events?.length ? (
            <details className="rounded-[18px] bg-surface p-4">
              <summary className="min-h-11 cursor-pointer text-[15px] font-bold">
                {t("admin.provider.approvalReview.auditHistory")}
              </summary>
              <ul className="mt-2 space-y-1 text-[13px]">
                {payload.events.slice(0, 12).map((event, index) => (
                  <li key={index}>
                    {adminLabel(event.action, i18n.language)} ·{" "}
                    {adminLabel(event.new_status, i18n.language)}
                    {event.created_at ? <> · {adminDate(event.created_at, i18n.language)}</> : null}
                    {event.actor_role &&
                    ["admin", "provider", "system"].includes(event.actor_role) ? (
                      <> · {t(`adminReview.actorRole.${event.actor_role}`)}</>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>

        <DecisionPanel
          items={items}
          missing={missing}
          complete={decision.completionComplete}
          showCounts={canReview || status === "NEEDS_CHANGES"}
        >
          {canReview ? (
            <>
              <button
                type="button"
                disabled={sectionReview.isPending}
                onClick={() => setRequestingChanges(true)}
                className={secondary}
              >
                {requestLabel}
              </button>
              <button
                type="button"
                disabled={!canApprove || approveAll.isPending}
                onClick={() => setConfirmAll(true)}
                className={primary}
              >
                {t("adminReview.approveApplication")}
              </button>
              {!canApprove ? (
                <p className="text-[13px] text-muted-foreground">
                  {t("adminReview.approveWhenAccepted")}
                </p>
              ) : null}
              {decision.canStartReview && (
                <button
                  type="button"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate(
                      { providerId: id, action: "start_review" },
                      {
                        onSuccess: () => toast.success(t("adminReview.reviewStarted")),
                        onError: (error) => toast.error(formatAdminActionErrorMessage(t, error)),
                      },
                    )
                  }
                  className="focus-ring min-h-11 rounded-full text-[13px] font-bold text-muted-foreground disabled:opacity-50"
                >
                  {t("admin.provider.startReview")}
                </button>
              )}
              <button
                type="button"
                disabled={action.isPending || approveAll.isPending}
                onClick={() => setConfirmReject(true)}
                className="focus-ring min-h-11 rounded-full text-[15px] font-bold text-destructive disabled:opacity-50"
              >
                {t("adminReview.rejectFinal")}
              </button>
            </>
          ) : null}
          {status === "APPROVED" && (
            <RequestUpdatedDetailsAction providerId={id} onboardingStatus={p.onboarding_status} />
          )}
          {status === "APPROVED" && (
            <button
              type="button"
              onClick={() => setConfirmSuspend(true)}
              className="focus-ring min-h-11 rounded-full text-[15px] font-bold text-destructive"
            >
              {t("admin.provider.suspendProvider")}
            </button>
          )}
          {status === "SUSPENDED" && (
            <button type="button" onClick={() => setConfirmSuspend(true)} className={primary}>
              {t("admin.provider.unsuspendProvider")}
            </button>
          )}
        </DecisionPanel>
      </div>

      {requestingChanges && (
        <RequestChangesSheet
          title={t("adminReview.requestChangesTitle", { name })}
          items={items}
          busy={sectionReview.isPending}
          onClose={() => setRequestingChanges(false)}
          onConfirm={(section, reason) =>
            sectionReview.mutate(
              { providerId: id, section, decision: "request_changes", reason },
              {
                onSuccess: () => {
                  setRequestingChanges(false);
                  toast.success(t("adminReview.changesSent"));
                },
                onError: (error) =>
                  toast.error(
                    formatAdminActionErrorMessage(t, error, "adminReview.changesSendError"),
                  ),
              },
            )
          }
        />
      )}
      <AdminConfirmModal
        open={confirmAll}
        title={t("adminReview.approveTitle", { name })}
        body={
          excluded.length ? (
            <>
              <p>{t("adminReview.approveBody")}</p>
              <p data-testid="approve-excluded" className="mt-2 font-bold">
                {t("adminReview.approveWithout", {
                  items: excluded.map((item) => item.name).join(t("adminReview.listComma")),
                })}
              </p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {t("adminReview.approveWithoutHint")}
              </p>
            </>
          ) : (
            t("adminReview.approveBody")
          )
        }
        confirmLabel={t("adminReview.approveApplication")}
        busy={approveAll.isPending}
        onCancel={() => setConfirmAll(false)}
        onConfirm={() =>
          approveAll.mutate(id, {
            onSuccess: () => {
              setConfirmAll(false);
              toast.success(t("adminReview.approveAllSuccess"));
            },
            onError: (error) =>
              toast.error(formatAdminActionErrorMessage(t, error, "adminReview.approveAllError")),
          })
        }
      />
      {confirmReject && (
        <AdminReasonSheet
          title={t("adminReview.rejectFinal")}
          description={t("adminReview.rejectApplicationConfirm")}
          busy={action.isPending}
          onClose={() => setConfirmReject(false)}
          onConfirm={(reason) =>
            action.mutate(
              {
                providerId: id,
                action: "reject",
                reasonCode: "application_review",
                reasonPublic: reason,
              },
              {
                onSuccess: () => {
                  setConfirmReject(false);
                  toast.success(t("adminReview.applicationRejected"));
                },
                onError: (error) => toast.error(formatAdminActionErrorMessage(t, error)),
              },
            )
          }
        />
      )}
      {confirmSuspend && p.onboarding_status !== "SUSPENDED" && (
        <AdminReasonSheet
          title={t("admin.provider.suspendConfirmTitle")}
          description={t("admin.provider.suspendConfirmBody")}
          fieldLabel={t("admin.provider.suspendReasonLabel")}
          busy={setActive.isPending}
          onClose={() => setConfirmSuspend(false)}
          onConfirm={(reason) =>
            setActive.mutate(
              { id, active: false, reason },
              {
                onSuccess: () => {
                  setConfirmSuspend(false);
                  toast.success(t("admin.provider.suspendedToast"));
                },
                onError: (error) =>
                  toast.error(adminErrorText(t, error, t("admin.provider.suspendError"))),
              },
            )
          }
        />
      )}
      <AdminConfirmModal
        open={confirmSuspend && p.onboarding_status === "SUSPENDED"}
        title={t("admin.provider.unsuspendConfirmTitle")}
        body={t("admin.provider.unsuspendConfirmBody")}
        confirmLabel={t("admin.provider.unsuspendProvider")}
        busy={setActive.isPending}
        onCancel={() => setConfirmSuspend(false)}
        onConfirm={() =>
          setActive.mutate(
            { id, active: true },
            {
              onSuccess: () => {
                setConfirmSuspend(false);
                toast.success(t("admin.provider.unsuspendedToast"));
              },
              onError: (error) =>
                toast.error(adminErrorText(t, error, t("admin.provider.suspendError"))),
            },
          )
        }
      />
      <AdminDocumentViewer viewer={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}

export function AdminProviderRoute() {
  const { id } = routeApi.useParams();
  return <AdminProvider id={id} />;
}
