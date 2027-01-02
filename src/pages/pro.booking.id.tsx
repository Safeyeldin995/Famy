import { QueryError } from "@/components/famio/QueryError";
import { readFailed } from "@/lib/query/readPolicy";
import { localizedPlaceLabel } from "@/components/famio/customerAreaLabel";
import { providerEarningLabelKey, providerEarningKind, type ProviderEarningBooking } from "@/lib/support/generalTicket";
import { bookingTeachingSummary } from "@/lib/tutoring/bookingTeachingSummary";
import { memberAgeTranslation, bookingMemberAgeTranslation } from "@/lib/familyMemberAge";
import { BookingActionDock } from "@/components/provider/BookingActionDock";
import { BookingStatusCard } from "@/components/provider/BookingStatusCard";
import { StickyCta } from "@/components/famio/StickyCta";
import { shortBookingCode } from "@/lib/provider/workScreenPresentation";
import { useBookingParty } from "@/lib/db/booking-parties";
import { formatProviderBookingActionErrorMessage } from "@/lib/booking/providerBookingActionErrors";
import {
  isProviderCompletionTooEarly,
  isProviderStepTooEarly,
  providerCompletionMinutesRemaining,
  providerStepOpensAt,
} from "@/lib/booking/timeWindow";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { formatDateTime, formatDate, formatTime } from "@/lib/format";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { LessonReportSection } from "@/components/lessonReports/LessonReportSection";
import { useNavigate, getRouteApi } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { PageHeader } from "@/components/famio/PageHeader";
import {
  Card,
  PrimaryButton,
  ErrorState,
  CancelBookingDialog,
  CaseDialog,
  SupportCasesCard,
} from "@/components/famio/ui";
import { PaymentBlock } from "@/components/famio/PaymentBlock";
import { ProviderRescheduleSection } from "@/components/provider/ProviderRescheduleSection";
import { BookingChatPanel } from "@/components/famio/BookingChatPanel";
import { useLang } from "@/components/famio/LanguageToggle";
import { useProviderBooking, useProviderUpdateBookingStatus } from "@/lib/db/provider-queries";
import { supervisionModeProviderLabel, hasSupervisionNote } from "@/lib/booking/supervisionMode";
import { useCancelBooking, useBookingCancellation } from "@/lib/db/cancellation-queries";
import {
  useBookingDisputes,
  useOpenDispute,
  activeDispute,
  useBookingNoShowReports,
  useReportNoShow,
  activeNoShowReport,
  useBookingSupportTickets,
  useCreateSupportTicket,
  uploadCaseEvidence,
  type TicketCategory,
} from "@/lib/db/case-queries";
import { formatEGP } from "@/lib/utils";
import { cancellationReasonText } from "@/lib/booking/pending-expiry";
import {
  Calendar,
  Clock,
  MapPin,
  Phone,
  User as UserIcon,
  HeartPulse,
  AlertTriangle,
  LifeBuoy,
} from "lucide-react";
import { useEffect, useState } from "react";
import { proPath } from "@/lib/provider/proPath";
import { providerBookingValue } from "@/lib/earnings/aggregateProviderEarnings";
import {
  ElderCareDetailsCard,
  elderEmbedFromBooking,
} from "@/components/booking/ElderCareDetailsCard";
import { BabysittingDetailsCard } from "@/components/booking/BabysittingDetailsCard";
import { isBabysittingCategorySlug } from "@/lib/booking/babysittingRecipient";

const routeApi = getRouteApi("/pro/booking/$id");
const DISPUTE_ELIGIBLE_STATUSES = [
  "on_the_way",
  "arrived",
  "arrival_confirmed",
  "in_progress",
  "completion_requested",
];
const SUPPORT_CATEGORIES: TicketCategory[] = [
  "payment",
  "service_quality",
  "provider_behavior",
  "booking_issue",
  "app_issue",
  "other",
];

type DialogKind = "" | "decline" | "cancel" | "no_show" | "dispute" | "support";

