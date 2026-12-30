import { cairoDateLabel, cairoTimeLabel } from "@shared/format/cairoTime";
import { paymentBlockMessage } from "@shared/booking/paymentBlockMessage";
import { PaymentBlock } from "@/ui/PaymentBlock";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { BookingActions } from "@/ui/BookingActions";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, Share, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  Calendar,
  Check,
  Clock,
  Download,
  HelpCircle,
  LifeBuoy,
  MapPin,
  MessageCircle,
  Phone,
  Share2,
  X,
} from "lucide-react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  useBooking,
  useBookingPayment,
  useLatestRejectedReceiptAt,
  useBookingParty,
  useProviderServicePreparationNotes,
} from "@/lib/queries";
import { openCustomerPushExplanationPrompt } from "@/lib/push";
import { hapticSuccess } from "@/ui/haptics";
import { useSession } from "@/lib/session";
import { OnlineSessionJoinButton } from "@/ui/OnlineSessionJoinButton";
import { OnlineLessonIssueReport } from "@/ui/OnlineLessonIssueReport";
import { FirstLessonGuaranteeCard } from "@/ui/FirstLessonGuarantee";
import { LessonReportCard } from "@/ui/lessons/LessonReportCard";
import { ElderCareDetailsCard } from "@/ui/provider/ElderCareDetailsCard";
import { BabysittingDetailsCard } from "@/ui/provider/BabysittingDetailsCard";
import {
  babysittingAnswerSummaryRows,
  parseStoredBabysittingDetails,
} from "@shared/booking/babysittingDetails";
import { CompanionCareNotice } from "@/ui/customer/ElderCareTypeLabel";
import { useElderCareTerms } from "@/lib/bookingQueries";
import { parseBookingElderEmbed } from "@shared/booking/elderBookingEmbed";
import { ElderVisitReportCard } from "@/ui/elder/ElderVisitReportCard";
import { CustomerPreparationNotesSection } from "@/ui/customer/CustomerPreparationNotesSection";
import { chatPhaseForStatus, useConversationByBooking } from "@/lib/chatQueries";
import { dateTime, localized, money } from "@/lib/presentation";
import { joinUiParts } from "@shared/format/uiJoin";
import { Page, QueryState, moneyTextStyle, ui } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { Avatar } from "@/ui/ProviderCard";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { RescheduleSection } from "@/ui/RescheduleSection";
import {
  receiptText,
  calendarText,
  bookingShareMessage,
  type BookingFileInfo,
} from "@/lib/bookingFiles";
import { shareBookingFile } from "@/lib/shareBookingFile";
import { colors, radius, shadow, space } from "@/ui/theme";
import { customerStyle } from "@/ui/customer/Primitives";
import { BookingDetailIconRow } from "@/ui/customer/BookingDetailIconRow";
import { BookingJourneyStepper } from "@/ui/BookingJourneyStepper";
import { OnlineLessonTimeline } from "@/ui/online/OnlineLessonTimeline";
import { OnlineLessonPaymentPanel } from "@/ui/online/OnlineLessonPaymentPanel";
import { useBookingStatusHistory } from "@/lib/bookingJourneyQueries";
import { supervisionModeProviderLabel, hasSupervisionNote } from "@shared/booking/supervisionMode";
import { bookingAmountDue, carriedFees } from "@shared/payments/amountDue";
import { moneyHeld } from "@shared/payments/refundOwed";

