import { reviewErrorKey } from "@/lib/chat/abuseFilter";
import { QueryError } from "@/components/famio/QueryError";
import { readFailed } from "@/lib/query/readPolicy";
import { cairoDateTimeLabel } from "@/lib/format/cairoTime";
import { ElderVisitReportSection } from "@/components/booking/ElderVisitReportSection";
import { ClosedBookingWalletRefund } from "@/components/booking/ClosedBookingWalletRefund";
import { supportTicketNumber } from "@/lib/support/generalTicket";
import { PaymobAppReturn } from "@/components/site/PaymobAppReturn";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { LessonReportSection } from "@/components/lessonReports/LessonReportSection";
import { onlineWebStudentProgressPath } from "@/lib/web/onlineWebSurface";
import { Link, useNavigate, getRouteApi } from "@tanstack/react-router";
import {
  PhoneFrame,
  PrimaryButton,
  Card,
  BookingTimeline,
  ReasonDialog,
  CancelBookingDialog,
  CaseDialog,
  SupportCasesCard,
  ErrorState,
  EmptyState,
} from "@/components/famio/ui";
import { PaymentBlock } from "@/components/famio/PaymentBlock";
import { localizedPlaceLabel } from "@/components/famio/customerAreaLabel";
import { CompletedBookingPaymentStatus } from "@/components/booking/CompletedBookingPaymentStatus";
import { StarRatingInput } from "@/components/famio/StarRatingInput";
import { FirstLessonGuaranteeCard } from "@/components/booking/FirstLessonGuarantee";
import { RescheduleSection } from "@/components/famio/RescheduleSection";
import {
  useBooking,
  useProviderServicePreparationNotes,
  useFavoriteIds,
  useToggleFavorite,
  useBookingReview,
  useSubmitReview,
  useUpdateBookingStatus,
  useMyPushSubscriptions,
} from "@/lib/db/queries";
import { useCancelBooking, useBookingCancellation } from "@/lib/db/cancellation-queries";
import { useBookingCancellationFee, useBookingExpirySettings } from "@/lib/db/settings-queries";
import { useBookingPayment } from "@/lib/db/payment-queries";
import { useCancellationPolicyAdmin } from "@/lib/db/settings-queries";
import {
  upcomingHeadlineKey,
  upcomingPaymentLine,
  upcomingPolicyLine,
} from "@/lib/booking/upcomingNextSteps";
import { moneyHeld } from "@/lib/payments/refundOwed";
import { autoCompleteClosesAt } from "@/lib/booking/completion-auto";
import { cancelFeeState } from "@/lib/booking/cancelConfirm";
import { formatDateTime } from "@/lib/format";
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
import { toUIProvider } from "@/lib/db/adapters";
import { currentLang } from "@/lib/i18n";
import { rpcErrorKey } from "@/lib/rpcErrorMessage";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { formatEGP, formatDate, formatTime, formatLocale } from "@/lib/format";
import {
  Check,
  MapPin,
  Calendar,
  Clock,
  Phone,
  Download,
  HelpCircle,
  AlertTriangle,
  Star,
  ShieldCheck,
  Bell,
  UserCheck,
  LifeBuoy,
} from "lucide-react";
import { CustomerPreparationNotesSection } from "@/components/booking/CustomerPreparationNotesSection";
import { CompanionCareNotice } from "@/components/booking/ElderCareTypeBadge";
import { useElderCareProviderTypes } from "@/lib/db/elder-care-queries";
import {
  ElderCareDetailsCard,
  elderEmbedFromBooking,
} from "@/components/booking/ElderCareDetailsCard";
import { BookingChatPanel } from "@/components/famio/BookingChatPanel";
import { useBookingParty } from "@/lib/db/booking-parties";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { peekPendingPayment } from "@/lib/booking/post-create-payment";
import {
  cancellationReasonText,
  isProviderNoResponseCancellation,
} from "@/lib/booking/pending-expiry";
import { PushEnablePrompt } from "@/components/famio/PushEnablePrompt";
import { shouldOfferPushPrompt } from "@/lib/push-prompt";
import { supervisionModeProviderLabel, hasSupervisionNote } from "@/lib/booking/supervisionMode";
import { BabysittingDetailsCard } from "@/components/booking/BabysittingDetailsCard";
import { isBabysittingCategorySlug } from "@/lib/booking/babysittingRecipient";
import { babysittingAnswerSummaryRows, parseStoredBabysittingDetails } from "@/lib/booking/babysittingDetails";
import { bookingAmountDue, carriedFees } from "@/lib/payments/amountDue";
import { v5BackCircle, v5Card } from "@/lib/web/v5Classes";

const routeApi = getRouteApi("/booking/$id");
const TRACKABLE_STATUSES = [
  "on_the_way",
  "arrived",
  "arrival_confirmed",
  "in_progress",
  "completion_requested",
];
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

type CustomerDialog =
  "" | "cancel" | "no_show" | "confirmArrival" | "confirmCompletion" | "dispute" | "support";

export function BookingDetail() {
  const { id } = routeApi.useParams();
  const locationSearch = routeApi.useSearch() as {
    paymob_return?: string | number;
    paymob_checkout?: string | number;
    created?: string | number;
  };
  // The router parses `?paymob_return=1` as the number 1, so compare as text.
  if (String(locationSearch.paymob_return) === "1") {
    return <PaymobAppReturn bookingId={id} />;
  }
  return (
    <BookingDetailContent
      bookingId={id}
      paymobReturn={false}
      paymobCheckout={String(locationSearch.paymob_checkout) === "1"}
      justCreated={String(locationSearch.created) === "1"}
    />
  );
}