export function ProBookingDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const dateLoc = lang === "ar" ? "ar-EG" : "en-US";
  const nav = useNavigate();
  const q = useProviderBooking(id);
  const { party } = useBookingParty(id);
  // Online lessons have their own page on the web (/online/lessons/<id>).
  useEffect(() => {
    if (
      !false &&
      q.data &&
      String((q.data as { service_mode?: string }).service_mode) === "online"
    ) {
      void nav({
        to: "/online/lessons/$bookingId",
        params: { bookingId: id },
        search: { paymob_return: undefined },
        replace: true,
      });
    }
  }, [q.data, id, nav]);
  // Re-render on a clock so a time-locked step unlocks by itself.
  const [nowMs, setNowMs] = useState(() => (Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const mut = useProviderUpdateBookingStatus();
  const cancelBooking = useCancelBooking();
  const cancellationQ = useBookingCancellation(q.data?.status === "cancelled" ? id : undefined);
  const [dialog, setDialog] = useState<DialogKind>("");

  const disputesQ = useBookingDisputes(id);
  const noShowReportsQ = useBookingNoShowReports(id);
  const supportTicketsQ = useBookingSupportTickets(id);
  const dispute = activeDispute(disputesQ.data);
  const noShowReport = activeNoShowReport(noShowReportsQ.data);
  const openDispute = useOpenDispute();
  const reportNoShowMut = useReportNoShow();
  const createTicket = useCreateSupportTicket();

  const submitNoShow = async (reason: string, evidenceFile?: File) => {
    try {
      const evidencePaths = evidenceFile ? [await uploadCaseEvidence(id, evidenceFile)] : [];
      await reportNoShowMut.mutateAsync({ bookingId: id, reason, evidencePaths });
      setDialog("");
      toast.success(t("pro.booking.caseSubmitted"));
    } catch (e: unknown) {
      toast.error(formatProviderBookingActionErrorMessage(t, e));
    }
  };

  const submitDispute = async (reason: string, description: string, evidenceFile?: File) => {
    try {
      const evidencePaths = evidenceFile ? [await uploadCaseEvidence(id, evidenceFile)] : [];
      await openDispute.mutateAsync({ bookingId: id, reason, description, evidencePaths });
      setDialog("");
      toast.success(t("pro.booking.caseSubmitted"));
    } catch (e: unknown) {
      toast.error(formatProviderBookingActionErrorMessage(t, e));
    }
  };

  const submitSupport = async (category: TicketCategory, subject: string, description: string) => {
    try {
      await createTicket.mutateAsync({ bookingId: id, category, subject, description });
      setDialog("");
      toast.success(t("pro.booking.caseSubmitted"));
    } catch (e: unknown) {
      toast.error(formatProviderBookingActionErrorMessage(t, e));
    }
  };

  if (q.isLoading) {
    return (
      <ProviderShell>
        <PageHeader title={t("pro.booking.title")} backTo="/pro/bookings" />
        <div className="mx-5 h-64 animate-pulse rounded-[1.25rem] bg-surface-2" />
      </ProviderShell>
    );
  }
  if (readFailed(q)) {
    return (
      <ProviderShell>
        <PageHeader title={t("pro.booking.title")} backTo="/pro/bookings" />
        <QueryError onRetry={() => void q.refetch()} />
      </ProviderShell>
    );
  }
  if (!q.data) {
    return (
      <ProviderShell>
        <PageHeader title={t("pro.booking.title")} backTo="/pro/bookings" />
        <ErrorState title={t("pro.booking.notFound")} />
      </ProviderShell>
    );
  }

  const b = q.data as any;
  const start = new Date(b.start_at);
  const end = new Date(b.end_at);
  const name = party?.other_name || b.customer?.full_name || t("pro.common.customer");
  const avatar = party?.other_avatar_url ?? b.customer?.avatar_url;
  const avatarStyle = party?.other_avatar_style ?? b.customer?.avatar_style ?? null;
  const phone = party?.other_phone ?? b.customer?.phone ?? null;
  const addr = b.location;
  const zoneName = (lang === "ar" ? party?.zone_name_ar : party?.zone_name_en) || party?.area;
  // The exact address is only shared once the provider accepts; a request
  // shows the area so the provider can decide.
  const addrLine = addr
    ? [
        addr.street,
        addr.building,
        addr.floor && t("pro.booking.floor", { floor: addr.floor }),
        addr.apartment && t("pro.booking.apartment", { apartment: addr.apartment }),
        addr.compound,
        addr.area && localizedPlaceLabel(addr.area, lang, t),
        addr.city && localizedPlaceLabel(addr.city, lang, t),
      ]
        .filter(Boolean)
        .join("، ")
    : zoneName
      ? t("pro.booking.areaOnly", { area: zoneName })
      : t("pro.booking.addressMissing");
  const teaching = bookingTeachingSummary(b, lang);
  const serviceName =
    lang === "ar"
      ? (b.service?.name_ar ?? b.service?.name_en)
      : (b.service?.name_en ?? b.service?.name_ar);
  const terminal = ["completed", "cancelled", "no_show", "disputed"].includes(b.status);
  const stepOpensAt = providerStepOpensAt(b.status, b.start_at, b.end_at);
  const tooEarly = isProviderStepTooEarly(b.status, b.start_at, b.end_at, new Date(nowMs));
  const completionTooEarly =
    b.status === "in_progress" && isProviderCompletionTooEarly(b, new Date(nowMs));
  const completionMinutesLeft = completionTooEarly
    ? providerCompletionMinutesRemaining(b, new Date(nowMs))
    : 0;
  const opensHint =
    tooEarly && stepOpensAt ? (
      <p className="rounded-2xl bg-surface-2 px-4 py-3 text-center text-pro-13 font-semibold text-muted-foreground">
        {new Date(nowMs).toDateString() === stepOpensAt.toDateString()
          ? t("pro.booking.opensAtToday", { time: formatTime(stepOpensAt, dateLoc) })
          : t("pro.booking.opensAt", {
              date: formatDate(
                stepOpensAt,
                { weekday: "long", day: "numeric", month: "long" },
                dateLoc,
              ),
              time: formatTime(stepOpensAt, dateLoc),
            })}
      </p>
    ) : null;

  const run = (
    status: string,
    extra?: { reason?: string; noShowParty?: "customer" | "provider" },
    onSuccess?: () => void,
  ) => {
    mut.mutate(
      { id, status, ...extra },
      {
        onSuccess,
        onError: (e: unknown) => toast.error(formatProviderBookingActionErrorMessage(t, e)),
      },
    );
  };

  return (
    <ProviderShell>
      <PageHeader title={t("pro.booking.title")} backTo="/pro/bookings" />
      <div className="space-y-3 px-5 pb-3 pt-2">
        <Card className="rounded-[1.25rem] p-4">
          <div className="flex items-start gap-3">
            <ProfileAvatar
              src={avatar}
              avatarStyle={avatarStyle}
              name={name}
              className="h-11 w-11 rounded-full"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <div className="break-words text-base font-extrabold">{name}</div>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {t("proWork.bookingLabel")} <bdi dir="ltr">#{shortBookingCode(b.id)}</bdi>
              </div>
            </div>
          </div>
        </Card>

        <BookingStatusCard status={b.status} />

        {terminal && b.status !== "completed" && (
          <Card className="space-y-1 p-4">
            <div className="text-sm font-bold">
              {b.status === "disputed"
                ? t("pro.booking.disputedNotice")
                : String(t(`pro.statuses.${b.status}`, { defaultValue: b.status }))}
            </div>
            {b.status === "cancelled" && cancellationQ.data ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {lang === "ar"
                    ? cancellationQ.data.reason_name_ar
                    : cancellationQ.data.reason_name_en}
                </p>
                {cancellationQ.data.note && (
                  <p className="text-xs text-muted-foreground">{cancellationQ.data.note}</p>
                )}
                <p className="text-pro-12 text-muted-foreground">
                  {t("pro.booking.cancelledBy")}:{" "}
                  {t(`pro.booking.cancelledByRole.${cancellationQ.data.cancelled_by_role}`)} ·{" "}
                  {formatDateTime(new Date(cancellationQ.data.cancelled_at), dateLoc)}
                </p>
              </>
            ) : (
              (b.cancellation_reason || b.no_show_reason || b.dispute_reason) && (
                <p className="text-xs text-muted-foreground">
                  {cancellationReasonText(b.cancellation_reason, t) ||
                    b.no_show_reason ||
                    b.dispute_reason}
                </p>
              )
            )}
          </Card>
        )}

        <Card className="divide-y divide-border/40 px-4 py-1">
          <Row
            icon={<UserIcon className="h-4 w-4" />}
            label={t("pro.booking.service")}
            value={serviceName ?? "—"}
          />
          <Row
            icon={<Calendar className="h-4 w-4" />}
            label={t("pro.booking.date")}
            value={formatDate(
              start,
              { weekday: "long", month: "short", day: "numeric", year: "numeric" },
              dateLoc,
            )}
          />
          <Row
            icon={<Clock className="h-4 w-4" />}
            label={t("pro.booking.time")}
            value={`${formatTime(start, dateLoc)} · ${formatBookingDurationLabel(b.start_at, b.end_at, lang, t)}`}
          />
          {teaching && (
            <Row
              icon={<UserIcon className="h-4 w-4" />}
              label={t("pro.booking.subject")}
              value={teaching}
            />
          )}
          {hasSupervisionNote(b.supervision_mode) &&
            !isBabysittingCategorySlug(
              (b.service as { category?: { slug?: string } } | null)?.category?.slug,
            ) && (
              <Row
                icon={<UserIcon className="h-4 w-4" />}
                label={t("bookFlow.supervision.label")}
                value={supervisionModeProviderLabel(b.supervision_mode, t) ?? ""}
              />
            )}
          {!b.family_member &&
            party?.member_first_name &&
            !isBabysittingCategorySlug(
              (b.service as { category?: { slug?: string } } | null)?.category?.slug,
            ) && (
              <Row
                icon={<UserIcon className="h-4 w-4" />}
                label={t("pro.booking.forWhom", "Service is for")}
                value={`${party.member_first_name} · ${t(bookingMemberAgeTranslation(party).key, { count: bookingMemberAgeTranslation(party).count })}`}
              />
            )}
          <Row
            icon={<MapPin className="h-4 w-4" />}
            label={t("pro.booking.address")}
            value={addrLine}
          />
          {addr?.landmark && (
            <Row
              icon={<MapPin className="h-4 w-4" />}
              label={t("pro.booking.landmark")}
              value={addr.landmark}
            />
          )}
          {addr?.lat != null && addr?.lng != null && (
            <Row
              icon={<MapPin className="h-4 w-4" />}
              label={t("pro.booking.map")}
              value={t("pro.booking.openMap")}
              href={`https://www.google.com/maps/search/?api=1&query=${addr.lat},${addr.lng}`}
            />
          )}
          {phone && (
            <Row
              icon={<Phone className="h-4 w-4" />}
              label={t("pro.booking.phone")}
              value={phone}
              href={`tel:${phone}`}
            />
          )}
          {proBookingShowsStandaloneCustomerNotes(
            b.notes,
            (b.service as { category?: { slug?: string } } | null)?.category?.slug,
          ) && (
            <Row
              icon={<UserIcon className="h-4 w-4" />}
              label={t("pro.booking.customerNotes")}
              value={b.notes}
            />
          )}
        </Card>

        {(b.service as { category?: { slug?: string } } | null)?.category?.slug ===
          "elderly-care" && (
          <ElderCareDetailsCard
            details={(b as { elder_care_details?: unknown }).elder_care_details}
            caregiverGenderPreference={
              (b as { caregiver_gender_preference?: string | null }).caregiver_gender_preference
            }
            elder={elderEmbedFromBooking(b as { elder?: unknown })}
            status={b.status}
            bookingNotes={b.notes}
          />
        )}

        {isBabysittingCategorySlug(
          (b.service as { category?: { slug?: string } } | null)?.category?.slug,
        ) && (
          <BabysittingDetailsCard
            details={(b as { babysitting_details?: unknown }).babysitting_details}
            childCount={(b as { child_count?: number | null }).child_count}
            children={
              (b as { children?: Parameters<typeof BabysittingDetailsCard>[0]["children"] })
                .children
            }
            status={b.status}
            supervisionMode={b.supervision_mode}
          />
        )}

        {b.family_member &&
          proBookingShowsFamilyMemberSnapshotCard(
            (b.service as { category?: { slug?: string } } | null)?.category?.slug,
          ) && (
          <Card className="space-y-3 p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {t("pro.booking.forWhom", "Service is for")}
            </div>
            <Row
              icon={<UserIcon className="h-4 w-4" />}
              label={`${b.family_member.full_name}${b.family_member.date_of_birth ? ` · ${t(memberAgeTranslation(b.family_member.date_of_birth).key, { count: memberAgeTranslation(b.family_member.date_of_birth).count })}` : ""}`}
              value={
                b.family_member.relationship === "self"
                  ? t("pro.booking.forWhomMyself", "The customer")
                  : b.family_member.relationship === "other"
                    ? b.family_member.relationship_other || t("familyMembers.relationships.other")
                    : t(`familyMembers.relationships.${b.family_member.relationship}`)
              }
            />
            {b.family_member.allergies && (
              <Row
                icon={<HeartPulse className="h-4 w-4" />}
                label={t("pro.booking.allergies", "Allergies")}
                value={b.family_member.allergies}
              />
            )}
            {b.family_member.medical_notes && (
              <Row
                icon={<HeartPulse className="h-4 w-4" />}
                label={t("pro.booking.medicalNotes", "Medical notes")}
                value={b.family_member.medical_notes}
              />
            )}
            {b.family_member.access_notes && (
              <Row
                icon={<AlertTriangle className="h-4 w-4" />}
                label={t("pro.booking.accessNotes", "Access notes")}
                value={b.family_member.access_notes}
              />
            )}
            {b.family_member.emergency_contact_name && (
              <Row
                icon={<Phone className="h-4 w-4" />}
                label={t("pro.booking.emergencyContact", "Emergency contact")}
                value={
                  b.family_member.emergency_contact_phone ? (
                    <a
                      href={`tel:${b.family_member.emergency_contact_phone}`}
                      className="font-bold text-brand-text"
                      dir="ltr"
                    >
                      {b.family_member.emergency_contact_name} ·{" "}
                      {b.family_member.emergency_contact_phone}
                    </a>
                  ) : (
                    b.family_member.emergency_contact_name
                  )
                }
              />
            )}
          </Card>
        )}

        {Array.isArray(b.requirement_choices) && b.requirement_choices.length > 0 && (
          <Card className="space-y-1.5 p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {t("pro.booking.requirements", "Requirements")}
            </div>
            {b.requirement_choices.map((r: any) => (
              <div key={r.id} className="flex items-center justify-between text-sm">
                <span>{lang === "ar" ? r.name_ar : r.name_en}</span>
                <span className="text-xs font-semibold text-muted-foreground">
                  {r.chosen_by === "provider"
                    ? t("pro.booking.reqYouProvide", "You provide — {{fee}}", {
                        fee: formatEGP(Number(r.extra_fee)),
                      })
                    : t("pro.booking.reqCustomerProvides", "Customer provides")}
                </span>
              </div>
            ))}
          </Card>
        )}

        <ProviderRescheduleSection
          bookingId={b.id}
          customerId={b.customer_id}
          status={b.status}
          currentStart={b.start_at}
          currentEnd={b.end_at}
          service={(b as { service?: import("@/lib/pricing/servicePackages").PackageService | null }).service ?? null}
        />

        <Card className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-pro-14 font-bold">{t("pro.earnings.bookingValue")}</span>
            <span className="whitespace-nowrap text-pro-22 font-extrabold text-brand-text">
              {formatEGP(providerBookingValue(b))}
            </span>
          </div>
          {b.price_provider_net != null && Number.isFinite(Number(b.price_provider_net)) ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-pro-14 font-bold">{t(providerEarningLabelKey(b.status, providerEarningKind(b as ProviderEarningBooking)))}</span>
              <span className="whitespace-nowrap text-pro-16 font-extrabold">
                {formatEGP(Number(b.price_provider_net))}
              </span>
            </div>
          ) : null}
          <PaymentBlock bookingId={b.id} viewer="provider" bookingStatus={b.status} embedded />
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-pro-12 font-bold text-muted-foreground">
              {t("proWork.paymentDetails")}
            </summary>
            <div className="flex justify-between text-pro-13">
              <span>{t("pro.booking.subtotal")}</span>
              <span>{formatEGP(Number(b.price_subtotal ?? 0))}</span>
            </div>
            {Number(b.price_discount ?? 0) > 0 && (
              <div className="flex justify-between text-pro-13 text-brand-text">
                <span>{t("pro.booking.discount")}</span>
                <span>−{formatEGP(Number(b.price_discount))}</span>
              </div>
            )}
          </details>
        </Card>

        <LessonReportSection bookingId={b.id} bookingStatus={String(b.status)} />

        <BookingChatPanel bookingId={b.id} status={b.status} viewer="provider" compactUnavailable />

        <SupportCasesCard
          tickets={supportTicketsQ.data ?? []}
          dispute={dispute}
          noShowReport={noShowReport}
          t={t}
        />
        <button
          onClick={() => setDialog("support")}
          className="mt-2 flex w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-muted-foreground"
        >
          <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />{" "}
          {t("pro.booking.openSupportTicket")}
        </button>
      </div>

      <BookingActionDock>
        {b.status === "pending" && (
          <div className="grid grid-cols-2 gap-2 [&_.apply-bottom]:!static [&_.apply-bottom]:!m-0 [&_.apply-bottom]:!w-full [&_.apply-bottom]:!p-0">
            <button
              onClick={() => setDialog("decline")}
              disabled={mut.isPending || cancelBooking.isPending}
              className="focus-ring h-14 flex-1 rounded-2xl border border-coral bg-surface text-sm font-bold text-brand-text active:scale-[0.98] disabled:opacity-50"
            >
              {t("pro.booking.decline")}
            </button>
            <StickyCta onClick={() => run("confirmed")} disabled={mut.isPending}>
              {t("pro.booking.accept")}
            </StickyCta>
          </div>
        )}

        {b.status === "confirmed" && (
          <div className="space-y-2">
            {/* Online lessons open their own page (redirect above) and have no travel steps (#679). */}
            {String((b as { service_mode?: string }).service_mode) !== "online" ? (
              <>
                {opensHint}
                <PrimaryButton
                  onClick={() => run("on_the_way")}
                  disabled={mut.isPending || tooEarly}
                >
                  {t("pro.booking.onTheWay")}
                </PrimaryButton>
              </>
            ) : null}
            <button
              onClick={() => setDialog("cancel")}
              disabled={mut.isPending || cancelBooking.isPending}
              className="w-full py-2 text-xs font-semibold text-muted-foreground disabled:opacity-50"
            >
              {t("pro.booking.cancelJob")}
            </button>
          </div>
        )}

        {[
          "on_the_way",
          "arrived",
          "arrival_confirmed",
          "in_progress",
          "completion_requested",
        ].includes(b.status) && (
          <p className="mb-2 rounded-2xl bg-surface-2 px-4 py-3 text-center text-xs font-semibold text-muted-foreground">
            {t("pro.booking.cancelNoLongerAvailable")}
          </p>
        )}

        {b.status === "on_the_way" && (
          <div className="space-y-2">
            <PrimaryButton onClick={() => run("arrived")} disabled={mut.isPending}>
              {t("pro.booking.iHaveArrived")}
            </PrimaryButton>
            {!noShowReport && (
              <button
                onClick={() => setDialog("no_show")}
                disabled={reportNoShowMut.isPending}
                className="w-full py-2 text-xs font-semibold text-brand-text disabled:opacity-50"
              >
                {t("pro.booking.reportNoShow")}
              </button>
            )}
          </div>
        )}

        {b.status === "arrived" && (
          <div className="space-y-2">
            <div className="rounded-2xl bg-surface-2 py-3 text-center text-sm font-semibold text-muted-foreground">
              {t("pro.booking.waitingArrivalConfirm")}
            </div>
            {!noShowReport && (
              <button
                onClick={() => setDialog("no_show")}
                disabled={reportNoShowMut.isPending}
                className="w-full py-2 text-xs font-semibold text-brand-text disabled:opacity-50"
              >
                {t("pro.booking.reportNoShow")}
              </button>
            )}
          </div>
        )}

        {b.status === "arrival_confirmed" && (
          <div className="space-y-2">
            {opensHint}
            <PrimaryButton onClick={() => run("in_progress")} disabled={mut.isPending || tooEarly}>
              {t("pro.booking.startService")}
            </PrimaryButton>
          </div>
        )}

        {b.status === "in_progress" && (
          <div className="space-y-2">
            {b.session_started_at && (
              <p className="rounded-2xl bg-surface-2 px-4 py-3 text-center text-pro-13 font-semibold text-muted-foreground">
                {t("pro.booking.sessionStartedAt", {
                  time: formatDateTime(new Date(b.session_started_at), dateLoc),
                })}
              </p>
            )}
            {completionTooEarly && (
              <p className="rounded-2xl bg-surface-2 px-4 py-3 text-center text-pro-13 font-semibold text-muted-foreground">
                {t("pro.booking.completionWaitMinutes", { count: completionMinutesLeft })}
              </p>
            )}
            <PrimaryButton
              onClick={() => run("completion_requested")}
              disabled={mut.isPending || completionTooEarly}
              variant="coral"
            >
              {t("pro.booking.requestCompletion")}
            </PrimaryButton>
          </div>
        )}

        {DISPUTE_ELIGIBLE_STATUSES.includes(b.status) && !dispute && (
          <button
            onClick={() => setDialog("dispute")}
            disabled={openDispute.isPending}
            className="mt-2 w-full py-2 text-xs font-semibold text-brand-text disabled:opacity-50"
          >
            {t("pro.booking.disputeAction")}
          </button>
        )}

        {b.status === "completion_requested" && (
          <div className="rounded-2xl bg-surface-2 py-3 text-center text-sm font-semibold text-muted-foreground">
            {t("pro.booking.waitingCompletionConfirm")}
          </div>
        )}

        {terminal && (
          <button
            onClick={() => nav({ to: proPath("/pro/bookings") as "/pro/bookings" })}
            className="focus-ring h-14 w-full rounded-2xl border border-border bg-surface text-sm font-bold"
          >
            {t("pro.booking.backToJobs")}
          </button>
        )}
      </BookingActionDock>

      <CancelBookingDialog
        open={dialog === "decline" || dialog === "cancel"}
        actorType="provider"
        bookingStatus={b.status}
        title={
          dialog === "decline" ? t("pro.booking.declineConfirm") : t("pro.booking.cancelConfirm")
        }
        body={t("pro.booking.irreversible")}
        reasonLabel={t("pro.booking.reasonLabel")}
        notePlaceholder={t("pro.booking.reasonPlaceholder")}
        confirmLabel={t("pro.booking.confirm")}
        cancelLabel={t("pro.booking.keep")}
        pending={cancelBooking.isPending}
        onCancel={() => setDialog("")}
        onConfirm={(reasonId, note) =>
          cancelBooking.mutate(
            { bookingId: b.id, reasonId, note },
            {
              onSuccess: () => setDialog(""),
              onError: (e: unknown) => toast.error(formatProviderBookingActionErrorMessage(t, e)),
            },
          )
        }
      />

      <CaseDialog
        key={`no-show-${dialog}`}
        open={dialog === "no_show"}
        title={t("pro.booking.noShowConfirmTitle")}
        body={t("pro.booking.irreversible")}
        reasonLabel={t("pro.booking.reasonLabel")}
        reasonPlaceholder={t("pro.booking.reasonPlaceholder")}
        showEvidence
        evidenceLabel={t("pro.booking.attachEvidence")}
        confirmLabel={t("pro.booking.confirm")}
        cancelLabel={t("pro.booking.keep")}
        pending={reportNoShowMut.isPending}
        onCancel={() => setDialog("")}
        onConfirm={({ reason, evidenceFile }) => submitNoShow(reason, evidenceFile)}
      />
      <CaseDialog
        key={`dispute-${dialog}`}
        open={dialog === "dispute"}
        title={t("pro.booking.disputeReasonTitle")}
        body={t("pro.booking.disputeIrreversible")}
        reasonLabel={t("pro.booking.reasonLabel")}
        reasonPlaceholder={t("pro.booking.reasonPlaceholder")}
        descriptionLabel={t("pro.booking.descriptionLabel")}
        descriptionPlaceholder={t("pro.booking.disputeDescriptionPlaceholder")}
        showEvidence
        evidenceLabel={t("pro.booking.attachEvidence")}
        confirmLabel={t("pro.booking.confirm")}
        cancelLabel={t("pro.booking.keep")}
        pending={openDispute.isPending}
        onCancel={() => setDialog("")}
        onConfirm={({ reason, description, evidenceFile }) =>
          submitDispute(reason, description ?? "", evidenceFile)
        }
      />
      <CaseDialog
        key={`support-${dialog}`}
        open={dialog === "support"}
        title={t("pro.booking.supportDialogTitle")}
        body={t("pro.booking.supportDialogBody")}
        categoryOptions={SUPPORT_CATEGORIES.map((c) => ({
          value: c,
          label: t(`pro.booking.supportCategories.${c}`),
        }))}
        categoryLabel={t("pro.booking.categoryLabel")}
        subjectLabel={t("pro.booking.subjectLabel")}
        subjectPlaceholder={t("pro.booking.subjectPlaceholder")}
        descriptionLabel={t("pro.booking.descriptionLabel")}
        descriptionPlaceholder={t("pro.booking.supportDescriptionPlaceholder")}
        confirmLabel={t("pro.booking.confirm")}
        cancelLabel={t("pro.booking.keep")}
        pending={createTicket.isPending}
        onCancel={() => setDialog("")}
        onConfirm={({ category, subject, description }) =>
          submitSupport(category as TicketCategory, subject ?? "", description ?? "")
        }
      />
    </ProviderShell>
  );
}