export default function BookingDetail() {
  const { id, created, educationWarning, paymentWarning, review, presetRating } =
    useLocalSearchParams<{
      id: string;
      created?: string;
      educationWarning?: string;
      paymentWarning?: string;
      review?: string;
      presetRating?: string;
    }>();
  const { t, i18n } = useTranslation();
  const { session } = useSession();
  // Poll the status only while this screen is the one being looked at.
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const q = useBooking(id, { live: focused });
  const payment = useBookingPayment(id);
  const rejectedReceiptAt = useLatestRejectedReceiptAt(id);
  const party = useBookingParty(id);
  const paymentStatusRef = useRef<string | undefined>(undefined);
  const b = q.data;
  const preparation = useProviderServicePreparationNotes(
    b?.provider_id,
    b?.service_id ?? (b?.service as { id?: string } | undefined)?.id,
  );
  const activeBooking =
    !!b &&
    (b.status === "pending" ||
      b.status === "confirmed" ||
      b.status === "on_the_way" ||
      b.status === "arrived" ||
      b.status === "arrival_confirmed" ||
      b.status === "in_progress" ||
      b.status === "completion_requested");
  const [fileError, setFileError] = useState(false);
  const [chatFeedback, setChatFeedback] = useState<"" | "unavailable" | "error">("");
  const conversation = useConversationByBooking(id, b?.status);
  const journeyHistory = useBookingStatusHistory(id);
  const chatOpen = b ? chatPhaseForStatus(b.status) !== "unavailable" : false;
  const openBookingChat = async () => {
    setChatFeedback("");
    if (!chatOpen) {
      setChatFeedback("unavailable");
      return;
    }
    // Resolve only this booking's authorized conversation; never create one client-side.
    const result = await conversation.refetch();
    if (result.isError) setChatFeedback("error");
    else if (!result.data) setChatFeedback("unavailable");
    else router.push({ pathname: "/chat/[id]", params: { id: result.data } });
  };
  const locale = i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-EG";
  const location = Array.isArray(b?.location) ? b.location[0] : b?.location;
  const isOnline = (b as { service_mode?: string } | undefined)?.service_mode === "online";
  const categorySlug = (b as { service?: { category?: { slug?: string } } } | undefined)?.service
    ?.category?.slug;
  const bookingElderTerms = useElderCareTerms(
    b?.provider_id ? [String(b.provider_id)] : [],
    categorySlug === "elderly-care",
  );
  const bookingCareType =
    categorySlug === "elderly-care" && b?.provider_id
      ? (bookingElderTerms.data?.find((row) => row.provider_id === String(b.provider_id))
          ?.care_type ?? null)
      : null;
  const careVisit = categorySlug === "elderly-care" || categorySlug === "babysitting";
  const info: BookingFileInfo | null = b
    ? {
        id: b.id.slice(0, 8).toUpperCase(),
        provider:
          party.party?.other_name || b.provider?.profile.full_name || t("provider2.unnamed"),
        service: localized(b.service, i18n.language),
        date: cairoDateLabel(b.start_at, locale),
        time: cairoTimeLabel(b.start_at, locale),
        duration: formatBookingDurationLabel(b.start_at, b.end_at, i18n.language, t),
        address: isOnline
          ? t("bookingDetail.addressOnline")
          : location
            ? [location.street, location.building, location.compound, location.city]
                .filter(Boolean)
                .join(", ")
            : t("bookingDetail.addressMissing"),
        total: money(bookingAmountDue(b), i18n.language),
        start: b.start_at,
        end: b.end_at,
        online: (b as { service_mode?: string }).service_mode === "online",
        language: i18n.language,
      }
    : null;
  useEffect(() => {
    if (created === "1") openCustomerPushExplanationPrompt();
  }, [created]);

  useEffect(() => {
    const status = payment.data?.status;
    if (status === "captured" && paymentStatusRef.current !== "captured") {
      hapticSuccess();
    }
    paymentStatusRef.current = status;
  }, [payment.data?.status]);

  const initialRating = (() => {
    const n = Number(presetRating);
    return n >= 1 && n <= 5 ? n : 0;
  })();

  const share = async (calendar: boolean) => {
    if (!info) return;
    setFileError(false);
    try {
      await shareBookingFile(
        `famy-${calendar ? "booking" : "receipt"}-${info.id}.${calendar ? "ics" : "txt"}`,
        calendar ? calendarText(info, t) : receiptText(info, t),
        calendar ? "text/calendar" : "text/plain",
      );
    } catch {
      setFileError(true);
    }
  };
  const shareSummary = async () => {
    if (!info) return;
    setFileError(false);
    try {
      await Share.share({ message: bookingShareMessage(info) });
    } catch {
      setFileError(true);
    }
  };
  const paidSignal = moneyHeld({
    paymentStatus: payment.data?.status,
    methodType: payment.data?.payment_method_type,
    proofPath: payment.data?.proof_path,
  });
  // Cash taken at the visit counts too, not only card and InstaPay.
  const receiptAvailable = paidSignal || payment.data?.status === "captured";
  const headline =
    b?.status === "pending"
      ? "customerDetail.pending"
      : b?.status === "confirmed"
        ? paidSignal
          ? "bookingDetail.allSetPaid"
          : "bookingDetail.allSet"
        : `status.${b?.status}`;
  const statusKey = String(b?.status ?? "");
  const negative = ["cancelled", "no_show", "disputed"].includes(statusKey);
  const waiting = statusKey === "pending";
  const awaitingPayment = statusKey === "confirmed" && !paidSignal;
  const statusTint = negative
    ? colors.surface2
    : waiting
      ? colors.warningTint
      : awaitingPayment
        ? colors.brandTint
        : colors.successTint;
  const statusFill = negative
    ? colors.muted
    : waiting
      ? colors.warning
      : awaitingPayment
        ? colors.brand
        : colors.success;
  const StatusIcon = negative ? X : waiting ? Clock : Check;
  const fields = [
    "subtotal",
    "extras_total",
    "travel_fee",
    "platform_fee",
    "vat",
    "discount",
    "total",
  ] as const;
  return (
    <Page
      title={t("customerDetail.title")}
      queries={[q, payment, party]}
      header={<CustomerPageHeader title={t("customerDetail.title")} backTo="/bookings" />}
    >
      {educationWarning === "1" && <Text tone="danger">{t("studentEducation.saveFailed")}</Text>}
      {paymentBlockMessage(paymentWarning) ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {paymentBlockMessage(paymentWarning)}
        </Text>
      ) : null}
      {paymentWarning === "1" &&
        !receiptAvailable &&
        payment.data?.payment_method_type !== "cash" && (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {t("bookFlow.paymentNotStarted")}
          </Text>
        )}
      <QueryState query={q} empty={!b} skeleton="detail">
        {b && info && (
          <>
            <LinearGradient
              colors={[statusTint, colors.surface]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{
                borderRadius: radius.card,
                alignItems: "center",
                gap: space.sm,
                paddingVertical: space.xl,
                paddingHorizontal: space.lg,
              }}
            >
              <View
                style={[
                  {
                    width: 64,
                    height: 64,
                    borderRadius: radius.pill,
                    backgroundColor: statusFill,
                    alignItems: "center",
                    justifyContent: "center",
                  },
                  shadow.iconTile,
                ]}
              >
                <StatusIcon size={30} color={colors.brandForeground} strokeWidth={2.5} />
              </View>
              <Text testID="booking-status" size="h1" weight="bold" style={{ textAlign: "center" }}>
                {t(headline)}
              </Text>
              <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
                {joinUiParts([info.date, info.time], i18n.language)}
              </Text>
            </LinearGradient>
            <ElderVisitReportCard
              bookingId={b.id}
              bookingStatus={String(b.status)}
              categorySlug={categorySlug}
              viewerRole="customer"
            />
            {created === "1" && (
              <View style={{ gap: space.md }}>
                <Text weight="bold">{t("bookFlow.created")}</Text>
                <Button label={t("bookFlow.goHome")} onPress={() => router.replace("/home")} />
                <Button
                  variant="secondary"
                  label={t("mobile.bookAgain")}
                  onPress={() =>
                    router.push({
                      pathname: "/book/[providerId]",
                      params: {
                        providerId: b.provider_id,
                        rebookFrom: b.id,
                        ...((b as { service_mode?: string }).service_mode === "online"
                          ? { serviceMode: "online" }
                          : {}),
                      },
                    })
                  }
                />
              </View>
            )}
            {party.isError && <QueryState query={party} />}
            <View
              style={[
                customerStyle.card,
                { flexDirection: "row", alignItems: "center", gap: space.md, ...shadow.card },
              ]}
            >
              <Avatar
                raw={party.party?.other_avatar_url || b.provider?.profile.avatar_url}
                avatarStyle={party.party?.other_avatar_style ?? b.provider?.profile.avatar_style}
                name={info.provider}
                categorySlug={categorySlug}
                size={56}
                round
              />
              <View style={{ flex: 1, gap: space.xs }}>
                <Text weight="bold">{info.provider}</Text>
                <Text size="sm" tone="muted">
                  {info.service}
                </Text>
              </View>
              <Pressable
                testID="booking-detail-chat"
                accessibilityRole="button"
                accessibilityLabel={t("provider.message")}
                accessibilityState={{ busy: conversation.isFetching }}
                disabled={conversation.isFetching}
                style={{
                  minHeight: 44,
                  paddingHorizontal: space.md,
                  borderRadius: radius.pill,
                  backgroundColor: colors.brandTint,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: space.xs,
                }}
                onPress={() => void openBookingChat()}
              >
                <MessageCircle size={18} color={colors.brandText} />
                <Text size="sm" weight="bold" style={{ color: colors.brandText }}>
                  {t("provider.message")}
                </Text>
              </Pressable>
              {!!party.party?.other_phone && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("providerProfile.call")}
                  onPress={() => void Linking.openURL(`tel:${party.party!.other_phone}`)}
                  style={{
                    height: 44,
                    width: 44,
                    borderRadius: radius.pill,
                    backgroundColor: colors.successTint,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Phone size={20} color={colors.success} />
                </Pressable>
              )}
            </View>
            {!!chatFeedback && (
              <Text size="sm" tone="muted" accessibilityLiveRegion="polite">
                {t(
                  chatFeedback === "error"
                    ? "bookingChat.loadFailed"
                    : "bookingChat.unavailableBody",
                )}
              </Text>
            )}
            <View style={{ gap: space.md }}>
              <View style={[customerStyle.card, { ...shadow.card }]}>
                {(b as { service_mode?: string }).service_mode === "online" ? (
                  <OnlineLessonTimeline
                    status={b.status}
                    startAt={b.start_at}
                    endAt={b.end_at}
                    paymentCaptured={moneyHeld({
                      paymentStatus: payment.data?.status,
                      methodType: payment.data?.payment_method_type,
                      proofPath: payment.data?.proof_path,
                    })}
                    statusChangedAt={b.status_changed_at ?? null}
                    receiptRejectedAt={rejectedReceiptAt.data ?? null}
                    amountDue={bookingAmountDue(b)}
                    headline={t(headline)}
                  />
                ) : (
                  <BookingJourneyStepper
                    status={b.status}
                    booking={{
                      status: b.status,
                      session_started_at: b.session_started_at ?? null,
                      arrival_confirmed_at: b.arrival_confirmed_at ?? null,
                      completion_requested_at: b.completion_requested_at ?? null,
                      completed_at: b.completed_at ?? null,
                    }}
                    history={journeyHistory.data ?? []}
                    labelNamespace="bookingJourney"
                  />
                )}
              </View>
              <OnlineSessionJoinButton
                booking={b}
                providerProfileId={
                  party.party?.viewer_role === "customer"
                    ? party.party.other_user_id
                    : b.provider?.profile?.id
                }
                viewerUserId={session?.user.id}
                paymentStatus={payment.data?.status}
                paymentMethodType={payment.data?.payment_method_type}
                proofPath={payment.data?.proof_path}
                party="customer"
                onJoin={() =>
                  router.push({ pathname: "/booking/[id]/session", params: { id: b.id } })
                }
              />
            </View>
            <BookingDetailIconRow
              items={[
                // A receipt only once money is held or taken.
                ...(receiptAvailable
                  ? [
                      {
                        key: "receipt",
                        Icon: Download,
                        label: t("bookingDetail.receipt"),
                        onPress: () => void share(false),
                        testID: "booking-detail-receipt",
                      },
                    ]
                  : []),
                {
                  key: "support",
                  Icon: LifeBuoy,
                  label: t("bookingDetail.support"),
                  onPress: () => router.push("/help"),
                  testID: "booking-detail-support",
                },
                {
                  key: "share",
                  Icon: Share2,
                  label: t("bookingDetail.shareBooking"),
                  onPress: () => void shareSummary(),
                  testID: "booking-detail-share",
                },
                ...(b.status !== "cancelled"
                  ? [
                      {
                        key: "calendar",
                        Icon: Calendar,
                        label: t("bookingDetail.addCalendar"),
                        onPress: () => void share(true),
                        testID: "booking-detail-calendar",
                      },
                    ]
                  : []),
              ]}
            />
            <View style={[customerStyle.card, { gap: space.md, ...shadow.card }]}>
              <View style={ui.priceRow}>
                <Text size="h2" weight="bold">
                  {t(isOnline ? "customerDetail.summaryOnline" : "customerDetail.summary")}
                </Text>
                <Text size="caption" tone="muted">
                  {t("customerDetail.code", { id: `\u2066#${info.id}\u2069` })}
                </Text>
              </View>
              {[
                { Icon: Calendar, label: info.date },
                {
                  Icon: Clock,
                  label: info ? joinUiParts([info.time, info.duration], i18n.language) : "",
                },
                { Icon: MapPin, label: info.address },
                ...(categorySlug === "babysitting"
                  ? (() => {
                      const stored = parseStoredBabysittingDetails(b.babysitting_details);
                      return stored
                        ? babysittingAnswerSummaryRows(stored, t, (parts) =>
                            joinUiParts(parts, i18n.language),
                          )
                        : [];
                    })().map((row) => ({
                      Icon: HelpCircle,
                      label: `${row.label}: ${row.value}`,
                    }))
                  : hasSupervisionNote(b.supervision_mode)
                    ? [
                        {
                          Icon: HelpCircle,
                          label: `${t("bookFlow.supervision.label")}: ${supervisionModeProviderLabel(b.supervision_mode, t) ?? ""}`,
                        },
                      ]
                    : []),
              ].map(({ Icon, label }, index) => (
                <View key={index} style={ui.metaIconRow}>
                  <View
                    style={[
                      ui.metaIconSlot,
                      {
                        borderRadius: radius.md,
                        backgroundColor: colors.surface2,
                      },
                    ]}
                  >
                    <Icon size={16} color={colors.ink} />
                  </View>
                  <Text style={{ flex: 1 }}>{label}</Text>
                </View>
              ))}
              {carriedFees(b) > 0 ? (
                <View style={ui.priceRow}>
                  <Text tone="muted">{t("bookFlow.carriedFees")}</Text>
                  <Text tone="muted">{money(carriedFees(b), i18n.language)}</Text>
                </View>
              ) : null}
              {fields
                .filter((field) => field !== "total")
                .filter(
                  (field) =>
                    !["extras_total", "travel_fee", "discount"].includes(field) ||
                    Number(b[`price_${field}`] ?? 0) !== 0,
                )
                .map(
                  (field) =>
                    b[`price_${field}`] != null && (
                      <View key={field} style={ui.priceRow}>
                        <Text style={{ flex: 1 }} tone="muted">
                          {t(`mobile.price.${field}`)}
                        </Text>
                        <Text style={moneyTextStyle(i18n.language)}>
                          {money(b[`price_${field}`], i18n.language)}
                        </Text>
                      </View>
                    ),
                )}
              <View style={{ height: 1, backgroundColor: colors.border }} />
              <View style={ui.priceRow}>
                <Text weight="bold">{t("customerDetail.total")}</Text>
                <Text size="h2" weight="bold" style={moneyTextStyle(i18n.language)}>
                  {info.total}
                </Text>
              </View>
            </View>
            {activeBooking ? (
              <CustomerPreparationNotesSection
                notes={preparation.data?.notes}
                providerServiceId={preparation.data?.id}
              />
            ) : null}
            <RescheduleSection booking={b} viewer="customer" />
            <View style={[customerStyle.card, { gap: space.md, ...shadow.card }]}>
              {(b as { service_mode?: string }).service_mode === "online" &&
              b.status === "confirmed" ? (
                <OnlineLessonPaymentPanel
                  bookingId={id}
                  total={bookingAmountDue(b)}
                  visit={careVisit}
                  onPaid={() => void q.refetch()}
                />
              ) : (
                <PaymentBlock
                  bookingId={id}
                  status={b.status}
                  total={bookingAmountDue(b)}
                  refetchBooking={q.refetch}
                  serviceMode={(b as { service_mode?: string }).service_mode}
                  surface="plain"
                />
              )}
              <BookingActions
                booking={b}
                suppressRebook={created === "1"}
                initialRating={review === "1" ? initialRating : 0}
                layout="plain"
                cancelAsText
              />
            </View>
            {bookingCareType === "companion" ? <CompanionCareNotice /> : null}
            {categorySlug === "babysitting" ? (
              <BabysittingDetailsCard
                details={(b as { babysitting_details?: unknown }).babysitting_details}
                childCount={(b as { child_count?: number }).child_count}
                children={(b as { children?: Parameters<typeof BabysittingDetailsCard>[0]["children"] }).children}
                status={String(b.status)}
              />
            ) : (
              <ElderCareDetailsCard
                details={(b as { elder_care_details?: unknown }).elder_care_details}
                caregiverGenderPreference={
                  (b as { caregiver_gender_preference?: string }).caregiver_gender_preference
                }
                elder={parseBookingElderEmbed((b as { elder?: unknown }).elder)}
                status={String(b.status)}
                categorySlug={categorySlug}
                bookingNotes={typeof b.notes === "string" ? b.notes : null}
              />
            )}
            <LessonReportCard
              bookingId={b.id}
              bookingStatus={String(b.status)}
              tutorName={b.provider?.profile.full_name}
              showProgressLink
            />
            {(b as { service_mode?: string }).service_mode === "online" ? (
              <OnlineLessonIssueReport bookingId={b.id} startAt={b.start_at} endAt={b.end_at} />
            ) : null}
            {b.status === "completed" ? <FirstLessonGuaranteeCard bookingId={b.id} /> : null}
            {fileError && (
              <Text tone="danger" accessibilityLiveRegion="polite">
                {t("common.somethingWentWrong")}
              </Text>
            )}
          </>
        )}
      </QueryState>
    </Page>
  );
}