export function BookingDetailContent({
  bookingId: id,
  paymobReturn = false,
  paymobCheckout = false,
  justCreated = false,
}: {
  bookingId: string;
  paymobReturn?: boolean;
  paymobCheckout?: boolean;
  justCreated?: boolean;
}) {
  const { t } = useTranslation();
  const realQ = useBooking(id);
  const real = realQ.data;
  const status: string | undefined = real?.status;
  const preparationQ = useProviderServicePreparationNotes(
    real?.provider_id,
    real?.service_id ?? (real?.service as { id?: string } | undefined)?.id,
  );
  const categorySlug = (real?.service as { category?: { slug?: string } } | null | undefined)
    ?.category?.slug;
  const isElderCareBooking = categorySlug === "elderly-care";
  const bsStored = parseStoredBabysittingDetails(real?.babysitting_details);
  const bookingElderTypesQ = useElderCareProviderTypes(
    real?.provider_id ? [real.provider_id] : [],
    isElderCareBooking,
  );
  const bookingCareType = real?.provider_id
    ? (bookingElderTypesQ.data?.[real.provider_id] ?? null)
    : null;
  const lang = currentLang();
  const locale = formatLocale(lang);
  const expirySettings = useBookingExpirySettings();
  const updateStatus = useUpdateBookingStatus();
  const cancelBooking = useCancelBooking();
  const cancellationQ = useBookingCancellation(status === "cancelled" ? id : undefined);
  const [dialog, setDialog] = useState<CustomerDialog>("");
  // Cancelling after the provider set off (or inside the free window) has a fee:
  // show it before the customer confirms.
  const cancelFee = useBookingCancellationFee(realQ.data?.id, dialog === "cancel");
  const cancelPayment = useBookingPayment(dialog === "cancel" ? realQ.data?.id : undefined);
  // #618: the upcoming page reads the real payment and the policy of this booking's mode.
  const upcomingPayment = useBookingPayment(
    status === "pending" || status === "confirmed" ? realQ.data?.id : undefined,
  );
  const policyModesQ = useCancellationPolicyAdmin();
  // The fee is only deducted from money already paid (card or InstaPay receipt).
  const feeApplies =
    (cancelFee.data ?? 0) > 0 &&
    !!cancelPayment.data &&
    moneyHeld({
      paymentStatus: cancelPayment.data.status,
      methodType: cancelPayment.data.payment_method_type,
      proofPath:
        cancelPayment.data && "proof_path" in cancelPayment.data
          ? cancelPayment.data.proof_path
          : null,
    });
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const favIdsQ = useFavoriteIds();
  const toggleFav = useToggleFavorite();
  const reviewQ = useBookingReview(status === "completed" ? id : undefined);
  const submitReview = useSubmitReview();
  const nav = useNavigate();
  // Online lessons have their own page on the web (/online/lessons/<id>).
  useEffect(() => {
    if (real && String((real as { service_mode?: string }).service_mode) === "online") {
      void nav({
        to: "/online/lessons/$bookingId",
        params: { bookingId: id },
        search: { paymob_return: undefined },
        replace: true,
      });
    }
  }, [real, id, nav]);
  const devicesQ = useMyPushSubscriptions();
  const [pushPromptOpen, setPushPromptOpen] = useState(false);

  useEffect(() => {
    if (devicesQ.isLoading) return;
    const hasDevice = (devicesQ.data ?? []).length > 0;
    if (shouldOfferPushPrompt("customer", { hasDeviceSubscription: hasDevice })) {
      setPushPromptOpen(true);
    }
  }, [devicesQ.isLoading, devicesQ.data]);

  const disputesQ = useBookingDisputes(id);
  const noShowReportsQ = useBookingNoShowReports(id);
  const supportTicketsQ = useBookingSupportTickets(id);
  const { party } = useBookingParty(id);
  const dispute = activeDispute(disputesQ.data);
  const noShowReport = activeNoShowReport(noShowReportsQ.data);
  const openDispute = useOpenDispute();
  const reportNoShowMut = useReportNoShow();
  const createTicket = useCreateSupportTicket();
  const [supportTicket, setSupportTicket] = useState<string | null>(null);
  useEffect(() => {
    if (dialog !== "support") setSupportTicket(null);
  }, [dialog]);
  const pendingPaymentSelection = peekPendingPayment(id);

  const submitNoShow = async (reason: string, evidenceFile?: File) => {
    if (!real) return;
    try {
      const evidencePaths = evidenceFile ? [await uploadCaseEvidence(real.id, evidenceFile)] : [];
      await reportNoShowMut.mutateAsync({ bookingId: real.id, reason, evidencePaths });
      setDialog("");
      toast.success(t("bookingDetail.caseSubmitted"));
    } catch (e: any) {
      toast.error(t(rpcErrorKey(e)));
    }
  };

  const submitDispute = async (reason: string, description: string, evidenceFile?: File) => {
    if (!real) return;
    try {
      const evidencePaths = evidenceFile ? [await uploadCaseEvidence(real.id, evidenceFile)] : [];
      await openDispute.mutateAsync({ bookingId: real.id, reason, description, evidencePaths });
      setDialog("");
      toast.success(t("bookingDetail.caseSubmitted"));
    } catch (e: any) {
      toast.error(t(rpcErrorKey(e)));
    }
  };

  const submitSupport = async (category: TicketCategory, subject: string, description: string) => {
    if (!real) return;
    try {
      const ticketId = await createTicket.mutateAsync({ bookingId: real.id, category, subject, description });
      setSupportTicket(supportTicketNumber(ticketId));
    } catch (e: any) {
      toast.error(t(rpcErrorKey(e)));
    }
  };

  const run = (
    nextStatus: string,
    extra?: { reason?: string; noShowParty?: "customer" | "provider" },
    onSuccess?: () => void,
  ) => {
    if (!real) return;
    updateStatus.mutate(
      { id: real.id, status: nextStatus as any, ...extra },
      {
        onSuccess,
        onError: (e: any) => toast.error(t(rpcErrorKey(e))),
      },
    );
  };

  // Loading / error / not-found — the real database booking is the only
  // source of truth here. No fallback to another booking is ever shown.
  if (realQ.isLoading) {
    return (
      <PhoneFrame wide="narrow">
        <div className="flex-1 space-y-4 px-6 pt-10">
          <div className="mx-auto h-28 w-28 animate-pulse rounded-full bg-surface-2" />
          <div className="h-40 animate-pulse rounded-3xl bg-surface-2" />
          <div className="h-24 animate-pulse rounded-3xl bg-surface-2" />
        </div>
      </PhoneFrame>
    );
  }

  if (readFailed(realQ)) {
    return (
      <PhoneFrame wide="narrow">
        <ErrorState onRetry={() => realQ.refetch()} />
      </PhoneFrame>
    );
  }

  if (!real) {
    return (
      <PhoneFrame wide="narrow">
        <EmptyState
          icon="search"
          title={t("bookingDetail.notFound")}
          body={t("bookingDetail.notFoundBody")}
          action={
            <Link
              to={"/home"}
              className="focus-ring tap-scale inline-flex items-center rounded-full bg-brand px-5 py-3 text-sm font-extrabold text-brand-foreground"
            >
              {t("bookingDetail.backHome")}
            </Link>
          }
        />
      </PhoneFrame>
    );
  }

  const provider = toUIProvider(real.provider ?? {});
  provider.id = real.provider_id;
  provider.name = party?.other_name || provider.name || t("provider2.unnamed");
  provider.avatar = party?.other_avatar_url || provider.avatar;
  provider.avatarStyle = party?.other_avatar_style ?? provider.avatarStyle;
  const startAt = new Date(real.start_at);
  const endAt = new Date(real.end_at);

  const booking = {
    id: real.id.slice(0, 8).toUpperCase(),
    service: ((lang === "ar" ? real.service?.name_ar : real.service?.name_en) || "") as string,
    date: formatDate(startAt, { weekday: "short", month: "short", day: "numeric" }),
    time: formatTime(startAt),
    duration: formatBookingDurationLabel(real.start_at, real.end_at, currentLang(), t),
    address: real.location
      ? [
          real.location.street,
          real.location.building,
          real.location.compound,
          real.location.city ? localizedPlaceLabel(real.location.city, currentLang(), t) : null,
        ]
          .filter(Boolean)
          .join(currentLang() === "ar" ? "، " : ", ")
      : t("bookingDetail.addressMissing"),
    // Includes earlier unpaid cancellation fees added to this booking.
    total: formatEGP(bookingAmountDue(real)),
  };

  const overview = (headline: string, showCreatedNav = false) => (
    <>
      <CustomerPageHeader
        title={t("customerDetail.title")}
        backTo="/bookings"
        right={
          <button
            type="button"
            onClick={() => setDialog("support")}
            aria-label={t("bookingDetail.support")}
            className={v5BackCircle}
          >
            <LifeBuoy className="h-5 w-5" />
          </button>
        }
      />
      <div className="space-y-4 px-5 pt-4">
        {showCreatedNav && (
          <div className="space-y-2">
            <p className="text-pro-14 font-bold">{t("bookFlow.created")}</p>
            <PrimaryButton onClick={() => nav({ to: "/home" })}>
              {t("bookFlow.goHome")}
            </PrimaryButton>
            <button
              type="button"
              onClick={() =>
                nav({
                  to: "/book/$providerId",
                  params: { providerId: real!.provider_id },
                  search: {
                    serviceId: undefined,
                    capabilityId: undefined,
                    rebookFrom: real!.id,
                  },
                })
              }
              className="focus-ring tap-scale inline-flex min-h-11 w-full items-center justify-center rounded-full border border-[var(--site-line)] bg-white text-pro-14 font-extrabold"
            >
              {t("bookings.bookAgain")}
            </button>
          </div>
        )}
        <section className={`p-4 ${v5Card}`}>
          <p className="text-pro-12 font-bold text-muted-foreground">
            {t(`status.${status}`, { defaultValue: t("customerDetail.unknownStatus") })}
          </p>
          <h2 className="mt-1 text-pro-18 font-bold">{headline}</h2>
          <p className="mt-2 text-pro-12 text-muted-foreground">
            {t("customerDetail.code", { id: booking.id })}
          </p>
        </section>
        <ElderVisitReportSection
          bookingId={real.id}
          bookingStatus={String(status)}
          categorySlug={categorySlug}
        />
        <div className="flex items-center gap-3">
          <ProfileAvatar
            src={provider.avatar}
            avatarStyle={provider.avatarStyle}
            name={provider.name}
            className="h-14 w-14 rounded-full text-pro-18"
          />
          <div className="min-w-0 flex-1">
            <p className="break-words text-pro-16 font-bold">{provider.name}</p>
            <p className="mt-1 text-pro-13 text-muted-foreground">{booking.service}</p>
          </div>
          {party?.other_phone && (
            <a
              href={`tel:${party.other_phone}`}
              aria-label={t("providerProfile.call")}
              className={v5BackCircle}
            >
              <Phone className="h-5 w-5" />
            </a>
          )}
          <a
            href="#booking-chat"
            className="focus-ring inline-flex min-h-11 min-w-11 items-center justify-center text-pro-13 font-bold text-brand-text"
          >
            {t("provider.message")}
          </a>
        </div>
        <section className={`p-4 ${v5Card}`}>
          <h2 className="mb-3 text-pro-16 font-bold">{t("customerDetail.summary")}</h2>
          <div className="space-y-3 text-pro-14">
            <Line icon={<Calendar className="h-4 w-4" />} label={booking.date} />
            <Line
              icon={<Clock className="h-4 w-4" />}
              label={`${booking.time} · ${booking.duration}`}
            />
            <Line icon={<MapPin className="h-4 w-4" />} label={booking.address} />
            {isBabysittingCategorySlug(categorySlug) && bsStored
              ? babysittingAnswerSummaryRows(bsStored, t, (parts) =>
                  parts.join(currentLang() === "ar" ? "، " : ", "),
                ).map((row) => (
                  <Line
                    key={row.label}
                    icon={<ShieldCheck className="h-4 w-4" />}
                    label={`${row.label}: ${row.value}`}
                  />
                ))
              : hasSupervisionNote(real.supervision_mode) && (
                  <Line
                    icon={<ShieldCheck className="h-4 w-4" />}
                    label={`${t("bookFlow.supervision.label")}: ${supervisionModeProviderLabel(real.supervision_mode, t) ?? ""}`}
                  />
                )}
          </div>
          {carriedFees(real) > 0 && (
            <div className="mt-4 flex justify-between gap-3 text-sm text-muted-foreground">
              <span>{t("bookFlow.carriedFees")}</span>
              <span>{formatEGP(carriedFees(real))}</span>
            </div>
          )}
          <div className="mt-4 flex justify-between gap-3 border-t border-[var(--site-line)] pt-3 text-pro-16 font-bold">
            <span>{t("customerDetail.total")}</span>
            <span>{booking.total}</span>
          </div>
        </section>
        {isBabysittingCategorySlug(categorySlug) ? (
          <BabysittingDetailsCard
            details={real.babysitting_details}
            childCount={real.child_count}
            children={real.children}
            status={String(status)}
          />
        ) : null}
      </div>
    </>
  );

  const cancelDialog = (
    <CancelBookingDialog
      open={dialog === "cancel"}
      actorType="customer"
      bookingStatus={status}
      title={t("bookingDetail.cancelReasonTitle")}
      body={
        feeApplies
          ? t("bookingDetail.cancelFeeNotice", { amount: formatEGP(cancelFee.data ?? 0) })
          : (cancelFee.data ?? 0) > 0 && cancelPayment.isSuccess
            ? t("bookingDetail.cancelFeeNoticeUnpaid", { amount: formatEGP(cancelFee.data ?? 0) })
            : t("bookingDetail.cancelIrreversible")
      }
      reasonLabel={t("bookingDetail.cancelReasonLabel")}
      notePlaceholder={t("bookingDetail.cancelReasonPlaceholder")}
      confirmLabel={t("bookingDetail.confirmAction")}
      cancelLabel={t("bookingDetail.keep")}
      pending={cancelBooking.isPending}
      feeState={cancelFeeState({
        status: status ?? "",
        feeLoading: cancelFee.isLoading || cancelPayment.isLoading,
        feeError: cancelFee.isError || cancelPayment.isError,
        feeLoaded: cancelFee.isSuccess && cancelPayment.isSuccess,
      })}
      onRetryFee={() => {
        void cancelFee.refetch();
        void cancelPayment.refetch();
      }}
      onCancel={() => setDialog("")}
      onConfirm={(reasonId, note) =>
        cancelBooking.mutate(
          { bookingId: real.id, reasonId, note },
          {
            onSuccess: () => setDialog(""),
            onError: (e: any) => toast.error(t(rpcErrorKey(e))),
          },
        )
      }
    />
  );

  // The real database status is the only thing that decides which screen
  // renders — there is no manual/local toggle a customer must press to see
  // an action that needs their response.
  const view: "closed" | "completed" | "tracking" | "upcoming" =
    status === "completed"
      ? "completed"
      : status === "cancelled" || status === "no_show" || status === "disputed"
        ? "closed"
        : status && TRACKABLE_STATUSES.includes(status)
          ? "tracking"
          : "upcoming";

  if (view === "closed") {
    const cancellation = cancellationQ.data;
    const expired = isProviderNoResponseCancellation(real);
    const reason = expired
      ? t("bookingDetail.expiredReason")
      : cancellation
        ? lang === "ar"
          ? cancellation.reason_name_ar
          : cancellation.reason_name_en
        : cancellationReasonText(real.cancellation_reason, t) ||
          real.no_show_reason ||
          real.dispute_reason;
    const title = expired
      ? t("bookingDetail.expiredTitle")
      : status === "cancelled"
        ? t("bookingDetail.closedCancelledTitle")
        : status === "no_show"
          ? t("bookingDetail.closedNoShowTitle")
          : t("bookingDetail.closedDisputedTitle");
    return (
      <PhoneFrame bg="bg-white" wide="narrow">
        {overview(title, justCreated)}
        <div className="flex-1 px-5 pt-4">
          {(reason || cancellation) && (
            <Card className="mt-4 p-4">
              {reason && (
                <div className="mt-4 rounded-2xl bg-surface-2 p-3">
                  <div className="text-pro-12 font-bold uppercase tracking-wider text-muted-foreground">
                    {t("bookingDetail.reasonLabel")}
                  </div>
                  <p className="mt-1 text-sm">{reason}</p>
                  {cancellation?.note && (
                    <p className="mt-1 text-sm text-muted-foreground">{cancellation.note}</p>
                  )}
                </div>
              )}
              {cancellation && (
                <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                  <p>
                    {t("bookingDetail.cancelledBy")}:{" "}
                    {t(`bookingDetail.cancelledByRole.${cancellation.cancelled_by_role}`)}
                  </p>
                  <p>
                    {t("bookingDetail.cancelledAt")}:{" "}
                    {cairoDateTimeLabel(cancellation.cancelled_at, locale)}
                  </p>
                </div>
              )}
            </Card>
          )}

          <ClosedBookingWalletRefund bookingId={real.id} bookingStatus={status} />

          {status ? (
            <LessonReportSection
              bookingId={id}
              bookingStatus={status}
              tutorName={provider.name}
              progressHref={(learnerId, isChild) =>
                onlineWebStudentProgressPath(isChild ? learnerId : null)
              }
            />
          ) : null}

          <SupportCasesCard
            tickets={supportTicketsQ.data ?? []}
            dispute={dispute}
            noShowReport={noShowReport}
            t={t}
          />
          <button
            onClick={() => setDialog("support")}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-muted-foreground"
          >
            <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />{" "}
            {t("bookingDetail.openSupportTicket")}
          </button>

          <div id="booking-chat">
            <BookingChatPanel bookingId={real.id} status={status} viewer="customer" />
          </div>
        </div>
        <div className="safe-bottom px-6 pt-4">
          {expired ? (
            <PrimaryButton onClick={() => nav({ to: "/home" })}>
              {t("bookingDetail.bookAnotherProvider")}
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={() => nav({ to: "/home" })}>
              {t("bookingDetail.backHome")}
            </PrimaryButton>
          )}
        </div>

        <CaseDialog
          key={`support-closed-${dialog}`}
          open={dialog === "support"}
          successTicketNumber={supportTicket}
          title={t("bookingDetail.supportDialogTitle")}
          body={t("bookingDetail.supportDialogBody")}
          categoryOptions={SUPPORT_CATEGORIES.map((c) => ({
            value: c,
            label: t(`bookingDetail.supportCategories.${c}`),
          }))}
          categoryLabel={t("bookingDetail.categoryLabel")}
          subjectLabel={t("bookingDetail.subjectLabel")}
          subjectPlaceholder={t("bookingDetail.subjectPlaceholder")}
          descriptionLabel={t("bookingDetail.descriptionLabel")}
          descriptionPlaceholder={t("bookingDetail.supportDescriptionPlaceholder")}
          confirmLabel={t("bookingDetail.confirmAction")}
          cancelLabel={t("bookingDetail.keep")}
          pending={createTicket.isPending}
          onCancel={() => setDialog("")}
          onConfirm={({ category, subject, description }) =>
            submitSupport(category as TicketCategory, subject ?? "", description ?? "")
          }
        />
      </PhoneFrame>
    );
  }

  if (view === "completed") {
    const existingReview = reviewQ.data;
    return (
      <PhoneFrame bg="bg-white" wide="narrow">
        {overview(t("bookingDetail.completedTitle"), justCreated)}
        <div className="flex-1 px-5 pt-4">
          <FirstLessonGuaranteeCard bookingId={real.id} />
          <CompletedBookingPaymentStatus bookingId={real.id} />
          <Card className="mt-4 p-4">
            {readFailed(reviewQ) ? (
              <QueryError compact onRetry={() => void reviewQ.refetch()} />
            ) : existingReview ? (
              <>
                <StarRatingInput className="mt-5" value={existingReview.rating} readOnly />
                {existingReview.comment && (
                  <p className="mt-4 rounded-2xl bg-surface-2 p-3 text-sm text-muted-foreground">
                    {existingReview.comment}
                  </p>
                )}
                <div className="mt-3 text-center text-xs font-semibold text-success">
                  {t("bookingDetail.reviewSubmitted")}
                </div>
              </>
            ) : (
              <>
                <StarRatingInput
                  className="mt-5"
                  label={t("bookingDetail.yourRating")}
                  value={rating}
                  onChange={setRating}
                />
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t("bookingDetail.reviewPlaceholder")}
                  className="mt-4 w-full resize-none rounded-2xl bg-surface-2 p-3 text-sm outline-none"
                />
                <PrimaryButton
                  className="mt-3 h-12 text-sm"
                  disabled={rating === 0 || submitReview.isPending}
                  onClick={() =>
                    submitReview.mutate(
                      {
                        bookingId: real.id,
                        providerId: provider.id,
                        rating,
                        comment,
                      },
                      { onError: (e) => toast.error(t(reviewErrorKey(e, "bookingDetail.reviewFailed"))) },
                    )
                  }
                >
                  {t("bookingDetail.submitReview")}
                </PrimaryButton>
              </>
            )}
            <button
              onClick={() =>
                toggleFav.mutate({
                  providerId: provider.id,
                  on: !(favIdsQ.data ?? []).includes(provider.id),
                })
              }
              className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-extrabold text-brand-text"
            >
              <Star className="h-4 w-4" />{" "}
              {(favIdsQ.data ?? []).includes(provider.id)
                ? t("bookingDetail.savedFavorite")
                : t("bookingDetail.saveFavorite")}
            </button>
          </Card>

          <SupportCasesCard
            tickets={supportTicketsQ.data ?? []}
            dispute={dispute}
            noShowReport={noShowReport}
            t={t}
          />
          <button
            onClick={() => setDialog("support")}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-muted-foreground"
          >
            <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />{" "}
            {t("bookingDetail.openSupportTicket")}
          </button>

          <div id="booking-chat">
            <BookingChatPanel bookingId={real.id} status={status} viewer="customer" />
          </div>
        </div>
        <div className="safe-bottom space-y-2 px-6 pt-4">
          <PrimaryButton
            disabled={submitReview.isPending}
            onClick={() => {
              const rebook = () =>
                nav({
                  to: "/book/$providerId",
                  params: { providerId: real.provider_id },
                  search: { serviceId: undefined, capabilityId: undefined, rebookFrom: real.id },
                });
              if (!existingReview && rating > 0) {
                submitReview.mutate(
                  { bookingId: real.id, providerId: provider.id, rating, comment },
                  {
                    onSuccess: rebook,
                    onError: (e) => toast.error(t(reviewErrorKey(e, "bookingDetail.reviewFailed"))),
                  },
                );
              } else rebook();
            }}
          >
            {t("bookingDetail.submitBookAgain")}
          </PrimaryButton>
        </div>

        <CaseDialog
          key={`support-completed-${dialog}`}
          open={dialog === "support"}
          successTicketNumber={supportTicket}
          title={t("bookingDetail.supportDialogTitle")}
          body={t("bookingDetail.supportDialogBody")}
          categoryOptions={SUPPORT_CATEGORIES.map((c) => ({
            value: c,
            label: t(`bookingDetail.supportCategories.${c}`),
          }))}
          categoryLabel={t("bookingDetail.categoryLabel")}
          subjectLabel={t("bookingDetail.subjectLabel")}
          subjectPlaceholder={t("bookingDetail.subjectPlaceholder")}
          descriptionLabel={t("bookingDetail.descriptionLabel")}
          descriptionPlaceholder={t("bookingDetail.supportDescriptionPlaceholder")}
          confirmLabel={t("bookingDetail.confirmAction")}
          cancelLabel={t("bookingDetail.keep")}
          pending={createTicket.isPending}
          onCancel={() => setDialog("")}
          onConfirm={({ category, subject, description }) =>
            submitSupport(category as TicketCategory, subject ?? "", description ?? "")
          }
        />
      </PhoneFrame>
    );
  }

  if (view === "tracking") {
    const headline =
      status === "arrived"
        ? t("bookingDetail.arrivedBody", { name: provider.name })
        : status === "arrival_confirmed"
          ? t("bookingDetail.arrivalConfirmedBody", { name: provider.name })
          : status === "in_progress"
            ? t("bookingDetail.inProgressBody", { name: provider.name })
            : status === "completion_requested"
              ? t("bookingDetail.completionRequestedBody", { name: provider.name })
              : t("bookingDetail.arrivingBody", { name: provider.name });

    return (
      <PhoneFrame bg="bg-white" wide="narrow">
        {overview(headline, justCreated)}
        <button
          type="button"
          onClick={() => setDialog("support")}
          className="focus-ring mx-5 mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-[1.25rem] border border-[var(--site-line)] bg-white px-4 text-pro-14 font-bold shadow-[var(--site-card-shadow)]"
        >
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          {t("bookingDetail.emergency")}
        </button>

        <div className="flex-1 px-5 pb-8 pt-5">
          <Card className="p-4">
            <BookingTimeline
              status={status ?? "on_the_way"}
              labelFor={(step) => t(`bookingDetail.timeline.${step}`)}
            />
          </Card>

          <CustomerPreparationNotesSection
            notes={preparationQ.data?.notes}
            providerServiceId={preparationQ.data?.id}
            className="mt-4"
          />

          {status === "on_the_way" || status === "arrived" ? (
            <button
              onClick={() => setDialog("cancel")}
              disabled={cancelBooking.isPending}
              className="mt-3 w-full rounded-full py-3 text-sm font-extrabold text-destructive disabled:opacity-50"
            >
              {t("bookingDetail.cancelWithFee")}
            </button>
          ) : (
            <p className="mt-3 rounded-2xl bg-surface-2 px-4 py-3 text-center text-xs font-semibold text-muted-foreground">
              {t("bookingDetail.cancelNoLongerAvailable")}
            </p>
          )}

          {status === "on_the_way" && !noShowReport && (
            <button
              onClick={() => setDialog("no_show")}
              disabled={reportNoShowMut.isPending}
              className="mt-4 w-full rounded-full py-3 text-sm font-extrabold text-brand-text disabled:opacity-50"
            >
              {t("bookingDetail.reportNoShow")}
            </button>
          )}

          {status === "arrived" && (
            <div className="mt-4 space-y-2">
              <PrimaryButton
                onClick={() => setDialog("confirmArrival")}
                disabled={updateStatus.isPending}
              >
                {t("bookingDetail.confirmArrival")}
              </PrimaryButton>
              {!noShowReport && (
                <button
                  onClick={() => setDialog("no_show")}
                  disabled={reportNoShowMut.isPending}
                  className="min-h-11 w-full py-2 text-xs font-extrabold text-brand-text disabled:opacity-50"
                >
                  {t("bookingDetail.reportNoShow")}
                </button>
              )}
            </div>
          )}

          {status === "arrival_confirmed" && (
            <div className="mt-4 rounded-2xl bg-surface-2 py-3 text-center text-sm font-semibold text-muted-foreground">
              {t("bookingDetail.arrivalConfirmedBody", { name: provider.name })}
            </div>
          )}

          {status === "completion_requested" && (
            <div className="mt-4 space-y-2">
              {real.completion_requested_at && expirySettings.data ? (
                <p className="rounded-2xl bg-surface-2 px-4 py-3 text-center text-sm font-semibold text-muted-foreground">
                  {t("bookingDetail.autoCompleteHint", {
                    time: formatDateTime(
                      autoCompleteClosesAt(real.completion_requested_at, expirySettings.data),
                      locale,
                    ),
                  })}
                </p>
              ) : null}
              <PrimaryButton
                onClick={() => setDialog("confirmCompletion")}
                disabled={updateStatus.isPending}
              >
                {t("bookingDetail.confirmCompletion")}
              </PrimaryButton>
            </div>
          )}

          {DISPUTE_ELIGIBLE_STATUSES.includes(status ?? "") && !dispute && (
            <button
              onClick={() => setDialog("dispute")}
              disabled={openDispute.isPending}
              className="mt-2 min-h-11 w-full py-2 text-xs font-extrabold text-brand-text disabled:opacity-50"
            >
              {t("bookingDetail.disputeCompletion")}
            </button>
          )}
          <button
            onClick={() => setDialog("support")}
            className="mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-muted-foreground"
          >
            <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />{" "}
            {t("bookingDetail.openSupportTicket")}
          </button>

          <SupportCasesCard
            tickets={supportTicketsQ.data ?? []}
            dispute={dispute}
            noShowReport={noShowReport}
            t={t}
          />

          <div id="booking-chat">
            <BookingChatPanel bookingId={real.id} status={status} viewer="customer" />
          </div>
        </div>

        {cancelDialog}
        <CaseDialog
          key={`no-show-${dialog}`}
          open={dialog === "no_show"}
          title={t("bookingDetail.noShowReasonTitle")}
          body={t("bookingDetail.noShowIrreversible")}
          reasonLabel={t("bookingDetail.reasonLabel")}
          reasonPlaceholder={t("bookingDetail.noShowReasonPlaceholder")}
          showEvidence
          evidenceLabel={t("bookingDetail.attachEvidence")}
          confirmLabel={t("bookingDetail.confirmAction")}
          cancelLabel={t("bookingDetail.keep")}
          pending={reportNoShowMut.isPending}
          onCancel={() => setDialog("")}
          onConfirm={({ reason, evidenceFile }) => submitNoShow(reason, evidenceFile)}
        />
        <ReasonDialog
          key={`confirm-arrival-${dialog}`}
          open={dialog === "confirmArrival"}
          title={t("bookingDetail.confirmArrivalTitle")}
          body={t("bookingDetail.confirmArrivalBody")}
          confirmLabel={t("bookingDetail.confirmAction")}
          cancelLabel={t("bookingDetail.keep")}
          requireReason={false}
          confirmVariant="coral"
          pending={updateStatus.isPending}
          onCancel={() => setDialog("")}
          onConfirm={() => run("in_progress", undefined, () => setDialog(""))}
        />
        <ReasonDialog
          key={`confirm-completion-${dialog}`}
          open={dialog === "confirmCompletion"}
          title={t("bookingDetail.completionRequestedTitle")}
          body={t("bookingDetail.completionRequestedBody", { name: provider.name })}
          confirmLabel={t("bookingDetail.confirmCompletion")}
          cancelLabel={t("bookingDetail.keep")}
          requireReason={false}
          confirmVariant="coral"
          pending={updateStatus.isPending}
          onCancel={() => setDialog("")}
          onConfirm={() => run("completed", undefined, () => setDialog(""))}
        />
        <CaseDialog
          key={`dispute-${dialog}`}
          open={dialog === "dispute"}
          title={t("bookingDetail.disputeReasonTitle")}
          body={t("bookingDetail.disputeIrreversible")}
          reasonLabel={t("bookingDetail.reasonLabel")}
          reasonPlaceholder={t("bookingDetail.disputeReasonPlaceholder")}
          descriptionLabel={t("bookingDetail.descriptionLabel")}
          descriptionPlaceholder={t("bookingDetail.disputeDescriptionPlaceholder")}
          showEvidence
          evidenceLabel={t("bookingDetail.attachEvidence")}
          confirmLabel={t("bookingDetail.confirmAction")}
          cancelLabel={t("bookingDetail.keep")}
          pending={openDispute.isPending}
          onCancel={() => setDialog("")}
          onConfirm={({ reason, description, evidenceFile }) =>
            submitDispute(reason, description ?? "", evidenceFile)
          }
        />
        <CaseDialog
          key={`support-${dialog}`}
          open={dialog === "support"}
          successTicketNumber={supportTicket}
          title={t("bookingDetail.supportDialogTitle")}
          body={t("bookingDetail.supportDialogBody")}
          categoryOptions={SUPPORT_CATEGORIES.map((c) => ({
            value: c,
            label: t(`bookingDetail.supportCategories.${c}`),
          }))}
          categoryLabel={t("bookingDetail.categoryLabel")}
          subjectLabel={t("bookingDetail.subjectLabel")}
          subjectPlaceholder={t("bookingDetail.subjectPlaceholder")}
          descriptionLabel={t("bookingDetail.descriptionLabel")}
          descriptionPlaceholder={t("bookingDetail.supportDescriptionPlaceholder")}
          confirmLabel={t("bookingDetail.confirmAction")}
          cancelLabel={t("bookingDetail.keep")}
          pending={createTicket.isPending}
          onCancel={() => setDialog("")}
          onConfirm={({ category, subject, description }) =>
            submitSupport(category as TicketCategory, subject ?? "", description ?? "")
          }
        />
      </PhoneFrame>
    );
  }

  // view === "upcoming" (pending / confirmed) — nothing to track yet.
  const cancellable = status === "pending" || status === "confirmed";
  const isOnlineBooking = String((real as { service_mode?: string }).service_mode) === "online";
  const paymentLine = upcomingPaymentLine(upcomingPayment.data ?? null, (n) => formatEGP(n));
  const policyLine = policyModesQ.data
    ? upcomingPolicyLine(policyModesQ.data[isOnlineBooking ? "online" : "in_person"], (n) =>
        formatEGP(n),
      )
    : null;

  return (
    <PhoneFrame bg="bg-white" wide="narrow">
      {overview(
        t(upcomingHeadlineKey(status, upcomingPayment.data ?? null)),
        justCreated,
      )}
      <div className="flex-1 px-5 pt-4">
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Action
            icon={<Download className="h-4 w-4" />}
            label={t("bookingDetail.receipt")}
            onClick={() =>
              downloadReceipt(t, {
                id: booking.id,
                provider: provider.name,
                service: booking.service,
                date: booking.date,
                time: booking.time,
                duration: booking.duration,
                address: booking.address,
                total: booking.total,
              })
            }
          />
          <Action
            icon={<Calendar className="h-4 w-4" />}
            label={t("bookingDetail.addCalendar")}
            onClick={() =>
              downloadIcs({
                id: booking.id,
                title: t("bookingFiles.calendarTitle", { service: booking.service }),
                description: t("bookingFiles.calendarProvider", { value: provider.name }),
                location: booking.address,
                start: startAt,
                end: endAt,
              })
            }
          />
          <Action
            icon={<HelpCircle className="h-4 w-4" />}
            label={t("bookingDetail.support")}
            onClick={() => nav({ to: "/help" })}
          />
        </div>

        <CustomerPreparationNotesSection
          notes={preparationQ.data?.notes}
          providerServiceId={preparationQ.data?.id}
          className="mt-4"
        />

        {isElderCareBooking ? (
          <div className="mt-4 space-y-3">
            {bookingCareType === "companion" ? <CompanionCareNotice /> : null}
            <ElderCareDetailsCard
              details={(real as { elder_care_details?: unknown }).elder_care_details}
              caregiverGenderPreference={
                (real as { caregiver_gender_preference?: string | null })
                  .caregiver_gender_preference
              }
              elder={elderEmbedFromBooking(real as { elder?: unknown })}
              status={status ?? "pending"}
              bookingNotes={real.notes}
            />
          </div>
        ) : null}

        <div className="mt-4">
          <PaymentBlock
            bookingId={real.id}
            viewer="customer"
            bookingStatus={status}
            authoritativePriceTotal={real.price_total != null ? Number(real.price_total) : null}
            pendingPaymentSelection={pendingPaymentSelection}
            paymobReturn={paymobReturn}
            autoStartPaymobCheckout={paymobCheckout}
            serviceMode={(real as { service_mode?: string }).service_mode}
          />
        </div>

        <div className="[&_button]:min-h-11 [&_input]:min-h-11 [&_summary]:min-h-11">
          <RescheduleSection
            bookingId={real.id}
            viewer="customer"
            customerId={real.customer_id}
            status={status!}
            currentStart={real.start_at}
            currentEnd={real.end_at}
            providerId={real.provider_id}
            serviceId={real.service_id}
            addressId={(real as { address_id?: string | null }).address_id ?? null}
            serviceMode={(real as { service_mode?: string | null }).service_mode ?? null}
            service={(real as { service?: import("@/lib/pricing/servicePackages").PackageService | null }).service ?? null}
          />
        </div>

        <div id="booking-chat">
          <BookingChatPanel bookingId={real.id} status={status} viewer="customer" />
        </div>

        <SupportCasesCard
          tickets={supportTicketsQ.data ?? []}
          dispute={dispute}
          noShowReport={noShowReport}
          t={t}
        />
        <button
          onClick={() => setDialog("support")}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-muted-foreground"
        >
          <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />{" "}
          {t("bookingDetail.openSupportTicket")}
        </button>

        <Card className="mt-4 p-5">
          <div className="mb-3 text-pro-12 font-extrabold uppercase tracking-wider text-muted-foreground">
            {t("bookingDetail.whatsNext")}
          </div>
          <ol className="space-y-3">
            <NextStep
              icon={<Bell className="h-4 w-4" />}
              title={t("bookingDetail.nextRemindTitle")}
              body={t("bookingDetail.nextRemindBody")}
            />
            <NextStep
              icon={<UserCheck className="h-4 w-4" />}
              title={
                isOnlineBooking
                  ? t("bookingDetail.nextJoinTitle", { name: provider.name.split(" ")[0] })
                  : t("bookingDetail.nextArriveTitle", { name: provider.name.split(" ")[0] })
              }
              body={
                isOnlineBooking
                  ? t("bookingDetail.nextJoinBody")
                  : t("bookingDetail.nextArriveBody")
              }
            />
            {paymentLine ? (
              <NextStep
                icon={<Check className="h-4 w-4" />}
                title={t(paymentLine.key, paymentLine.params)}
                body={t("bookingDetail.paymentLineBody")}
              />
            ) : null}
          </ol>
        </Card>

        <div className="mt-4 flex items-start gap-3 rounded-3xl bg-mint/25 p-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-surface text-success shadow-soft">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold">{t("bookingDetail.guaranteeTitle")}</div>
            {policyLine ? (
              <p className="text-pro-12 leading-relaxed text-muted-foreground">
                {t(policyLine.key, policyLine.params)}
              </p>
            ) : null}
            <p className="text-pro-12 leading-relaxed text-muted-foreground">
              {t("bookingDetail.guaranteeSupport")}
            </p>
          </div>
        </div>
      </div>

      <div className="safe-bottom space-y-2 px-6 pt-4">
        <div className="rounded-2xl bg-surface-2 py-3 text-center text-sm font-semibold text-muted-foreground">
          {t("bookingDetail.waitingForProvider")}
        </div>
        {cancellable && (
          <button
            onClick={() => setDialog("cancel")}
            disabled={cancelBooking.isPending}
            className="w-full py-3 text-center text-sm font-semibold text-destructive disabled:opacity-50"
          >
            {t("bookingDetail.cancel")}
          </button>
        )}
        <Link
          to={"/home"}
          className="block py-3 text-center text-sm font-semibold text-muted-foreground"
        >
          {t("bookingDetail.backHome")}
        </Link>
      </div>

      {cancelDialog}

      <CaseDialog
        key={`support-upcoming-${dialog}`}
        open={dialog === "support"}
        successTicketNumber={supportTicket}
        title={t("bookingDetail.supportDialogTitle")}
        body={t("bookingDetail.supportDialogBody")}
        categoryOptions={SUPPORT_CATEGORIES.map((c) => ({
          value: c,
          label: t(`bookingDetail.supportCategories.${c}`),
        }))}
        categoryLabel={t("bookingDetail.categoryLabel")}
        subjectLabel={t("bookingDetail.subjectLabel")}
        subjectPlaceholder={t("bookingDetail.subjectPlaceholder")}
        descriptionLabel={t("bookingDetail.descriptionLabel")}
        descriptionPlaceholder={t("bookingDetail.supportDescriptionPlaceholder")}
        confirmLabel={t("bookingDetail.confirmAction")}
        cancelLabel={t("bookingDetail.keep")}
        pending={createTicket.isPending}
        onCancel={() => setDialog("")}
        onConfirm={({ category, subject, description }) =>
          submitSupport(category as TicketCategory, subject ?? "", description ?? "")
        }
      />
      <PushEnablePrompt
        open={pushPromptOpen}
        audience="customer"
        onOpenChange={setPushPromptOpen}
      />
    </PhoneFrame>
  );
}

