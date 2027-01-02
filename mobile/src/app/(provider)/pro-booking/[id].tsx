import {
  providerEarningLabelKey,
  providerEarningKind,
  type ProviderEarningBooking,
} from "@/lib/support/generalTicket";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Navigation, Phone } from "lucide-react-native";
import { bookingMemberAgeTranslation } from "@shared/familyMemberAge";
import { bookingTeachingSummary } from "@shared/tutoring/bookingTeachingSummary";
import { shortBookingCode } from "@/lib/provider/constants";
import {
  isBookingOnlineNoTravelStepsError,
  isBookingTooEarlyError,
  isProviderCompletionTooEarly,
  providerCompletionMinutesRemaining,
  providerStepOpensAt,
  providerStepWindowState,
} from "@/lib/provider/timeWindow";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { paymentCapturedForJoin } from "@shared/livekit/sessionAccess";
import { useConversationByBooking } from "@/lib/chatQueries";
import { chatPhaseForStatus } from "@/lib/chatPure";
import { useSupportContact } from "@/lib/queries";
import { RescheduleSection } from "@/ui/RescheduleSection";
import { OnlineLessonTimeline } from "@/ui/online/OnlineLessonTimeline";
import { useBookingParty } from "@/lib/provider/parties";
import { useBookingPayment } from "@/lib/provider/payments";
import { useSession } from "@/lib/session";
import { OnlineSessionJoinButton } from "@/ui/OnlineSessionJoinButton";
import { OnlineLessonIssueReport } from "@/ui/OnlineLessonIssueReport";
import { LessonReportCard } from "@/ui/lessons/LessonReportCard";
import { useProviderBooking, useProviderUpdateBookingStatus } from "@/lib/provider/queries";
import { localized, money } from "@/lib/presentation";
import {
  formatProviderBookingWhen,
  providerStepOpensParts,
} from "@shared/provider/providerBookingWhen";
import { egyptMobileNationalDigits, formatEgyptPhoneDisplay } from "@shared/otp/normalizePhone";
import { ConfirmSheet } from "@/ui/ConfirmSheet";
import { joinUiParts } from "@shared/format/uiJoin";
import { DeclineSheet } from "@/ui/provider/DeclineSheet";
import { ProviderPaymentBlock } from "@/ui/provider/ProviderPaymentBlock";
import { ProviderCustomerNoShow } from "@/ui/provider/ProviderCustomerNoShow";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { KeyValueRow, LetterAvatar, v5Card } from "@/ui/provider/v5";
import { providerNetValue } from "@/ui/provider/ProviderBookingCard";
import { BabysittingDetailsCard } from "@/ui/provider/BabysittingDetailsCard";
import { ElderCareDetailsCard } from "@/ui/provider/ElderCareDetailsCard";
import { ElderVisitReportCard } from "@/ui/elder/ElderVisitReportCard";
import { proCard } from "@/ui/provider/cards";
import { Page, QueryState, ActionError, moneyTextStyle } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";
import { supervisionModeProviderLabel, hasSupervisionNote } from "@shared/booking/supervisionMode";
import { parseBookingElderEmbed } from "@shared/booking/elderBookingEmbed";
import { useToast } from "@/ui/Toast";
import { providerBookingValue } from "@shared/earnings/aggregateProviderEarnings";
import {
  directionsUrl,
  providerMoneyBreakdown,
  requestCountdown,
  requestCountdownLabel,
} from "@shared/provider/providerWorkHelpers";
import { useBookingExpirySettings } from "@/lib/bookingQueries";
import { providerBookingDockHasContent } from "@/lib/provider/providerBookingDock";
import { useOnlineLessonModificationClosedState } from "@/lib/useOnlineLessonModificationClosed";

