import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Calendar, Loader2 } from "lucide-react";
import { OnlineLessonProgress } from "@/components/online/OnlineLessonProgress";
import { OnlineWebLessonQuietActions } from "@/components/online/OnlineWebLessonDetailActions";
import { onlineWebLessonActionIcons } from "@/components/online/onlineWebLessonActionIcons";
import {
  onlineLessonCancelActionVisible,
  onlineLessonCancelHintKey,
  onlineLessonChatAvailable,
  onlineLessonDetailHeadlineKey,
  onlineLessonDetailNextLine,
  onlineLessonIssueReportAvailable,
  onlineLessonJourneyForBooking,
  onlineLessonMainAction,
} from "@/lib/online/onlineLessonDetailPresentation";
import { PrimaryButton, CancelBookingDialog } from "@/components/famio/ui";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { OnlineWebLessonPaymentPanel } from "@/components/online/OnlineWebLessonPaymentPanel";
import { useBooking, useBookingReview, useRescheduleRequests } from "@/lib/db/queries";
import { useBookingParty, type BookingParty } from "@/lib/db/booking-parties";
import { BookingChatPanel } from "@/components/famio/BookingChatPanel";
import { OnlineLessonRatingCard } from "@/components/online/OnlineLessonRatingCard";
import { isLessonId } from "@/lib/online/lessonId";
import { toUIProvider } from "@/lib/db/adapters";
import { useBookingCancellation, useCancelBooking } from "@/lib/db/cancellation-queries";
import { bookingTeachingSummary } from "@/lib/tutoring/bookingTeachingSummary";
import { cancelDialogCopy, cancelSuccessCopy } from "@/lib/online/onlineLessonCancelCopy";
import { ONLINE_WEB_ROUTE_IDS, onlineWebStudentProgressPath } from "@/lib/web/onlineWebSurface";
import { assertWebOnlineBookingRow } from "@/lib/web/webOnlineDataBoundary";
import { bookingAmountDue } from "@/lib/payments/amountDue";
import {
  authorizeSessionJoin,
  paymentCapturedForJoin,
  sessionJoinWindow,
} from "@/lib/livekit/sessionAccess";
import { formatDate, formatTime, formatLocale, formatEGP, formatNumber } from "@/lib/format";
import { ONLINE_WEB_TIME_ZONE } from "@/lib/online/onlineWebCairoTime";
import {
  onlineLessonDetailGuidance,
  onlineLessonPaymobReturnState,
  providerCancelCopyKeys,
} from "@/lib/online/onlineLessonDetailUx";
import { useOnlinePaymentDeadlineSettings } from "@/lib/online/useOnlinePaymentDeadlineSettings";
import { currentLang } from "@/lib/i18n";
import { ICON_STROKE } from "@/lib/icons/constants";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { useBookingPayment, useLatestRejectedReceiptAt } from "@/lib/db/payment-queries";
import { moneyHeld } from "@/lib/payments/refundOwed";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { usePaymobReturnPaymentPoll } from "@/hooks/usePaymobReturnPaymentPoll";
import { useNowTick } from "@/hooks/useNowTick";
import { onlineLessonCancelledCard } from "@/lib/online/onlineLessonCancelledCard";
import { v5Card } from "@/lib/web/v5Classes";
import { OnlineProviderBookingSummary } from "@/components/online/OnlineProviderBookingSummary";
import type { OnlineProviderBookingSummaryRow } from "@/components/online/OnlineProviderBookingSummary";
import { OnlineWebLessonIssueReport } from "@/components/online/OnlineWebLessonIssueReport";
import { FirstLessonGuaranteeCard } from "@/components/booking/FirstLessonGuarantee";
import { LessonReportSection } from "@/components/lessonReports/LessonReportSection";
import { useLessonReport } from "@/lib/db/lesson-report-queries";
import { BookingRequestActions } from "@/components/provider/BookingRequestActions";
import { OnlineWebPushOffer } from "@/components/online/OnlineWebPushOffer";
import { useOnlineCancellationPolicySummary } from "@/lib/online/useOnlineCancellationPolicy";
import { useBookingCancellationFee, useBookingExpirySettings } from "@/lib/db/settings-queries";
import { cancelFeeState } from "@/lib/booking/cancelConfirm";
import { canPayBookingNow } from "@/lib/booking/canPayNow";
import { RescheduleSection } from "@/components/famio/RescheduleSection";
import { ProviderRescheduleSection } from "@/components/provider/ProviderRescheduleSection";
import { useOnlineLessonModificationClosedState } from "@/lib/online/useOnlineLessonModificationClosed";
import { rpcErrorKey } from "@/lib/rpcErrorMessage";

