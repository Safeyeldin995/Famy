import { hasAnswer, readFailed } from "@/lib/query/readPolicy";
import { timeChoiceLabel } from "@/lib/provider/scheduleDate";
import { packageDisplayEnd } from "@/lib/pricing/servicePackages";
import { missingTeachingServices } from "@/lib/provider/teachingSetupStatus";
import { useState } from "react";
import { StickyCta } from "@/components/famio/StickyCta";
import { useProviderSubmittable } from "@/lib/provider/useProviderSubmittable";
import {
  changesHomeModel,
  rejectedReviewSections,
  submissionErrors,
  type ReviewCodes,
  type SubmitCompletion,
} from "@/lib/provider/changesHomeModel";
import { Link } from "@tanstack/react-router";
import {
  Baby,
  BookOpen,
  HeartHandshake,
  Check,
  Clock,
  MapPin,
  MessageSquare,
  Phone,
  User,
  BriefcaseBusiness,
  IdCard,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  useOnboardingSnapshot,
  useMyReferences,
  useMySavedSelections,
  useReviewRoundStart,
  usePhase1Services,
  useSubmitOnboarding,
} from "@/lib/provider/onboarding-queries";
import { useMyTeachingCapabilities } from "@/lib/db/teaching-queries";
import { languagesNeedingAudience } from "@/lib/tutoring/teachingAudience";
import { proPath } from "@/lib/provider/proPath";
import { QueryError } from "@/components/famio/QueryError";
import { useProviderAvailability } from "@/lib/db/provider-queries";
import { workingHoursMissing, workingHoursState } from "@/lib/provider/setupHelpers";
import { ProfileAvatar } from "./ProfileAvatar";
import { HoursMissingNotice, ReviewBlock } from "./ProviderHome";
import { pendingHomeModel, type PendingHomeData } from "@/lib/provider/pendingHomeModel";
import { useMyCredentials } from "@/lib/db/credential-queries";
import "@/components/famio/providerApply.css";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";

const icons = {
  basics: MapPin,
  services: BriefcaseBusiness,
  identity: IdCard,
  hours: Clock,
  photo: User,
  about: MessageSquare,
  babysitting: Baby,
  "elder-care": HeartHandshake,
  subjects: BookOpen,
  reference: Phone,
  personal: MapPin,
};