export function ProBookingDetailRoute() {
  const { id } = routeApi.useParams();
  return <ProBookingDetail id={id} />;
}

/** Elder-care bookings show notes only inside {@link ElderCareDetailsCard}. */
export function proBookingShowsStandaloneCustomerNotes(
  notes: string | null | undefined,
  categorySlug: string | undefined,
): boolean {
  return Boolean(notes?.trim()) && categorySlug !== "elderly-care";
}

/** Babysitting lists every child in {@link BabysittingDetailsCard}, not the legacy snapshot row. */
export function proBookingShowsFamilyMemberSnapshotCard(
  categorySlug: string | null | undefined,
): boolean {
  return !isBabysittingCategorySlug(categorySlug);
}

function Row({
  icon,
  label,
  value,
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  href?: string;
}) {
  const content = (
    <>
      <span className="shrink-0 text-brand-text">{icon}</span>
      <span className="shrink-0 text-pro-12 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap text-end text-pro-13 font-bold">
        {href ? <bdi dir="ltr">{value}</bdi> : value}
      </span>
    </>
  );
  const className = "flex min-h-11 items-center gap-2 py-2";
  return href ? (
    <a href={href} className={className + " focus-ring text-brand-text"}>
      {content}
    </a>
  ) : (
    <div className={className}>{content}</div>
  );
}