function Line({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand-text">
        {icon}
      </div>
      <span className="pt-1.5 font-medium">{label}</span>
    </div>
  );
}

function Action({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button onClick={onClick} className={`focus-ring p-3 text-center active:scale-95 ${v5Card}`}>
      <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-brand/8 text-brand-text">
        {icon}
      </div>
      <div className="mt-1.5 text-pro-12 font-extrabold">{label}</div>
    </button>
  );
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadReceipt(
  t: (key: string, opts?: Record<string, unknown>) => string,
  b: {
    id: string;
    provider: string;
    service: string;
    date: string;
    time: string;
    duration: string;
    address: string;
    total: string | number;
  },
) {
  const lines = [
    t("bookingFiles.receiptTitle"),
    "========================",
    t("bookingFiles.bookingId", { id: b.id }),
    t("bookingFiles.service", { value: b.service }),
    t("bookingFiles.provider", { value: b.provider }),
    t("bookingFiles.date", { value: b.date }),
    t("bookingFiles.time", { time: b.time, duration: b.duration }),
    t("bookingFiles.address", { value: b.address }),
    t("bookingFiles.total", { value: b.total }),
    "",
    t("bookingFiles.thanks"),
  ].join("\n");
  triggerDownload(`famy-receipt-${b.id}.txt`, lines, "text/plain;charset=utf-8");
}

function fmtIcsDate(d: Date) {
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function downloadIcs(b: {
  id: string;
  title: string;
  description: string;
  location: string;
  start: Date | null;
  end: Date | null;
}) {
  const start = b.start ?? new Date();
  const end = b.end ?? new Date(start.getTime() + 60 * 60 * 1000);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Famy//Booking//EN",
    "BEGIN:VEVENT",
    `UID:${b.id}@famy.app`,
    `DTSTAMP:${fmtIcsDate(new Date())}`,
    `DTSTART:${fmtIcsDate(start)}`,
    `DTEND:${fmtIcsDate(end)}`,
    `SUMMARY:${b.title}`,
    `DESCRIPTION:${b.description}`,
    `LOCATION:${b.location}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  triggerDownload(`famy-booking-${b.id}.ics`, ics, "text/calendar;charset=utf-8");
}

function NextStep({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <li className="flex items-start gap-3">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/8 text-brand-text">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-bold">{title}</div>
        <div className="text-pro-12 text-muted-foreground">{body}</div>
      </div>
    </li>
  );
}