export function PendingHomeView({
  data,
  fullName,
  avatarUrl,
  hoursWarning,
  hoursHint = "providerSetup.hoursHint",
  hoursMissing = false,
  changes,
}: {
  data: PendingHomeData;
  fullName: string;
  avatarUrl?: string;
  hoursHint?: string;
  hoursWarning?: string;
  /** No working hours saved: the status screen asks for them («حدد مواعيد عملك»). */
  hoursMissing?: boolean;
  changes?: {
    reason?: string | null;
    reasonCode?: ReviewCodes;
    completion?: SubmitCompletion;
    onSubmit: () => Promise<void>;
  };
}) {
  const { t, i18n } = useTranslation();
  const firstName = fullName.trim().split(/\s+/)[0];
  const model = pendingHomeModel(data);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const changesModel = changesHomeModel(data, changes?.completion, errors, changes?.reasonCode);
  const resubmit = async () => {
    if (!changes || !changesModel.canSubmit || busy) return;
    setBusy(true);
    setFailed(false);
    setErrors({});
    try {
      await changes.onSubmit();
    } catch (error) {
      setFailed(true);
      setErrors(submissionErrors(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className={`apply-ui apply-content apply-pending-home ${changes ? "apply-changes-home" : ""}`}
      dir={i18n.dir()}
    >
      <div className="apply-hello">
        <h1>{t("providerApply.pending.hello", { name: firstName })}</h1>
        <ProfileAvatar src={avatarUrl} name={fullName} className="h-11 w-11 rounded-full" />
      </div>
      {changes ? (
        <div
          className="apply-note !block"
          style={{ background: "var(--apply-wait-tint)", color: "var(--apply-wait)" }}
          role="status"
        >
          <h2 className="text-base font-bold">{t("providerChanges.title")}</h2>
          <p className="mt-2 whitespace-pre-wrap break-words">
            {changes.reason || t("providerChanges.reasonFallback")}
          </p>
        </div>
      ) : null}
      {changes && hoursMissing ? <HoursMissingNotice /> : null}
      {!changes ? <ReviewBlock hoursMissing={hoursMissing} /> : null}
      {changes ? (
        <ul className="apply-list">
          {changes &&
            (changesModel.applicationItems.some((i) => i.highlighted)
              ? changesModel.applicationItems.filter((i) => i.highlighted)
              : changesModel.applicationItems
            ).map(({ key, step, done, highlighted }) => {
              const Icon = icons[key];
              return (
                <li key={key}>
                  <Link
                    to={proPath("/pro/apply") as "/pro/apply"}
                    search={{ step }}
                    className={`apply-li focus-ring ${highlighted ? "border-s-4 border-destructive" : done ? "apply-done" : ""}`}
                  >
                    <span className="apply-tile">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    <span className="apply-task-text">
                      <b>{t(`providerChanges.${key}`)}</b>
                      <small>
                        {highlighted ? t("providerChanges.fixRow") : t("providerChanges.editRow")}
                      </small>
                    </span>
                    {done && !highlighted ? (
                      <Check size={18} className="apply-done-check" aria-label={t("common.done")} />
                    ) : (
                      <span className="apply-tag apply-go">{t("proHome.complete")}</span>
                    )}
                  </Link>
                </li>
              );
            })}
          {changes &&
            changesModel.setupItems.some((i) => i.highlighted) &&
            model.items
              .filter(({ key }) => changesModel.setupItems.find((i) => i.key === key)?.highlighted)
              .map(({ key, done, next, optional }) => {
                const Icon = icons[key];
                return (
                  <li key={key}>
                    <Link
                      to={proPath("/pro/setup/$item") as "/pro/setup/$item"}
                      params={{ item: key }}
                      className={`apply-li focus-ring${done ? " apply-done" : next ? " apply-next" : ""}${changes && changesModel.setupItems.find((item) => item.key === key)?.highlighted ? " border-s-4 border-destructive" : ""}`}
                    >
                      <span className="apply-tile">
                        <Icon size={20} aria-hidden="true" />
                      </span>
                      <span className="apply-task-text">
                        <b>
                          {t(
                            key === "hours" ? "providerSetup.titles.hours" : `providerApply.${key}`,
                          )}
                        </b>
                        <small>
                          {key === "hours" && hoursWarning
                            ? hoursWarning
                            : key === "subjects" && data.missingSubjects?.length
                              ? t("providerClarity.missingSubjects", {
                                  services: data.missingSubjects
                                    .map((service) =>
                                      i18n.language.startsWith("ar")
                                        ? service.name_ar
                                        : service.name_en,
                                    )
                                    .join(i18n.language.startsWith("ar") ? "، " : ", "),
                                })
                              : t(
                                  key === "hours"
                                    ? hoursHint
                                    : `providerApply.pending.items.${key}`,
                                )}
                        </small>
                      </span>
                      {done ? (
                        <Check
                          size={18}
                          className="apply-done-check"
                          aria-label={t("common.done")}
                        />
                      ) : optional ? (
                        <span className="apply-tag apply-time">
                          {t("providerApply.optionalBadge")}
                        </span>
                      ) : (
                        <span className={`apply-tag ${next ? "apply-go" : "apply-time"}`}>
                          {t(`providerApply.pending.${next ? "start" : "minute"}`)}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
        </ul>
      ) : null}
      {changes && (
        <>
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {t("providerApply.saveError")} {t(changesModel.hintKey)}
            </p>
          )}
          <StickyCta
            disabled={!changesModel.canSubmit || busy}
            onClick={() => void resubmit()}
            hint={!changesModel.canSubmit || failed ? t(changesModel.hintKey) : undefined}
          >
            {t(busy ? "providerApply.saving" : "providerChanges.resubmit")}
          </StickyCta>
        </>
      )}
    </section>
  );
}
function LivePendingHome({
  providerId,
  changesRequested,
  reviewReason,
  reviewCode,
}: {
  providerId: string;
  changesRequested: boolean;
  reviewReason?: string | null;
  reviewCode?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const completion = useProviderSubmittable(providerId, changesRequested);
  const submit = useSubmitOnboarding();
  const snapshot = useOnboardingSnapshot();
  const refs = useMyReferences(providerId);
  const selections = useMySavedSelections(providerId);
  const services = usePhase1Services();
  const subjects = useMyTeachingCapabilities(providerId);
  const availability = useProviderAvailability(providerId);
  const credentials = useMyCredentials(providerId);
  const roundStart = useReviewRoundStart(providerId, changesRequested);
  const queries = [
    snapshot,
    refs,
    selections,
    services,
    subjects,
    availability,
    credentials,
    ...(changesRequested ? [completion, roundStart] : []),
  ];
  if (queries.some(readFailed))
    return <QueryError onRetry={() => queries.forEach((q) => void q.refetch())} />;
  if (!queries.every(hasAnswer)) return null;
  const data = snapshot.data as {
    profile?: { avatar_url?: string; full_name?: string };
    provider?: {
      bio_en?: string;
      bio_ar?: string;
      max_children_per_booking?: number;
      care_type?: string | null;
    };
    details?: {
      date_of_birth?: string;
      governorate?: string;
      area?: string;
      full_address?: string;
    };
    age_group_capabilities?: unknown[];
  };
  const selected = services.data!.filter((s) =>
    selections.data!.services.some((row) => row.service_id === s.id),
  );
  const hours = workingHoursState(availability.data!, selected);
  return (
    <PendingHomeView
      changes={
        changesRequested
          ? {
              reason: reviewReason,
              reasonCode: [
                reviewCode,
                ...rejectedReviewSections({
                  services: selections.data!.services,
                  teaching: subjects.data,
                  roundStart: roundStart.data,
                }),
              ],
              completion: completion.data,
              onSubmit: async () => {
                await submit.mutateAsync();
              },
            }
          : undefined
      }
      hoursWarning={hours.missingPackages
        .map((service) =>
          service.fixed_start_time?.slice(0, 5) === "18:00" && service.duration_min === 360
            ? t("providerHoursFix.nightConflict")
            : t("providerHoursFix.packageConflict", {
                start: timeChoiceLabel(service.fixed_start_time!, i18n.language),
                end: timeChoiceLabel(packageDisplayEnd(service), i18n.language),
              }),
        )
        .join(" · ")}
      hoursHint={
        hours.needsNight
          ? "providerSetup.nightHint"
          : hours.isDefault
            ? "providerSetup.defaultHoursHint"
            : "providerSetup.hoursHint"
      }
      hoursMissing={workingHoursMissing(availability.data)}
      fullName={data.profile?.full_name ?? ""}
      avatarUrl={data.profile?.avatar_url}
      data={{
        hours: hours.done,
        photo: !!data.profile?.avatar_url,
        about: !!(data.provider?.bio_en || data.provider?.bio_ar),
        personal: !!(
          data.details?.date_of_birth &&
          data.details.governorate &&
          data.details.area &&
          data.details.full_address
        ),
        reference: refs.data!.length > 0,
        needsBabysitting: selected.some((s) => s.category?.slug === "babysitting"),
        needsElderCare: selected.some((s) => s.category?.slug === "elderly-care"),
        elderCare: data.provider?.care_type === "nurse" || data.provider?.care_type === "companion",
        babysitting:
          !!data.provider?.max_children_per_booking && !!data.age_group_capabilities?.length,
        missingSubjects: missingTeachingServices(
          selected.filter((s) => isTutoringCategorySlug(s.category?.slug)),
          subjects.data!,
        ),
        needsSubjects: selected.some((s) => isTutoringCategorySlug(s.category?.slug)),
        subjects:
          missingTeachingServices(
            selected.filter((s) => isTutoringCategorySlug(s.category?.slug)),
            subjects.data!,
          ).length === 0,
        audiencePending: languagesNeedingAudience(subjects.data!).length,
      }}
    />
  );
}
export function ProviderPendingHome({
  providerId,
  changesRequested = false,
  reviewReason,
  reviewCode,
}: {
  providerId?: string;
  changesRequested?: boolean;
  reviewReason?: string | null;
  reviewCode?: string | null;
}) {
  return providerId ? (
    <LivePendingHome
      providerId={providerId}
      changesRequested={changesRequested}
      reviewReason={reviewReason}
      reviewCode={reviewCode}
    />
  ) : null;
}