export const Route = createFileRoute("/online/lessons/$bookingId/")({
  component: OnlineLessonDetail,
});

function OnlineLessonDetail() {
  const { bookingId } = Route.useParams();
  if (!isLessonId(bookingId)) return <LessonNotFound />;
  return <OnlineLessonDetailInner bookingId={bookingId} />;
}

function LessonNotFound() {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 py-6" role="alert">
      <h1 className="text-pro-20 font-extrabold">{t("onlineWeb.lessonDetail.notFoundTitle")}</h1>
      <p className="text-pro-14 text-muted-foreground">
        {t("onlineWeb.lessonDetail.notFoundBody")}
      </p>
      <Link
        to="/online/lessons"
        className="focus-ring inline-block text-pro-14 font-bold text-brand-text"
      >
        {t("onlineWeb.lessonDetail.backToLessons")}
      </Link>
    </div>
  );
}

function OnlineLessonDetailInner({ bookingId }: { bookingId: string }) {
  const { paymob_return, paymob_failed } = Route.useSearch();
  const { t } = useTranslation();
  const bookingQ = useBooking(bookingId);
  const userQ = useQuery({
    queryKey: ["online-lesson-user"],
    queryFn: async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;
      return data.user?.id ?? null;
    },
  });
  const userId = userQ.data;
  const providerProfileId = bookingQ.data
    ? String((bookingQ.data as { provider_profile_id?: string | null }).provider_profile_id ?? "")
    : "";
  const isProviderViewer = !!userId && userId === providerProfileId;
  // `profiles` is readable only by its owner, so the booking's customer join is empty for
  // the tutor; the name comes from the same party lookup as the other provider pages.
  const customerPartyQ = useBookingParty(isProviderViewer ? bookingId : null);
  const paymentQ = useBookingPayment(bookingId, { providerSafe: isProviderViewer });
  // Customers read their own rejected receipt; tutors get it from provider_booking_payment.
  const customerRejectedReceiptQ = useLatestRejectedReceiptAt(bookingId, {
    enabled: !!userId && !isProviderViewer,
  });
  const receiptRejectedAt = isProviderViewer
    ? ((paymentQ.data as { receipt_rejected_at?: string | null } | null | undefined)
        ?.receipt_rejected_at ?? null)
    : (customerRejectedReceiptQ.data ?? null);
  const cancel = useCancelBooking();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [respondedToRequest, setRespondedToRequest] = useState(false);
  const [providerDeclineOpen, setProviderDeclineOpen] = useState(false);
  const cancelPolicyQ = useOnlineCancellationPolicySummary();
  const expirySettingsQ = useBookingExpirySettings();
  const cancelFeeQ = useBookingCancellationFee(
    bookingId,
    cancelOpen ||
      (!!userId &&
        userId === String(bookingQ.data?.customer_id ?? "") &&
        ["pending", "confirmed"].includes(String(bookingQ.data?.status ?? ""))),
  );
  const modificationClosed = useOnlineLessonModificationClosedState({
    bookingId,
    serviceMode: bookingQ.data?.service_mode ?? "online",
    status: bookingQ.data ? String(bookingQ.data.status) : "",
    startAt: bookingQ.data ? String(bookingQ.data.start_at) : "",
    enabled: !!bookingQ.data,
  });
  const cancellationQ = useBookingCancellation(
    bookingQ.data && String(bookingQ.data.status) === "cancelled" ? bookingId : undefined,
  );
  const rescheduleReqQ = useRescheduleRequests(
    bookingQ.data && !["cancelled", "completed"].includes(String(bookingQ.data.status))
      ? bookingId
      : undefined,
  );
  const reviewQ = useBookingReview(
    bookingQ.data &&
      String(bookingQ.data.status) === "completed" &&
      userQ.data === String(bookingQ.data.customer_id)
      ? bookingId
      : undefined,
  );
  const lessonReportQ = useLessonReport(
    bookingId,
    !!bookingQ.data && String(bookingQ.data.status) === "completed" && isProviderViewer,
  );
  const lang = currentLang();
  const locale = formatLocale(lang);

  const deadlineSettings = useOnlinePaymentDeadlineSettings();
  useEffect(() => {
    const openFromHash = () => {
      const hash = window.location.hash;
      if (hash === "#chat") setChatOpen(true);
      if (hash === "#lesson-report") setReportOpen(true);
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);

  const { polling: paymobPolling } = usePaymobReturnPaymentPoll(
    paymob_return,
    paymentQ.refetch,
    paymentCapturedForJoin(paymentQ.data) || paymob_failed === "1",
  );
  // Join eligibility is computed from the clock at render; tick so the Join button appears when the window opens.
  useNowTick(30_000);
  // Keep both sides current without a reload: the student waits for the tutor to
  // confirm (booking status), the tutor waits for the student to pay (payment
  // capture). Poll every 15s only while one of those is still outstanding.
  const bookingStatus = bookingQ.data ? String(bookingQ.data.status) : null;
  const awaitingCapture = !paymentCapturedForJoin(paymentQ.data);
  const refetchBooking = bookingQ.refetch;
  const refetchPayment = paymentQ.refetch;
  useEffect(() => {
    const waitingConfirm = bookingStatus === "pending";
    const waitingPayment = bookingStatus === "confirmed" && awaitingCapture;
    if (!waitingConfirm && !waitingPayment) return;
    const id = setInterval(() => {
      void refetchBooking();
      void refetchPayment();
    }, 15_000);
    return () => clearInterval(id);
  }, [bookingStatus, awaitingCapture, refetchBooking, refetchPayment]);

  if (bookingQ.isLoading) {
    return <p className="text-pro-14 text-muted-foreground">{t("common.loading")}</p>;
  }
  // Without knowing who is looking, the page cannot pick the customer's or the tutor's side.
  const viewerUnknown = !userQ.isLoading && !userId;
  if (readFailed(bookingQ) || viewerUnknown) {
    return (
      <div className="space-y-3">
        <p className="text-pro-14 text-brand-text">{t("onlineWeb.lessonDetail.loadError")}</p>
        <PrimaryButton
          className="h-10"
          onClick={() => {
            if (readFailed(bookingQ)) void bookingQ.refetch();
            if (viewerUnknown) void userQ.refetch();
          }}
        >
          {t("common.tryAgain")}
        </PrimaryButton>
      </div>
    );
  }
  const booking = bookingQ.data;
  if (!booking) {
    return <LessonNotFound />;
  }

  const boundary = assertWebOnlineBookingRow(booking);
  if (!boundary.ok) {
    // At-home bookings have their own page on the website (customer or provider). Which one
    // depends on who is signed in, so wait for that.
    if (userQ.isLoading) {
      return <p className="text-pro-14 text-muted-foreground">{t("common.loading")}</p>;
    }
    const homeTarget =
      userId === String(booking.customer_id)
        ? `/booking/${booking.id}`
        : `/pro/booking/${booking.id}`;
    return <Navigate to={homeTarget as never} replace />;
  }

  const isCustomer = userId === String(booking.customer_id);
  const isProvider = isProviderViewer;
  if (userId && !isCustomer && !isProvider) {
    return <p className="text-pro-14 text-muted-foreground">{t("common.pageNotFound")}</p>;
  }

  const providerRow = booking.provider as Record<string, unknown> | null | undefined;
  const provider = providerRow ? toUIProvider(providerRow) : null;
  const startAt = new Date(String(booking.start_at));
  const endAt = new Date(String(booking.end_at));
  const totalDue = bookingAmountDue(booking);
  const paid = moneyHeld({
    paymentStatus: paymentQ.data?.status,
    methodType: paymentQ.data?.payment_method_type,
    proofPath: isProvider
      ? paymentQ.data && "has_proof" in paymentQ.data && paymentQ.data.has_proof
        ? "1"
        : null
      : paymentQ.data && "proof_path" in paymentQ.data
        ? paymentQ.data.proof_path
        : null,
  });

  // Joining needs a captured payment (server rule); a receipt in review only holds money.
  const captured = paymentCapturedForJoin(paymentQ.data);

  const joinAuth =
    userQ.data && booking
      ? authorizeSessionJoin(
          {
            id: booking.id,
            service_mode: String(booking.service_mode),
            status: String(booking.status),
            customer_id: String(booking.customer_id),
            provider_id: String(booking.provider_id),
            provider_profile_id: String(
              (booking as { provider_profile_id?: string | null }).provider_profile_id ?? "",
            ),
            start_at: String(booking.start_at),
            end_at: String(booking.end_at),
            payment_captured: captured,
          },
          userQ.data,
        )
      : { ok: false as const, code: "not_participant" };

  const joinWindow = sessionJoinWindow(startAt, endAt);
  const backTo = isProvider ? ONLINE_WEB_ROUTE_IDS.providerLessons : ONLINE_WEB_ROUTE_IDS.lessons;
  const cancelPolicyBody = cancelPolicyQ.summary;
  const cancelFee = cancelFeeQ.data;
  const isPendingRequest = String(booking.status) === "pending";
  const cancelDialog = cancelDialogCopy({
    pending: isPendingRequest,
    fee: cancelFee ?? null,
    policySummary: cancelPolicyBody,
    formatAmount: (n) => formatEGP(n, undefined, lang),
    t,
  });
  const journeyIndex = onlineLessonJourneyForBooking({
    status: String(booking.status),
    paymentCaptured: captured,
    startAt: String(booking.start_at),
    endAt: String(booking.end_at),
  });
  const serviceRow = booking.service as { name_ar?: string; name_en?: string } | null | undefined;
  const serviceLabel =
    lang === "ar"
      ? serviceRow?.name_ar || serviceRow?.name_en || ""
      : serviceRow?.name_en || serviceRow?.name_ar || "";
  const durationMin = Math.round((endAt.getTime() - startAt.getTime()) / 60_000);
  // bookings has no confirmed_at: the tutor's accept stamps status_changed_at, and
  // expire_unpaid_confirmed_bookings() counts from it (falling back to created_at).
  const confirmedAt =
    String(booking.status) === "confirmed"
      ? ((booking as { status_changed_at?: string | null }).status_changed_at ??
        String(booking.created_at))
      : null;
  const guidance = onlineLessonDetailGuidance({
    status: String(booking.status),
    viewer: isProvider ? "provider" : "customer",
    paymentCaptured: captured,
    paidHeld: paid,
    confirmedAt,
    deadlineSettings,
    receiptRejectedAt,
    startAt,
    endAt,
    locale,
  });
  const paymobState = onlineLessonPaymobReturnState({
    paymobReturn: paymob_return === "1",
    paymobSuccess: paymob_failed === "1" ? false : undefined,
    status: String(booking.status),
    paymentCaptured: captured,
    paymentLoading: paymentQ.isLoading,
    polling: paymobPolling,
  });
  const viewer = isProvider ? "provider" : "customer";
  const headlineKey = onlineLessonDetailHeadlineKey({
    status: String(booking.status),
    viewer,
    paymentCaptured: captured,
    paidHeld: paid,
    journeyIndex,
  });
  const cancelledCard = onlineLessonCancelledCard({
    cancellation: cancellationQ.data ?? null,
    cancellationLoading:
      String(booking.status) === "cancelled" &&
      (cancellationQ.isLoading || cancellationQ.isFetching),
    cancellationFailed:
      String(booking.status) === "cancelled" &&
      !cancellationQ.isLoading &&
      !cancellationQ.isFetching &&
      (cancellationQ.isError || !cancellationQ.data),
    isProviderView: isProvider,
    payment: paymentQ.data ?? null,
    bookingStatus: String(booking.status),
    bookingTotal: totalDue,
    formatAmount: (n) => formatEGP(n, undefined, lang),
    t,
  });
  const providerReportPending =
    isProvider &&
    String(booking.status) === "completed" &&
    lessonReportQ.isSuccess &&
    Boolean(lessonReportQ.data?.eligible && lessonReportQ.data.can_write && !lessonReportQ.data.report);
  const nextLine = onlineLessonDetailNextLine({
    status: String(booking.status),
    viewer,
    createdAt: String(booking.created_at),
    startAt,
    endAt,
    paymentCaptured: captured,
    paidHeld: paid,
    confirmedAt,
    expirySettings: expirySettingsQ.data,
    guidance,
    locale,
    hasReview: Boolean(reviewQ.data),
    providerReportPending,
    t,
  });
  const mainAction = onlineLessonMainAction({
    viewer,
    status: String(booking.status),
    paymentCaptured: captured,
    paidHeld: paid,
    paymobReturn: paymob_return === "1",
    paymobFailed: paymob_failed === "1" ? true : undefined,
    paymentLoading: paymentQ.isLoading,
    paymobPolling,
    startAt,
    endAt,
    joinAuthOk: joinAuth.ok,
  });
  const cancelActionVisible =
    onlineLessonCancelActionVisible({
      viewer,
      status: String(booking.status),
    }) && !modificationClosed.closed;
  const cancelFeeReady =
    cancelFeeQ.isSuccess && !cancelFeeQ.isLoading && !cancelFeeQ.isError;
  const cancelHintKey =
    isCustomer && cancelActionVisible
      ? onlineLessonCancelHintKey({
          pending: isPendingRequest,
          fee: cancelFeeQ.data ?? null,
          feeReady: cancelFeeReady,
        })
      : null;
  const chatAvailable = onlineLessonChatAvailable(String(booking.status));
  const reportAvailable = onlineLessonIssueReportAvailable(
    String(booking.start_at),
    String(booking.end_at),
  );
  const showReschedule =
    (isCustomer || isProvider) && !["cancelled", "completed"].includes(String(booking.status));
  const openRescheduleRequest = (rescheduleReqQ.data ?? []).find(
    (row: { status?: string }) => row.status === "pending",
  );
  const showInboundReschedule = showReschedule && Boolean(openRescheduleRequest);
  const showOutboundReschedule = showReschedule && rescheduleOpen && !openRescheduleRequest;

  const openChatFromList = () => {
    setChatOpen(true);
    const hash = "#chat";
    if (window.location.hash !== hash) {
      const url = `${window.location.pathname}${window.location.search}${hash}`;
      window.history.replaceState(null, "", url);
    }
  };
  const openReportFromList = () => {
    setReportOpen(true);
    if (window.location.hash !== "#lesson-report") {
      window.location.hash = "lesson-report";
    } else {
      requestAnimationFrame(() =>
        document.getElementById("lesson-report")?.scrollIntoView({ behavior: "smooth" }),
      );
    }
  };

  const rescheduleProps = {
    bookingId,
    customerId: String(booking.customer_id),
    status: String(booking.status),
    currentStart: String(booking.start_at),
    currentEnd: String(booking.end_at),
    providerId: booking.provider_id ? String(booking.provider_id) : null,
    serviceId: booking.service_id ? String(booking.service_id) : null,
    serviceMode: "online" as const,
    service:
      (booking.service as import("@/lib/pricing/servicePackages").PackageService | null | undefined) ??
      null,
    onlineModificationClosed: modificationClosed.closed,
  };

  return (
    <div className="space-y-6">
      <Link to={backTo} className="text-pro-14 font-bold text-brand-text">
        {t("common.back")}
      </Link>

      <LessonCard
        headlineKey={headlineKey}
        cancelledCard={cancelledCard}
        nextLine={nextLine}
        journeyIndex={journeyIndex}
        provider={provider}
        customer={customerPartyQ.party}
        customerLoading={customerPartyQ.isLoading}
        onRetryCustomer={
          isProvider && readFailed(customerPartyQ) ? () => void customerPartyQ.refetch() : undefined
        }
        isProviderView={isProvider}
        booking={booking}
        locale={locale}
        startAt={startAt}
        endAt={endAt}
        serviceLabel={serviceLabel}
        durationMin={durationMin}
        totalDue={totalDue}
        lang={lang}
        t={t}
        onRetryCancelledDetails={
          cancelledCard?.detailsMissing ? () => void cancellationQ.refetch() : undefined
        }
      />

      {paymobState === "checking" ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-2xl bg-muted/60 p-4 text-pro-14 font-bold text-foreground"
          data-testid="online-lesson-paymob-checking"
        >
          <Loader2 className="h-4 w-4 animate-spin text-brand-text" aria-hidden />
          {t("onlineWeb.lessonDetail.paymobChecking")}
        </p>
      ) : paymobState === "failed" ? (
        <p className="text-pro-14 font-bold text-brand-text">
          {t("onlineWeb.lessonDetail.paymobFailed")}
        </p>
      ) : null}

      {readFailed(paymentQ) ? (
        <div className="space-y-2">
          <p className="text-pro-14 text-brand-text">
            {t("onlineWeb.lessonDetail.paymentLoadError")}
          </p>
          <button
            type="button"
            className="text-pro-13 font-bold text-brand-text underline"
            onClick={() => void paymentQ.refetch()}
          >
            {t("common.tryAgain")}
          </button>
        </div>
      ) : null}

      {mainAction === "accept" ? (
        <BookingRequestActions
          id={bookingId}
          hideDeclineButton
          declineOpen={providerDeclineOpen}
          onDeclineOpenChange={setProviderDeclineOpen}
          onResponded={() => setRespondedToRequest(true)}
        />
      ) : mainAction === "pay" &&
        canPayBookingNow({ status: String(booking.status), serviceMode: "online" }) &&
        !paid &&
        !readFailed(paymentQ) &&
        paymobState !== "checking" ? (
        <OnlineWebLessonPaymentPanel
          bookingId={bookingId}
          total={totalDue}
          onPaid={() => void paymentQ.refetch()}
        />
      ) : mainAction === "join" && joinAuth.ok && joinWindow.open ? (
        <Link
          to="/online/lessons/$bookingId/room"
          className="block"
          params={{ bookingId }}
          search={{ paymob_return: undefined }}
          data-testid="online-lesson-join"
        >
          <PrimaryButton className="h-12 w-full">
            {t("onlineWeb.walkthrough.joinNow")}
          </PrimaryButton>
        </Link>
      ) : null}

      {showInboundReschedule
        ? isCustomer
          ? (
            <RescheduleSection {...rescheduleProps} viewer="customer" />
          ) : (
            <ProviderRescheduleSection {...rescheduleProps} />
          )
        : null}

      {chatOpen && chatAvailable && (isCustomer || isProvider) ? (
        <div className="scroll-mt-20">
          <BookingChatPanel
            bookingId={bookingId}
            status={String(booking.status)}
            viewer={isProvider ? "provider" : "customer"}
            compactUnavailable
          />
        </div>
      ) : null}

      <OnlineWebLessonQuietActions
        ariaLabel={t("onlineWeb.lessonDetail.actionsAriaLabel")}
        items={[
          ...(showReschedule && !openRescheduleRequest && !modificationClosed.closed
            ? [
                {
                  key: "reschedule",
                  label: t("onlineWeb.lessonDetail.actionReschedule"),
                  icon: onlineWebLessonActionIcons.reschedule,
                  onClick: () => setRescheduleOpen((open) => !open),
                },
              ]
            : []),
          ...(chatAvailable
            ? [
                {
                  key: "chat",
                  label: t("onlineWeb.lessonDetail.actionChat"),
                  icon: onlineWebLessonActionIcons.chat,
                  onClick: openChatFromList,
                },
              ]
            : []),
          ...(reportAvailable
            ? [
                {
                  key: "report",
                  label: t("onlineWeb.lessonDetail.actionReport"),
                  icon: onlineWebLessonActionIcons.report,
                  onClick: openReportFromList,
                },
              ]
            : []),
          ...(isProvider && String(booking.status) === "pending"
            ? [
                {
                  key: "decline",
                  label: t("onlineWeb.lessonDetail.actionDecline"),
                  icon: onlineWebLessonActionIcons.cancel,
                  tone: "danger" as const,
                  onClick: () => setProviderDeclineOpen(true),
                },
              ]
            : []),
          ...(isCustomer &&
          ["pending", "confirmed"].includes(String(booking.status)) &&
          !modificationClosed.closed
            ? [
                {
                  key: "cancel",
                  label: isPendingRequest
                    ? t("onlineWeb.cancel.requestAction")
                    : t("onlineWeb.cancel.lessonAction"),
                  icon: onlineWebLessonActionIcons.cancel,
                  tone: "danger" as const,
                  onClick: () => setCancelOpen(true),
                },
              ]
            : []),
          ...(isProvider &&
          String(booking.status) === "confirmed" &&
          !modificationClosed.closed
            ? [
                {
                  key: "cancel",
                  label: t("onlineWeb.cancel.providerAction"),
                  icon: onlineWebLessonActionIcons.cancel,
                  tone: "danger" as const,
                  onClick: () => setCancelOpen(true),
                },
              ]
            : []),
        ]}
      />

      {modificationClosed.closed ? (
        <p className="text-pro-12 text-muted-foreground">
          {t("common.rpcErrors.onlineLessonModificationClosed")}
        </p>
      ) : null}

      {showOutboundReschedule
        ? isCustomer
          ? (
            <RescheduleSection {...rescheduleProps} viewer="customer" requestFormOpen />
          ) : (
            <ProviderRescheduleSection {...rescheduleProps} requestFormOpen />
          )
        : null}

      {cancelHintKey ? (
        <p className="text-pro-12 text-muted-foreground" data-testid="online-lesson-cancel-hint">
          {cancelHintKey === "onlineWeb.lessonDetail.cancelHint.lessonFee" ||
          cancelHintKey === "onlineWeb.lessonDetail.cancelHint.requestFeeAfterAccept"
            ? t(cancelHintKey, {
                amount: formatEGP(cancelFeeQ.data ?? 0, undefined, lang),
              })
            : t(cancelHintKey)}
        </p>
      ) : null}

      {userId && (isCustomer || isProvider) ? (
        <LessonReportSection
          bookingId={bookingId}
          bookingStatus={String(booking.status)}
          tutorName={provider?.name}
          progressHref={(learnerId, isChild) =>
            onlineWebStudentProgressPath(isChild ? learnerId : null)
          }
        />
      ) : null}

      {isCustomer && String(booking.status) === "completed" ? (
        <FirstLessonGuaranteeCard bookingId={bookingId} />
      ) : null}

      {isCustomer && String(booking.status) === "completed" && booking.provider_id ? (
        <OnlineLessonRatingCard bookingId={bookingId} providerId={String(booking.provider_id)} />
      ) : null}

      {reportOpen && userId && (isCustomer || isProvider) ? (
        <div id="lesson-report" className="scroll-mt-20">
          <OnlineWebLessonIssueReport
            bookingId={bookingId}
            startAt={String(booking.start_at)}
            endAt={String(booking.end_at)}
          />
        </div>
      ) : null}

      {isCustomer ? <OnlineWebPushOffer audience="customer" /> : null}
      {isProvider ? <OnlineWebPushOffer audience="provider" armed={respondedToRequest} /> : null}

      <CancelBookingDialog
        open={cancelOpen}
        actorType={isProvider ? "provider" : "customer"}
        bookingStatus={String(booking.status)}
        title={isProvider ? t("onlineWeb.cancel.providerTitle") : cancelDialog.title}
        // cancel_booking records no fee when the provider cancels: the customer is refunded in full.
        body={isProvider ? t(providerCancelCopyKeys(captured || paid).body) : cancelDialog.body}
        reasonLabel={t("bookingDetail.cancelReasonLabel")}
        notePlaceholder={t("bookingDetail.cancelReasonPlaceholder")}
        confirmLabel={t("bookingDetail.confirmAction")}
        cancelLabel={t("bookingDetail.keep")}
        pending={cancel.isPending}
        feeState={
          isProvider
            ? undefined
            : cancelFeeState({
                status: String(booking.status),
                feeLoading: cancelFeeQ.isLoading,
                feeError: cancelFeeQ.isError,
                feeLoaded: cancelFeeQ.isSuccess,
              })
        }
        onRetryFee={() => void cancelFeeQ.refetch()}
        onCancel={() => setCancelOpen(false)}
        onConfirm={(reasonId, note) =>
          cancel.mutate(
            { bookingId, reasonId, note },
            {
              onSuccess: () => {
                setCancelOpen(false);
                toast.success(
                  isProvider
                    ? t(providerCancelCopyKeys(captured || paid).done)
                    : cancelSuccessCopy({
                        pending: isPendingRequest,
                        fee: cancelFee ?? null,
                        formatAmount: (n) => formatEGP(n, undefined, lang),
                        t,
                      }),
                  { duration: 8000 },
                );
                // The cancellation record loads once the refetched booking reads cancelled
                // (useCancelBooking also invalidates it); a manual refetch here would run
                // with booking_id=undefined because the query is still disabled.
                void bookingQ.refetch();
              },
              onError: (e) => toast.error(t(rpcErrorKey(e))),
            },
          )
        }
      />
    </div>
  );
}