export default function ProBookingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { session } = useSession();
  const q = useProviderBooking(id);
  const modificationClosed = useOnlineLessonModificationClosedState({
    bookingId: id ?? "",
    serviceMode: (q.data as { service_mode?: string } | undefined)?.service_mode,
    status: (q.data as { status?: string } | undefined)?.status,
    startAt: (q.data as { start_at?: string } | undefined)?.start_at ?? "",
    enabled: !!q.data && (q.data as { service_mode?: string }).service_mode === "online",
  });
  const partyQ = useBookingParty(id);
  const paymentQ = useBookingPayment(id);
  const supportQ = useSupportContact();
  const bookingStatus = String((q.data as { status?: string } | undefined)?.status ?? "");
  const conversation = useConversationByBooking(id, bookingStatus);
  const mut = useProviderUpdateBookingStatus();
  const expiryQ = useBookingExpirySettings();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dialog, setDialog] = useState<"" | "decline" | "cancel">("");
  const [chatFeedback, setChatFeedback] = useState<"" | "unavailable" | "error">("");
  const [pendingStep, setPendingStep] = useState<
    "" | "on_the_way" | "arrived" | "in_progress" | "completion_requested"
  >("");

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const b = q.data as Record<string, unknown> | undefined;
  const party = partyQ.data;
  const customer = (b?.customer ?? {}) as { full_name?: string; phone?: string | null };
  const name = party?.other_name || customer.full_name || t("pro.common.customer");
  const isOnline =
    String((b as { service_mode?: string } | undefined)?.service_mode ?? "") === "online";
  const phone = isOnline ? null : (party?.other_phone ?? customer.phone ?? null);
  const phoneNational = phone ? egyptMobileNationalDigits(phone) : null;
  const phoneDisplay = phoneNational ? `+20 ${formatEgyptPhoneDisplay(phoneNational)}` : phone;
  const phoneDial = phoneNational ? `+20${phoneNational}` : phone;
  const isLesson = b ? Boolean(bookingTeachingSummary(b, i18n.language)) : false;
  const service = b?.service as { name_ar?: string; name_en?: string } | undefined;
  const loc = Array.isArray(b?.location) ? b?.location[0] : b?.location;
  const addr = loc as Record<string, string | null> | undefined;
  const zoneName =
    (i18n.language.startsWith("ar") ? party?.zone_name_ar : party?.zone_name_en) || party?.area;
  const status = String(b?.status ?? "");
  const lessonStartedWhileConfirmed =
    status === "confirmed" && !!b?.start_at && nowMs >= new Date(String(b.start_at)).getTime();
  const cancelAfterStartBody =
    dialog === "cancel" && lessonStartedWhileConfirmed
      ? joinUiParts(
          [
            t("pro.booking.cancelAfterStartMoneyHeldLead"),
            t("pro.booking.cancelAfterStartMoneyHeldFollow"),
          ],
          i18n.language,
        )
      : undefined;
  const countdown =
    status === "pending" && b?.created_at && b?.start_at
      ? requestCountdown(String(b.created_at), String(b.start_at), expiryQ.data, new Date(nowMs))
      : null;
  const breakdown = b
    ? providerMoneyBreakdown(b as Parameters<typeof providerMoneyBreakdown>[0])
    : null;
  const mapUrl =
    !isOnline && status !== "pending" && addr ? directionsUrl(addr.lat, addr.lng) : null;
  const stepWindow =
    b?.start_at && b?.end_at && status
      ? providerStepWindowState(status, String(b.start_at), String(b.end_at), new Date(nowMs))
      : "not_applicable";
  const tooEarly = stepWindow === "early";
  const stepWindowClosed = stepWindow === "closed";
  const chatOpen = b ? chatPhaseForStatus(status) !== "unavailable" : false;
  const paymentCaptured = paymentCapturedForJoin({
    status: paymentQ.data?.status,
    payment_method_type: paymentQ.data?.payment_method_type,
  });
  const stepOpensAt =
    b?.start_at && b?.end_at && status
      ? providerStepOpensAt(status, String(b.start_at), String(b.end_at))
      : null;
  const completionTooEarly =
    b?.start_at && b?.end_at && status === "in_progress"
      ? isProviderCompletionTooEarly(
          {
            start_at: String(b.start_at),
            end_at: String(b.end_at),
            session_started_at: (b.session_started_at as string | null) ?? null,
            arrival_confirmed_at: (b.arrival_confirmed_at as string | null) ?? null,
          },
          new Date(nowMs),
        )
      : false;
  const completionMinutesLeft =
    completionTooEarly && b?.start_at && b?.end_at
      ? providerCompletionMinutesRemaining(
          {
            start_at: String(b.start_at),
            end_at: String(b.end_at),
            session_started_at: (b.session_started_at as string | null) ?? null,
            arrival_confirmed_at: (b.arrival_confirmed_at as string | null) ?? null,
          },
          new Date(nowMs),
        )
      : 0;

  const opensParts = stepOpensAt
    ? providerStepOpensParts(stepOpensAt, i18n.language, new Date(nowMs))
    : null;
  const opensHint = opensParts
    ? opensParts.today
      ? t("pro.booking.opensAtToday", { time: opensParts.time })
      : t("pro.booking.opensAt", { date: opensParts.date, time: opensParts.time })
    : t("pro.booking.tooEarly");

  const openSupport = () => {
    const digits = supportQ.data?.whatsapp?.replace(/\D/g, "");
    if (!digits) {
      router.push("/pro-help");
      return;
    }
    const text = encodeURIComponent(
      t("pro.support.bookingHelpSubject") + ` #${shortBookingCode(String(b?.id ?? ""))}`,
    );
    void Linking.openURL(`https://wa.me/${digits}?text=${text}`).catch(() =>
      router.push("/pro-help"),
    );
  };

  const openBookingChat = async () => {
    setChatFeedback("");
    if (!chatOpen) {
      setChatFeedback("unavailable");
      return;
    }
    const result = await conversation.refetch();
    if (result.isError) setChatFeedback("error");
    else if (!result.data) setChatFeedback("unavailable");
    else router.push({ pathname: "/pro-chat/[id]", params: { id: result.data } });
  };

  const run = (nextStatus: string, onSettled?: () => void) => {
    mut.mutate(
      { id: id!, status: nextStatus },
      {
        onSuccess: () => {
          toast.show(t("mobile.bookingUpdated"));
          onSettled?.();
        },
        onError: (e: Error) => {
          // Close the confirm sheet so the error under the booking is visible.
          onSettled?.();
          if (isBookingTooEarlyError(e)) {
            mut.reset();
          }
        },
      },
    );
  };

  const confirmTitleKey = pendingStep
    ? `pro.booking.stepConfirm.${pendingStep}${
        isLesson && (pendingStep === "in_progress" || pendingStep === "completion_requested")
          ? "_lesson"
          : ""
      }`
    : "";

  const openMap = (url: string) => {
    void Linking.openURL(url).catch(() => toast.show(t("pro.booking.mapFailed")));
  };
  const callCustomer = () => {
    if (!phoneDial) return;
    void Linking.openURL(`tel:${phoneDial}`).catch(() =>
      toast.show(t("pro.booking.callFailed", { phone: phoneDisplay ?? phoneDial })),
    );
  };

  // The step window closed: say why the button is off and offer a support ticket.
  const windowClosedNotice = stepWindowClosed ? (
    <View style={{ gap: space.sm, alignItems: "center" }}>
      <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
        {t("pro.booking.bookingTimePassed")}
      </Text>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t("pro.booking.openSupportTicket")}
        onPress={openSupport}
        style={{ minHeight: 48, justifyContent: "center" }}
      >
        <Text tone="brand" weight="bold">
          {t("pro.booking.openSupportTicket")}
        </Text>
      </Pressable>
    </View>
  ) : null;

  const dockShows = b && providerBookingDockHasContent({ status, isOnline });
  const dock = dockShows ? (
    <>
      {status === "pending" ? (
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button
            variant="secondary"
            label={t("pro.booking.decline")}
            onPress={() => setDialog("decline")}
            style={{ flex: 1, minHeight: 50, borderRadius: radius.pill }}
          />
          <Button
            label={t("pro.booking.accept")}
            loading={mut.isPending}
            onPress={() => run("confirmed")}
            style={{ flex: 2, minHeight: 50, borderRadius: radius.pill }}
          />
        </View>
      ) : null}
      {status === "confirmed" ? (
        <>
          {!isOnline ? (
            <View style={{ gap: space.xs }}>
              <Button
                label={t("pro.booking.steps.onTheWay")}
                disabled={tooEarly || stepWindowClosed || mut.isPending}
                onPress={() => setPendingStep("on_the_way")}
              />
              {tooEarly ? (
                <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
                  {opensHint}
                </Text>
              ) : null}
              {windowClosedNotice}
            </View>
          ) : null}
          {isOnline && modificationClosed.closed ? (
            <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
              {t("common.rpcErrors.onlineLessonModificationClosed")}
            </Text>
          ) : (
            <Button
              variant="ghost"
              label={t("pro.booking.cancelJob")}
              disabled={mut.isPending}
              onPress={() => setDialog("cancel")}
            />
          )}
        </>
      ) : null}
      {status === "on_the_way" && !isOnline ? (
        <View style={{ gap: space.xs }}>
          <Button
            label={t("pro.booking.steps.arrived")}
            loading={mut.isPending}
            disabled={stepWindowClosed}
            onPress={() => setPendingStep("arrived")}
          />
          {windowClosedNotice}
        </View>
      ) : null}
      {status === "arrived" && !isOnline ? (
        <Text tone="muted" style={{ textAlign: "center" }}>
          {t("pro.booking.waitingArrivalConfirm")}
        </Text>
      ) : null}
      {!isOnline && ["on_the_way", "arrived", "no_show"].includes(status) ? (
        <ProviderCustomerNoShow
          bookingId={id!}
          status={status}
          serviceMode={(b as { service_mode?: string | null }).service_mode}
          startAt={typeof b.start_at === "string" ? b.start_at : null}
          nowMs={nowMs}
        />
      ) : null}
      {status === "arrival_confirmed" && !isOnline ? (
        <View style={{ gap: space.xs }}>
          <Button
            label={t(isLesson ? "pro.booking.steps.startLesson" : "pro.booking.steps.startService")}
            disabled={tooEarly || stepWindowClosed || mut.isPending}
            onPress={() => setPendingStep("in_progress")}
          />
          {tooEarly ? (
            <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
              {opensHint}
            </Text>
          ) : null}
          {windowClosedNotice}
        </View>
      ) : null}
      {status === "in_progress" ? (
        <View style={{ gap: space.xs }}>
          <Button
            label={t(isLesson ? "pro.booking.steps.doneLesson" : "pro.booking.steps.done")}
            disabled={completionTooEarly || mut.isPending}
            onPress={() => setPendingStep("completion_requested")}
          />
          {completionTooEarly ? (
            <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
              {t("pro.booking.completionWaitMinutes", { count: completionMinutesLeft })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {status === "completion_requested" ? (
        <Text tone="muted" style={{ textAlign: "center" }}>
          {t("pro.booking.waitingCompletionConfirm")}
        </Text>
      ) : null}
      {["completed", "cancelled", "no_show", "disputed"].includes(status) ? (
        <Button
          variant="secondary"
          label={t("pro.booking.backToJobs")}
          onPress={() => router.back()}
        />
      ) : null}
    </>
  ) : undefined;
  const stepKeys = isOnline
    ? (["request", "accept", "lesson", "done"] as const)
    : (["request", "accept", "way", "lesson", "done"] as const);
  const stepIndexByStatus: Record<string, number> = isOnline
    ? { pending: 0, confirmed: 1, in_progress: 2, completion_requested: 2, completed: 3 }
    : {
        pending: 0,
        confirmed: 1,
        on_the_way: 2,
        arrived: 2,
        arrival_confirmed: 2,
        in_progress: 3,
        completion_requested: 3,
        completed: 4,
      };
  const stepIndex = stepIndexByStatus[status];
  const headerTint =
    status === "pending"
      ? colors.warningTint
      : ["cancelled", "no_show", "disputed"].includes(status)
        ? colors.surface2
        : colors.successTint;
  const net = b ? providerNetValue(b as { price_provider_net?: number | null }) : null;

  return (
    <Page
      title={t("pro.booking.title")}
      header={<ProviderHeader title={t("pro.booking.title")} />}
      backgroundColor={colors.surface2}
      footer={dock}
      queries={[q]}
    >
      <QueryState query={q} skeleton="detail">
        {b ? (
          <>
            <View
              style={{
                backgroundColor: headerTint,
                borderRadius: 20,
                padding: space.lg,
                gap: space.md,
              }}
            >
              <Text weight="heavy" size="title" style={{ color: colors.ink }}>
                {t(`pro.statuses.${status}`, status)}
              </Text>
              {status === "pending" && countdown ? (
                <Text
                  weight="bold"
                  tone={countdown.kind === "overdue" || countdown.urgent ? "danger" : "default"}
                  accessibilityLiveRegion="polite"
                >
                  {requestCountdownLabel(countdown, t)}
                </Text>
              ) : null}
              {stepIndex != null ? (
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel={t("pro.booking.progress.label")}
                  accessibilityValue={{
                    min: 0,
                    max: stepKeys.length,
                    now: stepIndex + 1,
                    text: t(`pro.booking.progress.${stepKeys[stepIndex] ?? "request"}`),
                  }}
                  style={{ flexDirection: "row", gap: space.xs }}
                >
                  {stepKeys.map((key, i) => (
                    <View key={key} style={{ flex: 1, gap: space.xs }}>
                      <View
                        style={{
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: i <= stepIndex ? colors.ink : colors.border,
                        }}
                      />
                      <Text
                        size="sm"
                        weight={i === stepIndex ? "heavy" : "regular"}
                        tone={i <= stepIndex ? "default" : "muted"}
                        numberOfLines={1}
                      >
                        {t(`pro.booking.progress.${key}`)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <LetterAvatar
                name={name}
                raw={party?.other_avatar_url}
                avatarStyle={party?.other_avatar_style}
                size={48}
              />
              <View style={{ flex: 1 }}>
                <Text weight="heavy" size="lg">
                  {name}
                </Text>
                <Text tone="muted" size="sm" style={{ writingDirection: "ltr" }}>
                  {t("customerDetail.code", {
                    id: `\u2066#${shortBookingCode(String(b.id))}\u2069`,
                  })}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("pro.booking.messageCustomer")}
                accessibilityState={{ busy: conversation.isFetching }}
                disabled={conversation.isFetching}
                onPress={() => void openBookingChat()}
                style={{
                  minHeight: 48,
                  minWidth: 48,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text size="md" tone="brand" weight="bold">
                  {t("pro.booking.messageCustomer")}
                </Text>
              </Pressable>
            </View>
            {!!chatFeedback && (
              <Text size="sm" tone="muted" accessibilityLiveRegion="polite">
                {t(
                  chatFeedback === "error"
                    ? "bookingChat.loadFailed"
                    : "bookingChat.unavailableBodyProvider",
                )}
              </Text>
            )}
            <View style={v5Card}>
              <KeyValueRow label={t("pro.booking.service")}>
                <Text weight="bold">{localized(service, i18n.language)}</Text>
              </KeyValueRow>
              <KeyValueRow label={t("pro.booking.when")}>
                <Text weight="bold">
                  {formatProviderBookingWhen(String(b.start_at), i18n.language)}
                </Text>
              </KeyValueRow>
              <KeyValueRow label={t("pro.booking.duration")}>
                <Text weight="bold">
                  {formatBookingDurationLabel(
                    String(b.start_at),
                    String(b.end_at),
                    i18n.language,
                    t,
                  )}
                </Text>
              </KeyValueRow>
              {party?.member_first_name ? (
                <KeyValueRow label={t("pro.booking.forWhom")}>
                  <Text weight="bold">
                    {joinUiParts(
                      [
                        party.member_first_name,
                        t(bookingMemberAgeTranslation(party).key, {
                          count: bookingMemberAgeTranslation(party).count,
                        }),
                      ],
                      i18n.language,
                    )}
                  </Text>
                </KeyValueRow>
              ) : null}
              {bookingTeachingSummary(b, i18n.language) ? (
                <KeyValueRow label={t("pro.booking.subject")}>
                  <Text weight="bold">{bookingTeachingSummary(b, i18n.language)}</Text>
                </KeyValueRow>
              ) : null}
              {(b as { service?: { category?: { slug?: string } } }).service?.category?.slug !==
                "babysitting" &&
              hasSupervisionNote(b.supervision_mode as string | null | undefined) ? (
                <KeyValueRow label={t("bookFlow.supervision.label")}>
                  <Text weight="bold">
                    {supervisionModeProviderLabel(String(b.supervision_mode), t)}
                  </Text>
                </KeyValueRow>
              ) : null}
              {(b as { service?: { category?: { slug?: string } } }).service?.category?.slug ===
              "babysitting" ? (
                <BabysittingDetailsCard
                  details={(b as { babysitting_details?: unknown }).babysitting_details}
                  childCount={(b as { child_count?: number | null }).child_count}
                  children={
                    (b as { children?: Parameters<typeof BabysittingDetailsCard>[0]["children"] })
                      .children
                  }
                  status={status}
                  supervisionMode={b.supervision_mode as string | null | undefined}
                />
              ) : null}
              <ElderCareDetailsCard
                details={(b as { elder_care_details?: unknown }).elder_care_details}
                caregiverGenderPreference={
                  (b as { caregiver_gender_preference?: string }).caregiver_gender_preference
                }
                elder={parseBookingElderEmbed((b as { elder?: unknown }).elder)}
                status={status}
                categorySlug={
                  (b as { service?: { category?: { slug?: string } } }).service?.category?.slug
                }
                bookingNotes={typeof b.notes === "string" ? b.notes : null}
              />
              {!isOnline ? (
                <KeyValueRow label={t("pro.booking.address")}>
                  <Text weight="bold">
                    {status !== "pending" && addr
                      ? joinUiParts(
                          [addr.street, addr.building, addr.area, addr.city].filter(
                            (part): part is string => Boolean(part),
                          ),
                          i18n.language,
                        )
                      : zoneName
                        ? t("pro.booking.areaOnly", { area: zoneName })
                        : t("pro.booking.addressMissing")}
                  </Text>
                </KeyValueRow>
              ) : null}
              <KeyValueRow label={t("pro.earnings.bookingValue")} last={!breakdown && net == null}>
                <Text weight="bold" style={moneyTextStyle(i18n.language)}>
                  {money(providerBookingValue(b), i18n.language)}
                </Text>
              </KeyValueRow>
              {breakdown ? (
                <KeyValueRow label={t("pro.earnings.breakdownCommission")} last={net == null}>
                  <Text weight="bold" style={moneyTextStyle(i18n.language)}>
                    − {money(breakdown.commission, i18n.language)}
                  </Text>
                </KeyValueRow>
              ) : null}
              {net != null ? (
                <KeyValueRow
                  label={t(
                    providerEarningLabelKey(
                      status,
                      providerEarningKind(b as ProviderEarningBooking),
                    ),
                  )}
                  last
                >
                  <Text weight="heavy" size="lg" style={moneyTextStyle(i18n.language)}>
                    {money(net, i18n.language)}
                  </Text>
                </KeyValueRow>
              ) : null}
            </View>
            {mapUrl && !["completed", "cancelled", "no_show"].includes(status) ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={t("pro.booking.openMap")}
                onPress={() => openMap(mapUrl)}
                style={[proCard.row, { justifyContent: "flex-start", minHeight: 48 }]}
              >
                <Navigation size={18} color={colors.brand} />
                <Text weight="bold" tone="brand">
                  {t("pro.booking.openMap")}
                </Text>
              </Pressable>
            ) : null}
            {phone ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t("pro.booking.callCustomer")} ${phoneDisplay ?? ""}`}
                onPress={callCustomer}
                style={[proCard.row, { justifyContent: "flex-start", minHeight: 48 }]}
              >
                <Phone size={18} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text weight="bold" tone="brand">
                    {t("pro.booking.callCustomer")}
                  </Text>
                  <Text
                    size="sm"
                    tone="muted"
                    style={{ writingDirection: "ltr", alignSelf: "flex-start" }}
                  >
                    {phoneDisplay}
                  </Text>
                </View>
              </Pressable>
            ) : null}
            {isOnline ? (
              <OnlineLessonTimeline
                viewer="provider"
                status={status}
                startAt={String(b.start_at)}
                endAt={String(b.end_at)}
                paymentCaptured={paymentCaptured}
                statusChangedAt={(b.status_changed_at as string | null) ?? null}
                receiptRejectedAt={
                  (paymentQ.data as { receipt_rejected_at?: string | null } | null | undefined)
                    ?.receipt_rejected_at ?? null
                }
              />
            ) : null}
            {typeof b.customer_id === "string" ? (
              <RescheduleSection
                viewer="provider"
                onlineModificationClosed={modificationClosed.closed}
                booking={{
                  id: String(b.id),
                  customer_id: String(b.customer_id),
                  status,
                  start_at: String(b.start_at),
                  end_at: String(b.end_at),
                  service_mode: (b.service_mode as string | null) ?? "online",
                  service:
                    (
                      b as {
                        service?: import("@shared/pricing/servicePackages").PackageService | null;
                      }
                    ).service ?? null,
                }}
              />
            ) : null}
            {b && typeof b.id === "string" ? (
              <OnlineSessionJoinButton
                booking={{
                  id: String(b.id),
                  service_mode: (b.service_mode as string | null) ?? "in_person",
                  status: String(b.status),
                  customer_id: String(b.customer_id),
                  start_at: String(b.start_at),
                  end_at: String(b.end_at),
                }}
                providerProfileId={session?.user.id}
                viewerUserId={session?.user.id}
                paymentStatus={paymentQ.data?.status}
                paymentMethodType={paymentQ.data?.payment_method_type}
                party="provider"
                onJoin={() =>
                  router.push({
                    pathname: "/pro-booking/[id]/session",
                    params: { id: String(b.id) },
                  })
                }
              />
            ) : null}
            {isOnline && b && typeof b.id === "string" ? (
              <OnlineLessonIssueReport
                bookingId={String(b.id)}
                startAt={String(b.start_at)}
                endAt={String(b.end_at)}
              />
            ) : null}
            {b && typeof b.id === "string" ? (
              <LessonReportCard bookingId={String(b.id)} bookingStatus={status} />
            ) : null}
            {b && typeof b.id === "string" ? (
              <ElderVisitReportCard
                bookingId={String(b.id)}
                bookingStatus={status}
                categorySlug={
                  (b as { service?: { category?: { slug?: string } } }).service?.category?.slug
                }
                viewerRole="provider"
              />
            ) : null}
            <ProviderPaymentBlock bookingId={id!} bookingStatus={status} />
            {isBookingOnlineNoTravelStepsError(mut.error) ? (
              <Text tone="danger" accessibilityLiveRegion="polite">
                {t("pro.onlineSteps.noTravelSteps")}
              </Text>
            ) : (
              <ActionError error={mut.error} />
            )}
          </>
        ) : null}
      </QueryState>
      <ConfirmSheet
        visible={pendingStep !== ""}
        title={confirmTitleKey ? t(confirmTitleKey) : ""}
        body={t("pro.booking.stepConfirm.body")}
        confirmLabel={t("pro.booking.stepConfirm.yes")}
        cancelLabel={t("pro.booking.notYet")}
        loading={mut.isPending}
        onCancel={() => setPendingStep("")}
        onConfirm={() => {
          if (!pendingStep) return;
          run(pendingStep, () => setPendingStep(""));
        }}
      />
      <DeclineSheet
        bookingId={id!}
        visible={dialog === "decline" || dialog === "cancel"}
        onClose={() => setDialog("")}
        title={
          dialog === "decline" ? t("pro.booking.declineConfirm") : t("pro.booking.cancelConfirm")
        }
        bodyExtra={cancelAfterStartBody}
      />
    </Page>
  );
}