function LessonCard({
  headlineKey,
  cancelledCard,
  nextLine,
  journeyIndex,
  provider,
  customer,
  customerLoading,
  onRetryCustomer,
  isProviderView,
  booking,
  locale,
  startAt,
  endAt,
  serviceLabel,
  durationMin,
  totalDue,
  lang,
  t,
  onRetryCancelledDetails,
}: {
  headlineKey: string;
  cancelledCard: ReturnType<typeof onlineLessonCancelledCard>;
  nextLine: string | null;
  journeyIndex: number;
  provider: ReturnType<typeof toUIProvider> | null;
  /** The customer, for the tutor. */
  customer: BookingParty | null;
  customerLoading: boolean;
  /** Set when the customer's name could not be loaded. */
  onRetryCustomer?: () => void;
  isProviderView: boolean;
  booking: Record<string, unknown>;
  locale: string;
  startAt: Date;
  endAt: Date;
  serviceLabel: string;
  durationMin: number;
  totalDue: number;
  lang: string;
  t: ReturnType<typeof useTranslation>["t"];
  onRetryCancelledDetails?: () => void;
}) {
  const displayName = isProviderView
    ? customer?.other_name || (customerLoading ? "" : t("pro.common.customer"))
    : provider?.name || t("provider2.unnamed");
  const displayAvatar = isProviderView ? customer?.other_avatar_url : provider?.avatar;
  const displayAvatarStyle = isProviderView ? customer?.other_avatar_style : provider?.avatarStyle;
  const teachingLine = bookingTeachingSummary(
    booking as Parameters<typeof bookingTeachingSummary>[0],
    lang,
  );
  return (
    <div className={`space-y-4 p-4 ${v5Card}`} data-testid="online-lesson-main-card">
      <div>
        {cancelledCard ? (
          <>
            <h1
              className="text-pro-20 font-extrabold text-foreground"
              data-testid="online-lesson-headline"
            >
              {cancelledCard.title}
            </h1>
            {cancelledCard.lines.map((line, index) => (
              <p
                key={`${index}-${line}`}
                className="mt-1 text-pro-14 text-muted-foreground"
                {...(index === 0 ? { "data-testid": "online-lesson-next-line" } : {})}
              >
                {line}
              </p>
            ))}
            {onRetryCancelledDetails ? (
              <button
                type="button"
                className="focus-ring mt-2 min-h-11 text-pro-13 font-bold text-brand-text underline"
                onClick={onRetryCancelledDetails}
              >
                {t("common.retry")}
              </button>
            ) : null}
          </>
        ) : (
          <>
            <h1
              className="text-pro-20 font-extrabold text-foreground"
              data-testid="online-lesson-headline"
            >
              {t(headlineKey)}
            </h1>
            {nextLine ? (
              <p
                className="mt-1 text-pro-14 text-muted-foreground"
                data-testid="online-lesson-next-line"
              >
                {nextLine}
              </p>
            ) : null}
          </>
        )}
      </div>
      {journeyIndex >= 0 ? <OnlineLessonProgress journeyIndex={journeyIndex} /> : null}
      <div className="flex items-start gap-3">
        <ProfileAvatar
          src={displayAvatar}
          avatarStyle={displayAvatarStyle}
          name={displayName}
          className="h-12 w-12 rounded-full text-pro-16"
        />
        <div className="min-w-0 flex-1">
          <p className="min-h-6 text-pro-16 font-bold">{displayName}</p>
          {onRetryCustomer ? (
            <button
              type="button"
              className="focus-ring min-h-11 text-pro-13 font-bold text-brand-text underline"
              onClick={onRetryCustomer}
            >
              {t("common.retry")}
            </button>
          ) : null}
          <p className="mt-1 flex items-center gap-1.5 text-pro-13 text-muted-foreground">
            <Calendar className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            {formatDate(
              startAt,
              { weekday: "short", day: "numeric", month: "short" },
              locale,
              ONLINE_WEB_TIME_ZONE,
            )}
            <span aria-hidden>·</span>
            {formatTime(startAt, locale, ONLINE_WEB_TIME_ZONE)}
            <span aria-hidden>–</span>
            {formatTime(endAt, locale, ONLINE_WEB_TIME_ZONE)}
          </p>
          {isProviderView ? (
            <div className="mt-3">
              <OnlineProviderBookingSummary booking={booking as OnlineProviderBookingSummaryRow} />
            </div>
          ) : (
            <>
              {serviceLabel ? (
                <p className="mt-1 text-pro-13 text-muted-foreground">{serviceLabel}</p>
              ) : null}
              {teachingLine ? (
                <p className="mt-1 text-pro-13 font-semibold text-foreground">{teachingLine}</p>
              ) : null}
              <p className="mt-1 text-pro-13 font-bold tabular-nums">
                {t("bookFlow.sessionLine", { minutes: formatNumber(durationMin, lang) })} ·{" "}
                {formatEGP(totalDue, undefined, lang)}
              </p>
              <p className="text-pro-12 text-muted-foreground">{t("onlineWeb.timezoneLabel")}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

