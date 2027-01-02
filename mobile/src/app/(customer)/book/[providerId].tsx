import { readFailed } from "@shared/query/readPolicy";
import { CustomerPreparationNotesSection } from "@/ui/customer/CustomerPreparationNotesSection";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { BookingStepHeader, BookingStepTitle, StickyPriceBar } from "@/ui/v2";
import { memberAgeTranslation } from "@shared/familyMemberAge";
import { CustomerBookingWhen } from "@/ui/customer/BookingWhen";
import { useBookingBackGuard } from "@/ui/customer/useBookingBackGuard";
import { bookingSummaryDateTime } from "@shared/booking/bookingLabels";
import { cairoPickerToday } from "@shared/booking/bookingDayWindow";
import { bookingScreenPrimaryCtaKey } from "@shared/booking/bookingStepCta";
import { bookingFieldHintForStep, type BookingFieldHint } from "@shared/booking/bookingFieldHints";
import { BookingVisitRequirements } from "@/ui/customer/BookingVisitRequirements";
import { BookingServiceCard } from "@/ui/customer/BookingServiceCard";
import { BookOpen, Clock, UserRound, Star } from "lucide-react-native";
import { Avatar } from "@/ui/ProviderCard";
import {
  colors,
  radius,
  selectionControl,
  serviceAccentForCategory,
  serviceColorForCategory,
  shadow,
  space,
} from "@/ui/theme";
import { TutoringCapabilityCascade } from "@/ui/customer/TutoringCapabilityCascade";
import {
  capabilityPickFromCapability,
  type CapabilityPickValue,
} from "@shared/tutoring/providerCapabilityCascade";
import { planPostCreatePayment } from "@/lib/bookingPure";
import { paymentBlockMessage } from "@shared/booking/paymentBlockMessage";
import { hapticSuccess } from "@/ui/haptics";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { scrollAnchorIntoView } from "@/lib/scrollIntoView";
import { router, useLocalSearchParams } from "expo-router";
import { randomUUID } from "expo-crypto";
import { useTranslation } from "react-i18next";
import {
  useProvider,
  useProviderServices,
  useBookableServiceIds,
  useAddresses,
  useActiveFamilyMembers,
  useApprovedTeachingCapabilities,
  useCustomerEducationProfile,
  useMyProfile,
  useBooking,
} from "@/lib/queries";
import {
  useAvailableSlots,
  useFirstBookableDay,
  useNearestBookableDayAfter,
  useSlotDayEmptyReason,
  useProviderBookingSettings,
  useResolveZone,
  useFixedPackageRate,
  useCreateBooking,
  useCreatePayment,
  useActivePaymentMethods,
  useRequirementsForService,
  useBookingConfig,
  useSaveStudentEducationProfile,
  useBabysittingTerms,
  useElderCareTerms,
} from "@/lib/bookingQueries";
import { logFamyEvent } from "@/lib/analytics";
import { supabase } from "@/lib/supabase";
import { stashPayment, clearPayment, startPaymob } from "@/lib/mobilePayments";
import { buildBookingRequest, buildBookingQuote } from "@shared/booking/bookingRequest";
import {
  capabilityForBookingQuote,
  capabilitySessionPriceFromOption,
} from "@shared/tutoring/capabilitySessionPrice";
import { resolveOnlineLessonRefreshBeforeSubmit } from "@shared/tutoring/onlineLessonRefreshSubmit";
import { validatePromoCode } from "@/lib/bookingQueries";
import {
  BOOKING_SCREENS,
  bookingScreenMissingStep,
  bookingScreenForStep,
} from "@shared/booking/bookingScreens";
import { bookingDisabledReason } from "@shared/booking/disabledReason";
import {
  customerAreaLabel,
  localizedPlaceLabel,
} from "../../../../../src/components/famio/customerAreaLabel";
import {
  checkoutAddressOutsideArea,
  checkoutAddressReady,
  checkoutContinueBlocked,
  checkoutEligibilityServiceId,
} from "@shared/booking/checkoutGates";
import {
  bookingSubmissionFingerprint,
  resolveIdempotencyKey,
  type IdempotencyKeyState,
} from "@shared/booking/idempotency";
import {
  BookingError,
  getBookingErrorMessage,
  isSlotStaleBookingError,
} from "@shared/booking/errors";
import {
  bookableBookingSlots,
  rememberRefusedBookingSlot,
  type RefusedBookingSlot,
} from "@shared/booking/bookingRefusedSlot";
import {
  canContinueForWhom,
  familyMemberSelectableForBabysitting,
} from "@shared/booking/babysittingRecipient";
import {
  isFixedPackage,
  filterFixedStartSlots,
  packageLabel,
} from "@shared/pricing/servicePackages";
import { isClosedBetaCategorySlug } from "@shared/catalog/closedBetaCategories";
import { resolveStudentEducationProfile } from "@shared/tutoring/studentEducationProfile";
import {
  pickDefaultCapabilityForEducation,
  shouldPersistEducationAfterBookingSuccess,
} from "@shared/tutoring/bookingEducationAutofill";
import { isLessonServiceSlug } from "@shared/tutoring/lessonServices";
import { bookingHoursDurationParams } from "@shared/i18n/arabicHours";
import { localized } from "@/lib/presentation";
import { Page, QueryState, Field, Choices, moneyTextStyle, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { showApplePayPaymentOption, showGooglePayPaymentOption } from "@/lib/paymobDevice";
import { captureMobileSentryException } from "@/lib/sentry";
import { usePaymobWalletCapabilities } from "@/lib/usePaymobWalletCapabilities";
import {
  PAYMOB_WALLET_APPLE_PAY_METHOD_ID,
  PAYMOB_WALLET_GOOGLE_PAY_METHOD_ID,
  isPaymobWalletUiMethodId,
  paymobChannelForUiMethodId,
  resolveCheckoutPaymentMethod,
  resolvePaymobOnlinePaymentMethod,
} from "@/lib/paymobWalletMethods";
import { FeeDebtBanner } from "@/ui/FeeDebtBanner";
import { useMyFeeDebts } from "@/lib/debtQueries";
import { useSession } from "@/lib/session";
import { BookingInlineForm } from "@/ui/customer/BookingInlineForm";
import { customerMoney as money, customerNumber } from "@/lib/customerFormat";
import { providerRatingSummary } from "@/lib/providerRating";
import { joinUiParts } from "@shared/format/uiJoin";
import { SupervisionModeChoices } from "@/ui/customer/SupervisionModeChoices";
import { BabysittingBookingDetails } from "@/ui/customer/BabysittingBookingDetails";
import { CustomerQuestionBlock } from "@/ui/customer/Primitives";
import { ElderCareBookingDetails } from "@/ui/customer/ElderCareBookingDetails";
import {
  EMPTY_BABYSITTING_ANSWERS,
  babysittingAnswerSummaryRows,
  babysittingAnswersReady,
  babysittingSupervisionForHome,
  buildBabysittingDetails,
  childForSitter,
  sitterMaxChildren,
  type BabysittingAnswers,
} from "@shared/booking/babysittingDetails";
import {
  buildElderCareDetails,
  elderCareAnswersReady,
  EMPTY_ELDER_CARE_ANSWERS,
  type ElderCareAnswers,
} from "@shared/booking/elderCareDetails";
import {
  defaultElderCareDurationHours,
  elderCareBookingDurationReady,
  elderCareHourlyStepperConfig,
  elderCareShowsHourlyDurationPicker,
  normalizeElderCareDurationHours,
} from "@shared/booking/elderCareDuration";
import {
  canContinueElderRecipient,
  eligibleElderRecipients,
} from "@shared/booking/elderCareRecipient";
import { CheckoutPromoPicker } from "@/ui/customer/CheckoutPromoPicker";
import {
  applePayPaymentLeading,
  buildCheckoutWalletPaymentRow,
  cardPaymentLeading,
  cashPaymentLeading,
  CheckoutPaymentMethodCard,
  googlePayPaymentLeading,
  instapayPaymentLeading,
  type CheckoutPaymentRow,
} from "@/ui/customer/CheckoutPaymentMethodCard";
import { useWalletBalances } from "@/lib/walletQueries";
import { walletSplitView } from "@/lib/customerCasesPure";
import { resolveWalletOnlyPaymentMethod } from "@shared/booking/walletCheckout";
import { walletCheckoutCaptured } from "@shared/booking/applyWalletAtCheckout";
import { RebookPrefillNoticeList } from "@/ui/customer/RebookPrefillNotice";
import type { RebookPrefillNotice } from "@shared/booking/rebookPrefill";
import { savedAddressMobileUiParts } from "@shared/booking/savedAddressReviewLine";
import type { RebookFormInitial } from "@shared/booking/rebookFormBootstrap";
import { useRebookSeedGuard } from "@/lib/booking/rebookSeedGuard";
import { BookRebookGate } from "@/ui/customer/BookRebookGate";
import {
  bookingNeedsSupervision,
  type SupervisionMode,
  supervisionModeOptionLabel,
  isSupervisionMode,
} from "@shared/booking/supervisionMode";
import { normalizeServiceDeliveryMode } from "@shared/online/serviceMode";
import {
  isOnlineRequestStep,
  isOnlineWhenStep,
  onlineLessonBookMissing,
  ONLINE_LESSON_BOOK_STEPS,
} from "@shared/booking/onlineLessonBookSteps";
import {
  onlineBookingLearnerAgeIssue,
  onlineBookingSupervisionMode,
  onlineLearnerReady,
} from "@shared/online/onlineBookingLearnerAge";
import { LessonRecipientChoices } from "@/ui/customer/LessonRecipientChoices";
import { useOnlineRecipientCheck } from "@/ui/customer/useOnlineRecipientCheck";
import { OwnBirthDateForm } from "@/ui/customer/OwnBirthDateForm";
import { useCancellationPolicy } from "@/lib/caseQueries";
import { FirstLessonGuaranteePromise } from "@/ui/FirstLessonGuarantee";
import { cancellationPolicyLine, normalizeCancellationPolicy } from "@/lib/customerCasesPure";
import {
  isTutoringCategorySlug,
  onlineTeachingCapabilities,
} from "@shared/tutoring/teachingCapabilities";
type Slot = { start: Date; end: Date; label: string };
const styles = StyleSheet.create({
  reviewSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  reviewCard: {
    paddingHorizontal: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
});

export default function Book() {
  const {
    providerId,
    serviceId: initialService,
    capabilityId: initialCap,
    rebookFrom,
    serviceMode: serviceModeParam,
    forWhom: forWhomParam,
  } = useLocalSearchParams<{
    providerId: string;
    serviceId?: string;
    capabilityId?: string;
    rebookFrom?: string;
    serviceMode?: string;
    /** The learner picked in «الحجز لمين؟» (a family member id), issue 536. */
    forWhom?: string;
  }>();
  const serviceMode = normalizeServiceDeliveryMode(serviceModeParam);
  return (
    <BookRebookGate providerId={providerId} rebookFrom={rebookFrom}>
      {({ mountKey, rebookInitial, rebookNotices }) => (
        <BookForm
          key={mountKey}
          providerId={providerId}
          initialService={initialService}
          initialCap={initialCap}
          initialForWhom={forWhomParam}
          rebookFrom={rebookFrom}
          rebookInitial={rebookInitial}
          rebookNotices={rebookNotices}
          serviceMode={serviceMode}
        />
      )}
    </BookRebookGate>
  );
}

function BookForm({
  providerId,
  initialService,
  initialCap,
  initialForWhom,
  rebookFrom,
  rebookInitial,
  rebookNotices: rebookNoticesProp,
  serviceMode,
}: {
  providerId: string;
  initialService?: string;
  initialCap?: string;
  initialForWhom?: string;
  rebookFrom?: string;
  rebookInitial: RebookFormInitial | null;
  rebookNotices: import("@shared/booking/rebookPrefill").RebookPrefillNotice[];
  serviceMode: "in_person" | "online";
}) {
  const isOnlineBooking = serviceMode === "online";
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  // Show the cancellation rule of this booking's mode (from the database) before the customer commits.
  const cancellationPolicy = useCancellationPolicy(isOnlineBooking ? "online" : "in_person");
  const policyLine = cancellationPolicyLine(
    normalizeCancellationPolicy(cancellationPolicy.data),
    (amount) => money(amount, lang),
  );
  const locale = lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const [inlineForm, setInlineForm] = useState<"member" | "address" | null>(null);
  const [editing, setEditing] = useState(false);
  const provider = useProvider(providerId, undefined, serviceMode);
  const servicesQ = useProviderServices(providerId);
  const addresses = useAddresses();
  const members = useActiveFamilyMembers();
  const methods = useActivePaymentMethods();
  const paymobCaps = usePaymobWalletCapabilities();
  const billing = useBookingConfig<{ platform_fee: number; vat_percent: number }>("billing");
  const create = useCreateBooking();
  const createPayment = useCreatePayment();
  const saveEducation = useSaveStudentEducationProfile();
  const savedEducation = useCustomerEducationProfile();
  const profile = useMyProfile();
  const [step, setStep] = useState(0);
  const { guardDefault, touch } = useRebookSeedGuard(rebookInitial?.seededFields);
  const [serviceId, setServiceId] = useState(rebookInitial?.serviceId ?? initialService ?? "");
  const [capId, setCapId] = useState(rebookInitial?.capabilityId ?? initialCap ?? "");
  const [hours, setHours] = useState(rebookInitial?.durationHours ?? 4);
  const [date, setDate] = useState(() => {
    const d = cairoPickerToday();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [slot, setSlot] = useState<Slot | null>(null);
  const [refusedSlots, setRefusedSlots] = useState<RefusedBookingSlot[]>([]);
  const [addressId, setAddressId] = useState(rebookInitial?.addressId ?? "");
  const [recipient, setRecipient] = useState(rebookInitial?.forWhom ?? initialForWhom ?? "myself");
  useOnlineRecipientCheck(isOnlineBooking, members, setRecipient);
  // Babysitting: one or more children; the first one is also `recipient`.
  const [childIds, setChildIds] = useState<string[]>(() => {
    const first = rebookInitial?.forWhom ?? initialForWhom;
    return first && first !== "myself" ? [first] : [];
  });
  const [bsAnswers, setBsAnswers] = useState<BabysittingAnswers>(EMPTY_BABYSITTING_ANSWERS);
  const [ecAnswers, setEcAnswers] = useState<ElderCareAnswers>(EMPTY_ELDER_CARE_ANSWERS);
  const [parentSupervised, setParentSupervised] = useState(false);
  // The supervision confirmation belongs to the child it was given for.
  useEffect(() => {
    setParentSupervised(false);
  }, [recipient]);
  const [supervisionMode, setSupervisionMode] = useState<SupervisionMode | "">(
    rebookInitial?.supervisionMode ?? "",
  );
  const [notes, setNotes] = useState(rebookInitial?.notes ?? "");
  const [methodId, setMethodId] = useState("");
  const [choices, setChoices] = useState<Record<string, "customer" | "provider">>(
    rebookInitial?.requirementChoices ?? {},
  );
  const [applied, setApplied] = useState<{ id: string; discount: number; code: string } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [phoneNeedsVerify, setPhoneNeedsVerify] = useState(false);
  const [fieldHint, setFieldHint] = useState<BookingFieldHint | null>(null);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const scrollY = useRef(0);
  const fieldAnchors = useRef(new Map<string, ComponentRef<typeof View>>());
  const registerFieldAnchor = useCallback(
    (id: string) => (node: ComponentRef<typeof View> | null) => {
      if (node) fieldAnchors.current.set(id, node);
      else fieldAnchors.current.delete(id);
    },
    [],
  );
  const [busy, setBusy] = useState(false);
  const [curriculum, setCurriculum] = useState(
    rebookInitial?.education.educationCurriculumId ?? "",
  );
  const [level, setLevel] = useState(rebookInitial?.education.educationLevelId ?? "");
  const [capabilityPick, setCapabilityPick] = useState<CapabilityPickValue>({
    subjectCode: "",
    curriculumId: rebookInitial?.education.educationCurriculumId ?? "",
    levelId: rebookInitial?.education.educationLevelId ?? "",
  });
  const [saveSchool, setSaveSchool] = useState(false);
  // System back walks the steps like the header arrow and never drops the choices (issue 793).
  const { goBack: goBackStep } = useBookingBackGuard({
    step,
    setStep,
    hasChoices:
      step > 0 || !!slot || !!methodId || !!notes.trim() || !!applied || childIds.length > 0,
    busy,
  });
  const idempotency = useRef<IdempotencyKeyState | null>(null);
  const submitting = useRef(false);
  const userDate = useRef(false);
  const userCap = useRef(rebookInitial?.capabilityUserPicked ?? !!initialCap);
  const rebookNotices = rebookNoticesProp;
  const createdId = useRef<string | null>(null);
  const pinned = (addresses.data ?? []).filter((a) => a.lat != null && a.lng != null);
  const selectedAddress = pinned.find((a) => a.id === addressId);
  const reviewAddressId = addressId || pinned.find((a) => a.is_default)?.id || pinned[0]?.id || "";
  const reviewAddressLine = useMemo(() => {
    const addr = pinned.find((a) => a.id === reviewAddressId);
    const parts = savedAddressMobileUiParts(addr);
    const area = addr?.area;
    return joinUiParts(
      area
        ? parts.map((part) => (part === area ? localizedPlaceLabel(part, lang, t) : part))
        : parts,
      lang,
    );
  }, [pinned, reviewAddressId, lang, t]);
  const zone = useResolveZone(selectedAddress?.lat, selectedAddress?.lng);
  const bookable = useBookableServiceIds(
    providerId,
    isOnlineBooking ? undefined : addressId || undefined,
    serviceMode,
  );
  const services = (servicesQ.data ?? []).filter(
    (s) => isClosedBetaCategorySlug(s.service.category?.slug) && bookable.data?.has(s.service.id),
  );
  const service = services.find((s) => s.service.id === serviceId) ?? services[0];
  const eligibilityServiceId = checkoutEligibilityServiceId(serviceId, service?.service.id);
  const tutoring = isTutoringCategorySlug(service?.service.category?.slug);
  const isLessonService = isLessonServiceSlug(service?.service.slug);
  const babysitting = service?.service.category?.slug === "babysitting";
  const elderCare = service?.service.category?.slug === "elderly-care";
  // «مين هيكون موجود مع الطفل؟» is for children only: an adult booking a lesson for themself
  // is not asked (create_booking applies the same rule). An online lesson has its own
  // confirmation, for a child under 12.
  const supervisionRequired =
    !isOnlineBooking &&
    bookingNeedsSupervision({
      categorySlug: service?.service.category?.slug,
      familyMemberId: recipient,
      familyMemberBirthDate: members.data?.find((m) => m.id === recipient)?.date_of_birth ?? null,
    });
  const fixed = !tutoring && isFixedPackage(service?.service);
  const caps = useApprovedTeachingCapabilities(providerId, service?.service.id);
  const allCaps = useApprovedTeachingCapabilities(providerId);
  const capability = (caps.data ?? []).find((c) => c.id === capId) ?? null;
  const hasApprovedCapabilities = (caps.data ?? []).length > 0;
  const needsRate = fixed && service?.price_override == null;
  const packageRate = useFixedPackageRate(
    providerId,
    needsRate ? service?.service.id : undefined,
    addressId || null,
  );
  const duration = capability
    ? capability.durationMin
    : fixed
      ? Number(service?.service.duration_min)
      : hours * 60;
  const elderDurationReady = elderCareBookingDurationReady(hours, service?.service.slug, {
    fixedPackage: fixed,
  });
  useEffect(() => {
    if (!elderCare || fixed) return;
    const slug = service?.service.slug;
    if (!elderCareShowsHourlyDurationPicker(slug)) return;
    setHours((prev) => normalizeElderCareDurationHours(prev, slug));
  }, [service?.service.id, elderCare, fixed, service?.service.slug]);
  useEffect(() => {
    if (!isOnlineBooking || !tutoring || capId || !(caps.data?.length ?? 0)) return;
    const pick =
      caps.data!.find((c) => c.id === initialCap) ??
      caps.data!.find((c) => c.durationMin === duration) ??
      caps.data![0];
    if (pick) setCapId(pick.id);
  }, [isOnlineBooking, tutoring, capId, caps.data, initialCap, duration]);
  useEffect(() => {
    if (!isOnlineBooking || !initialService || serviceId) return;
    if (services.some((s) => s.service.id === initialService)) setServiceId(initialService);
  }, [isOnlineBooking, initialService, serviceId, services]);
  const settings = useProviderBookingSettings(providerId, {
    serviceId: eligibilityServiceId,
    addressId: isOnlineBooking ? null : addressId || null,
  });
  const slotMinutes = duration || 120;
  const slotLoadOpts = useMemo(
    () => ({
      serviceId: service?.service.id,
      addressId: isOnlineBooking ? null : addressId || null,
      cairoTime: true as const,
      fixedStartTime: fixed ? service?.service.fixed_start_time : null,
    }),
    [service?.service.id, isOnlineBooking, addressId, fixed, service?.service.fixed_start_time],
  );
  const slots = useAvailableSlots(providerId, date, slotMinutes, slotLoadOpts);
  const available = useMemo(
    () =>
      bookableBookingSlots(
        filterFixedStartSlots(slots.data ?? [], service?.service),
        refusedSlots,
        slots.dataUpdatedAt ?? 0,
      ),
    [slots.data, slots.dataUpdatedAt, service?.service, refusedSlots],
  );
  const firstBookableDayQ = useFirstBookableDay(
    providerId,
    slotMinutes,
    slotLoadOpts,
    settings.data?.max_advance_days,
    service?.service ?? null,
    step === 1 && !userDate.current,
  );
  const slotDayEmptyQ = useSlotDayEmptyReason(
    providerId,
    date,
    slotMinutes,
    slotLoadOpts,
    service?.service ?? null,
    !slots.isLoading && !slots.isFetching && !slots.isError && available.length === 0,
  );
  const nearestBookableQ = useNearestBookableDayAfter(
    providerId,
    date,
    slotMinutes,
    slotLoadOpts,
    settings.data?.max_advance_days,
    service?.service ?? null,
    !slots.isLoading &&
      !slots.isFetching &&
      available.length === 0 &&
      !!slotDayEmptyQ.reason &&
      slotDayEmptyQ.reason.kind !== "has_slots",
  );
  const requirements = useRequirementsForService(service?.service.id);
  const required = (requirements.data ?? []).filter((r) => r.required_during_booking);
  const either = required.filter((r) => r.fulfillment_mode === "either");
  const student = resolveStudentEducationProfile({
    forWhom: recipient,
    customerProfile: savedEducation.data,
    customerFullName: profile.data?.full_name,
    familyMembers: members.data ?? [],
  });
  useEffect(() => {
    if (guardDefault("addressId")) return;
    if (!addressId && pinned.length) {
      setAddressId((pinned.find((a) => a.is_default) ?? pinned[0]).id);
    }
  }, [addressId, pinned, guardDefault]);
  useEffect(() => {
    if (!methodId && methods.data?.length)
      setMethodId((methods.data.find((m) => m.is_default) ?? methods.data[0]).id);
  }, [methodId, methods.data]);
  useEffect(() => {
    if (guardDefault("forWhom")) return;
    if ((babysitting || elderCare) && recipient === "myself") setRecipient("");
    if (!babysitting && !elderCare && !recipient) setRecipient("myself");
  }, [babysitting, elderCare, recipient, guardDefault]);
  // Elder care: one eligible family member is chosen for the customer.
  useEffect(() => {
    if (!elderCare) return;
    const all = members.data ?? [];
    const eligible = eligibleElderRecipients(all);
    // A child carried over from another service or an old booking is not listed, so not kept.
    if (
      recipient &&
      (eligible.some((m) => m.id === recipient) || !all.some((m) => m.id === recipient))
    )
      return;
    setRecipient(eligible.length === 1 ? eligible[0].id : "");
  }, [elderCare, recipient, members.data]);
  // Babysitting keeps `recipient` on the first chosen child.
  useEffect(() => {
    if (!babysitting) return;
    setRecipient(childIds[0] ?? "");
  }, [babysitting, childIds]);
  const bsTermsQ = useBabysittingTerms([providerId], babysitting);
  const bsTerms = bsTermsQ.data?.find((row) => row.provider_id === providerId) ?? null;
  const ecTermsQ = useElderCareTerms([providerId], elderCare);
  const elderCareType =
    ecTermsQ.data?.find((row) => row.provider_id === providerId)?.care_type ?? null;

  useEffect(() => {
    if (!capability) return;
    setCapabilityPick(capabilityPickFromCapability(capability));
  }, [capability?.id]);

  useEffect(() => {
    if (!tutoring || isLessonService) return;
    if (guardDefault("education")) return;
    const nextCurriculum = student.educationCurriculumId || "";
    const nextLevel = student.educationLevelId || "";
    setCurriculum(nextCurriculum);
    setLevel(nextLevel);
    setCapabilityPick((pick) => ({
      ...pick,
      curriculumId: nextCurriculum,
      levelId: nextLevel,
    }));
    userCap.current = !!initialCap;
  }, [
    tutoring,
    isLessonService,
    recipient,
    student.educationCurriculumId,
    student.educationLevelId,
    initialCap,
    guardDefault,
  ]);
  useEffect(() => {
    if (guardDefault("capabilityId")) return;
    if (tutoring && !isLessonService && !userCap.current)
      setCapId(
        pickDefaultCapabilityForEducation(
          caps.data ?? [],
          service?.service.id,
          curriculum || null,
          level || null,
        )?.id || "",
      );
  }, [tutoring, isLessonService, caps.data, service?.service.id, curriculum, level, guardDefault]);
  useEffect(() => {
    setSlot(null);
    setApplied(null);
  }, [service?.service.id, capId, hours, addressId]);
  useEffect(() => {
    if (guardDefault("supervisionMode")) return;
    setSupervisionMode("");
  }, [service?.service.id, guardDefault]);
  useEffect(() => {
    if (fixed && service?.service.fixed_start_time)
      setSlot(!slots.isFetching && !slots.isError ? (available[0] ?? null) : null);
  }, [fixed, service?.service.fixed_start_time, slots.isFetching, slots.isError, available]);
  const whenScheduleInit = useRef(false);
  useEffect(() => {
    if (step !== 1) {
      whenScheduleInit.current = false;
      return;
    }
    if (userDate.current || whenScheduleInit.current) return;
    if (firstBookableDayQ.isLoading || firstBookableDayQ.isFetching) return;
    whenScheduleInit.current = true;
    if (firstBookableDayQ.data) {
      setDate(firstBookableDayQ.data);
    }
  }, [step, firstBookableDayQ.data, firstBookableDayQ.isFetching, firstBookableDayQ.isLoading]);
  const currentSlot =
    slot && available.some((s) => +s.start === +slot.start && +s.end === +slot.end) ? slot : null;
  const { session } = useSession();
  const feeDebts = useMyFeeDebts(session?.user.id);
  const quote = buildBookingQuote({
    service: service?.service,
    rate: Number(
      service?.price_override ?? (needsRate ? packageRate.data : provider.data?.hourly_rate),
    ),
    hours: duration / 60,
    capability: capability ? capabilityForBookingQuote(capability, serviceMode) : null,
    fee: billing.data?.platform_fee ?? 25,
    vatPercent: billing.data?.vat_percent ?? 14,
    requirements: required,
    requirementChoices: choices,
    travelFee: isOnlineBooking ? 0 : Number(zone.data?.travel_fee ?? 0),
    promoDiscount: applied?.discount ?? 0,
    extraChildren: babysitting
      ? { count: Math.max(childIds.length, 1), pricePerHour: bsTerms?.extra_child_price ?? 0 }
      : null,
  });
  // Earlier unpaid cancellation fees are added to this booking by the server.
  const carriedFees = feeDebts.data?.total ?? 0;
  const amountDue = quote.total + carriedFees;
  const walletBalances = useWalletBalances();
  // The wallet is applied only to a payment that is still "pending" (cash or card).
  // An InstaPay transfer starts as "pending_review", so the server refuses the wallet there.
  const walletCapableMethods = useMemo(
    () => (methods.data ?? []).filter((m) => m.method_type !== "manual_transfer"),
    [methods.data],
  );
  const selectedManualTransfer =
    !!methodId && methods.data?.find((m) => m.id === methodId)?.method_type === "manual_transfer";
  const checkoutWalletView = walletSplitView({
    eligible:
      !isOnlineBooking &&
      amountDue > 0 &&
      !selectedManualTransfer &&
      walletCapableMethods.length > 0,
    total: amountDue,
    available: walletBalances.data?.available_amount,
    balanceFetching: walletBalances.isFetching,
    balanceOk: walletBalances.isSuccess,
  });
  const checkoutWalletSplit = checkoutWalletView.kind === "split" ? checkoutWalletView : null;
  const walletOnlyCheckout = checkoutWalletSplit?.walletOnly === true;
  const bsChildren = (members.data ?? []).filter((m) => childIds.includes(m.id));
  const recipientMemberReady = babysitting
    ? bsChildren.length > 0 &&
      bsChildren.length === childIds.length &&
      childIds.length <= sitterMaxChildren(bsTerms) &&
      bsChildren.every(
        (m) =>
          familyMemberSelectableForBabysitting(m, currentSlot?.start ?? null).ok &&
          childForSitter(m, currentSlot?.start ?? null, bsTerms).ok,
      )
    : elderCare
      ? canContinueElderRecipient(recipient, members.data ?? [])
      : canContinueForWhom({
          isBabysitting: babysitting,
          forWhom: recipient,
          members: members.data ?? [],
          startAt: currentSlot?.start ?? null,
        });
  const recipientDetailsReady = babysitting
    ? babysittingAnswersReady(bsAnswers)
    : elderCare
      ? elderCareAnswersReady(ecAnswers, service?.service.slug, elderCareType) && elderDurationReady
      : true;
  const recipientReady = recipientMemberReady && recipientDetailsReady;
  const onlineLearnerAgeIssue = isOnlineBooking
    ? onlineBookingLearnerAgeIssue(
        recipient,
        profile.data?.date_of_birth ?? null,
        members.data ?? [],
      )
    : null;
  // A parent booking for their own child under 12 confirms they will be with the child or
  // supervising; an account owner booking for themselves is 18 or older.
  const parentConfirmationMissing =
    onlineLearnerAgeIssue === "parent_supervision_required" && !parentSupervised;
  // The hint goes away once the parent confirms, or another person is chosen.
  useEffect(() => {
    if (parentConfirmationMissing) return;
    setFieldHint((hint) =>
      hint?.messageKey === "bookingUx.confirmParentSupervision" ? null : hint,
    );
  }, [parentConfirmationMissing]);
  const onlineRecipientReady =
    recipientReady && onlineLearnerReady(onlineLearnerAgeIssue, parentSupervised);
  const supervisionReady = babysitting
    ? !!babysittingSupervisionForHome(bsAnswers.homePresence)
    : !supervisionRequired || !!supervisionMode;
  const fieldHintContext = useMemo(
    () => ({
      recipientReady,
      supervisionRequired,
      supervisionReady,
      parentConfirmationMissing,
    }),
    [recipientReady, supervisionRequired, supervisionReady, parentConfirmationMissing],
  );
  const revealBookingFieldHint = useCallback((hint: BookingFieldHint) => {
    setFieldHint(hint);
    const target = BOOKING_SCREENS.indexOf(hint.screen);
    if (target >= 0) setStep(target);
  }, []);
  useEffect(() => {
    if (!fieldHint) return;
    const anchor = fieldAnchors.current.get(fieldHint.focusId);
    if (anchor) scrollAnchorIntoView(scrollRef, anchor, scrollY.current);
  }, [fieldHint, step]);
  const addressReady = checkoutAddressReady({
    addressId: isOnlineBooking ? null : addressId || null,
    hasPinnedAddress: !!selectedAddress,
    bookable,
    serviceId: eligibilityServiceId,
  });
  const addressOutside = checkoutAddressOutsideArea({
    addressId: isOnlineBooking ? null : addressId || null,
    hasPinnedAddress: !!selectedAddress,
    bookable,
    serviceId: eligibilityServiceId,
  });
  const checkoutMethods = useMemo(
    () =>
      isOnlineBooking
        ? (methods.data ?? []).filter((m) => m.method_type !== "cash")
        : (methods.data ?? []),
    [isOnlineBooking, methods.data],
  );
  const paymobOnline = resolvePaymobOnlinePaymentMethod(checkoutMethods);
  const showApplePay = !!paymobOnline && showApplePayPaymentOption(!!paymobCaps.data?.applePay);
  const showGooglePay = !!paymobOnline && showGooglePayPaymentOption(!!paymobCaps.data?.googlePay);
  const checkoutPaymentRows = useMemo((): CheckoutPaymentRow[] => {
    const rows: CheckoutPaymentRow[] = [];
    const walletRow = buildCheckoutWalletPaymentRow(
      lang,
      walletBalances.data?.available_amount ?? 0,
      t,
      checkoutWalletSplit
        ? { kind: "applied", amount: checkoutWalletSplit.walletPart }
        : selectedManualTransfer
          ? { kind: "notUsed" }
          : "available",
      selectedManualTransfer ? "instapay" : undefined,
    );
    if (walletRow) rows.push(walletRow);
    for (const m of checkoutMethods) {
      rows.push({
        id: m.id,
        title: localized(m, lang),
        subtitle:
          m.method_type === "online"
            ? t("payment.cardBrandsSubtitle")
            : m.code === "instapay"
              ? undefined
              : m.method_type === "cash"
                ? t("payment.cashVisitSubtitle")
                : undefined,
        leading:
          m.method_type === "online"
            ? cardPaymentLeading()
            : m.code === "instapay"
              ? instapayPaymentLeading()
              : cashPaymentLeading(),
      });
    }
    if (showApplePay) {
      rows.push({
        id: PAYMOB_WALLET_APPLE_PAY_METHOD_ID,
        title: t("payment.applePayLabel"),
        leading: applePayPaymentLeading(),
      });
    }
    if (showGooglePay) {
      rows.push({
        id: PAYMOB_WALLET_GOOGLE_PAY_METHOD_ID,
        title: t("payment.googlePayLabel"),
        leading: googlePayPaymentLeading(),
      });
    }
    return rows;
  }, [
    checkoutMethods,
    lang,
    showApplePay,
    showGooglePay,
    t,
    walletBalances.data?.available_amount,
    checkoutWalletSplit?.walletPart,
    selectedManualTransfer,
  ]);
  const paymentMethodReady =
    walletOnlyCheckout ||
    (!!methodId &&
      (isPaymobWalletUiMethodId(methodId)
        ? !!paymobOnline
        : !!methods.data?.some((m) => m.id === methodId)));
  const missing = isOnlineBooking
    ? onlineLessonBookMissing({
        service: !!service,
        slot: !!currentSlot && !slots.isFetching,
        tutoring,
        capability: !!capability,
        recipient: onlineRecipientReady,
      })
    : bookingScreenMissingStep(BOOKING_SCREENS[step], {
        service: !!service,
        tutoring,
        capability: !!capability,
        slot: !!currentSlot && !slots.isFetching,
        address: addressReady,
        recipient: recipientMemberReady,
        recipientDetails: recipientDetailsReady,
        supervisionRequired,
        supervision: supervisionReady,
        requirements: requirements.isSuccess && either.every((r) => !!choices[r.id]),
        payment: paymentMethodReady,
      });
  const blocked = checkoutContinueBlocked({
    servicesError: servicesQ.isError,
    bookable,
    settings,
    billingError: billing.isError,
    quoteTotal: quote.total,
    hasService: !!service,
    needsRate,
    packageRate,
    capsError: tutoring && caps.isError && !(caps.data?.length ?? 0),
    addressId: isOnlineBooking ? null : addressId || null,
    serviceId: eligibilityServiceId,
  });
  const loading =
    servicesQ.isLoading ||
    bookable.isLoading ||
    settings.isLoading ||
    billing.isLoading ||
    (needsRate && packageRate.isLoading);
  const onScheduleStep = BOOKING_SCREENS[step] === "when";
  const slotsLoadFailed = onScheduleStep && readFailed(slots);
  const reason = bookingDisabledReason({
    step: missing ?? "summary",
    allowed: !missing,
    submitting: busy,
    loading,
    error: !!blocked || slotsLoadFailed,
    hasDate: true,
    hasSlots: available.length > 0,
    hasAddress: isOnlineBooking || !!addressId,
    addressOutside,
    hasRecipient: recipientMemberReady,
    hasRecipientDetails: recipientDetailsReady,
    parentConfirmationMissing,
    hasSupervision: supervisionReady,
    supervisionRequired,
    lessonService: isLessonService,
  });
  async function submit() {
    if (submitting.current || missing || blocked || !service || !currentSlot) return;
    void logFamyEvent("start_booking");
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (createdId.current) {
        router.replace({ pathname: "/booking/[id]", params: { id: createdId.current } });
        return;
      }
      const { data: clashes, error: clashError } = await supabase.rpc("provider_busy_ranges", {
        p_provider_id: providerId,
        p_from: currentSlot.start.toISOString(),
        p_to: currentSlot.end.toISOString(),
      });
      if (clashError) throw clashError;
      if (clashes?.length) {
        setRefusedSlots((rows) => rememberRefusedBookingSlot(rows, currentSlot));
        setSlot(null);
        setStep(1);
        setError(t("bookFlow.slotTaken"));
        await slots.refetch();
        return;
      }
      // The server adds unpaid fees when it creates the booking: make sure the total shown
      // is still right before confirming.
      const fees = await feeDebts.refetch();
      if (fees.isError || !fees.data) {
        setError(t("bookFlow.feesCheckFailed"));
        return;
      }
      if (fees.data.total !== carriedFees) {
        setError(t("bookFlow.feesChanged"));
        return;
      }
      let promoToUse = applied;
      if (tutoring && capability && isOnlineBooking && service) {
        const freshCaps = await caps.refetch();
        const resolved = await resolveOnlineLessonRefreshBeforeSubmit({
          refetch: freshCaps,
          capabilityId: capability.id,
          previousCapability: capability,
          mode: serviceMode,
          eligibleCaps: onlineTeachingCapabilities,
          appliedPromo: applied,
          validatePromo: (code, subtotal) =>
            validatePromoCode(code, service.service.id, subtotal, serviceMode),
        });
        if (!resolved.proceed) {
          setApplied(resolved.promo);
          promoToUse = resolved.promo;
          setError(
            resolved.notice === "load_failed"
              ? t("bookFlow.capabilityRefreshFailed")
              : resolved.notice === "capability_unavailable"
                ? t("bookFlow.rebookDropped.capabilityUnavailable")
                : resolved.notice === "promo_invalidated"
                  ? t("bookFlow.promoError.min_total")
                  : t("bookFlow.sessionPriceChanged"),
          );
          return;
        }
        promoToUse = resolved.promo;
        setApplied(resolved.promo);
      }
      const payload = buildBookingRequest({
        providerId,
        serviceId: service.service.id,
        addressId: isOnlineBooking ? null : addressId,
        serviceMode,
        forWhom: recipient,
        start: currentSlot.start,
        end: currentSlot.end,
        promoStatus: promoToUse ? "applied" : "idle",
        appliedPromoId: promoToUse?.id ?? null,
        notes,
        eitherRequirements: either,
        requirementChoices: choices,
        selectedCapability: capability,
        supervisionMode: isOnlineBooking
          ? onlineBookingSupervisionMode(onlineLearnerAgeIssue, parentSupervised)
          : babysitting
            ? babysittingSupervisionForHome(bsAnswers.homePresence)
            : supervisionRequired && isSupervisionMode(supervisionMode)
              ? supervisionMode
              : null,
        children: babysitting ? childIds : null,
        babysittingDetails: babysitting ? buildBabysittingDetails(bsAnswers, childIds) : null,
        elderCareDetails: elderCare
          ? buildElderCareDetails(ecAnswers, service?.service.slug ?? null, elderCareType)
          : null,
      });
      idempotency.current = resolveIdempotencyKey(
        idempotency.current,
        bookingSubmissionFingerprint(payload),
        randomUUID,
      );
      // Resolve the payment method before creating the booking: it can disappear after a refetch.
      const checkoutMethod = isOnlineBooking
        ? null
        : walletOnlyCheckout
          ? resolveWalletOnlyPaymentMethod(walletCapableMethods)
          : resolveCheckoutPaymentMethod(methodId, methods.data, paymobOnline);
      if (!isOnlineBooking && !checkoutMethod) {
        setError(t("bookFlow.paymentMethodUnavailable"));
        return;
      }
      const booking = await create.mutateAsync({
        ...payload,
        idempotency_key: idempotency.current.key,
      });
      createdId.current = booking.id;
      if (checkoutMethod) {
        const walletChannel = paymobChannelForUiMethodId(methodId);
        const method = checkoutMethod;
        const paymobChannel = walletChannel ?? "card";
        await stashPayment(booking.id, {
          paymentMethodId: method.id,
          methodType: method.method_type,
          ...(paymobChannel !== "card" ? { paymobChannel } : {}),
        });
      }
      let educationWarning = false;
      if (
        shouldPersistEducationAfterBookingSuccess({
          bookingSucceeded: true,
          isTutoring: tutoring,
          saveForNextTime: saveSchool,
          draft: { educationCurriculumId: curriculum || null, educationLevelId: level || null },
          saved: student,
        })
      ) {
        try {
          await saveEducation.save({
            forWhom: recipient,
            education_curriculum_id: curriculum || null,
            education_level_id: level || null,
          });
        } catch {
          educationWarning = true;
        }
      }
      let paymentWarning = false;
      // Server refusal code (teacher has not accepted yet / booking closed), shown as is.
      let paymentBlockedCode: string | null = null;
      if (checkoutMethod) {
        const walletChannel = paymobChannelForUiMethodId(methodId);
        const method = checkoutMethod;
        const paymobChannel = walletChannel ?? "card";
        const paymentPlan = planPostCreatePayment(booking, method);
        if (paymentPlan.action === "create_now") {
          try {
            const payment = await createPayment.mutateAsync({
              bookingId: booking.id,
              paymentMethodId: method.id,
              methodType: method.method_type,
            });
            await clearPayment(booking.id);
            let captured = false;
            // InstaPay waits for a receipt review, so the wallet never applies to it.
            if (method.method_type !== "manual_transfer") {
              const { data: walletApply, error: walletApplyError } = await supabase.rpc(
                "customer_apply_wallet_at_checkout",
                { p_payment_id: payment.id },
              );
              if (walletApplyError) throw walletApplyError;
              captured = walletCheckoutCaptured(
                walletApply as { paid_via_wallet_only?: boolean; card_amount?: number },
              );
            }
            if (method.method_type === "online" && !captured) {
              await startPaymob(booking.id, payment.id, paymobChannel);
            }
          } catch (paymentError) {
            // The booking exists; its page lets the customer finish or retry the payment.
            // Closing the card sheet is the customer's choice, not a failure.
            const cancelled =
              paymentError instanceof Error && paymentError.message === "checkout_cancelled";
            if (!cancelled) {
              captureMobileSentryException(paymentError, { stage: "booking_checkout_payment" });
              paymentWarning = true;
              if (paymentBlockMessage(paymentError)) {
                const text = (paymentError as { message?: string } | null)?.message ?? "";
                paymentBlockedCode = text.includes("BOOKING_NOT_PAYABLE_YET")
                  ? "BOOKING_NOT_PAYABLE_YET"
                  : "BOOKING_CLOSED";
              }
            }
          }
        }
      }
      hapticSuccess();
      router.replace({
        pathname: "/booking/[id]",
        params: {
          id: booking.id,
          created: "1",
          educationWarning: educationWarning ? "1" : "0",
          paymentWarning: paymentBlockedCode ?? (paymentWarning ? "1" : "0"),
        },
      });
    } catch (e) {
      if (createdId.current) {
        router.replace({ pathname: "/booking/[id]", params: { id: createdId.current } });
        return;
      }
      setError(getBookingErrorMessage(e, (k) => t(k)));
      setPhoneNeedsVerify(
        e instanceof BookingError && (e.code === "PHONE_UNVERIFIED" || e.code === "PHONE_REQUIRED"),
      );
      if (e instanceof BookingError && isSlotStaleBookingError(e.code) && currentSlot) {
        setRefusedSlots((rows) => rememberRefusedBookingSlot(rows, currentSlot));
        setSlot(null);
        setStep(1);
        await slots.refetch();
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const memberLabel = (m: { full_name: string | null; date_of_birth?: string | null }) => {
    const age = m.date_of_birth ? memberAgeTranslation(m.date_of_birth) : null;
    return joinUiParts(
      [m.full_name ?? "", age ? t(age.key, { count: age.count }) : ""].filter(Boolean),
      lang,
    );
  };
  const recipientUI = (
    <View
      ref={registerFieldAnchor("booking-recipient")}
      nativeID="booking-recipient"
      style={{ gap: 12 }}
    >
      {elderCare ? (
        <>
          <Choices
            label={t("elderCareBooking.recipientTitle")}
            value={recipient}
            onChange={(v) => {
              touch("forWhom");
              setRecipient(v);
            }}
            options={eligibleElderRecipients(members.data ?? []).map((m) => ({
              value: m.id,
              label: memberLabel(m),
            }))}
          />
          <Button
            variant="secondary"
            label={t("customerBooking.addMember")}
            onPress={() => setInlineForm("member")}
          />
          <ElderCareBookingDetails
            serviceSlug={service?.service.slug}
            answers={ecAnswers}
            onAnswers={setEcAnswers}
            providerCareType={elderCareType}
          />
        </>
      ) : babysitting ? (
        <BabysittingBookingDetails
          members={(members.data ?? []).filter(
            // Children with no birth date stay visible (disabled, "add their birth date");
            // adults and out-of-range ages are not offered.
            (m) =>
              !m.date_of_birth ||
              familyMemberSelectableForBabysitting(m, currentSlot?.start ?? null).ok ||
              childIds.includes(m.id),
          )}
          memberLabel={memberLabel}
          childIds={childIds}
          onChildIds={(ids) => {
            touch("forWhom");
            setChildIds(ids);
          }}
          answers={bsAnswers}
          onAnswers={setBsAnswers}
          terms={bsTerms}
          startAt={currentSlot?.start ?? null}
        />
      ) : (
        <LessonRecipientChoices
          value={recipient}
          onChange={(v) => {
            touch("forWhom");
            setRecipient(v);
          }}
          members={members.data ?? []}
        />
      )}
      <QueryState query={members} empty={babysitting && !members.data?.length} />
      {!elderCare ? (
        <Button
          variant="secondary"
          label={t("customerBooking.addMember")}
          onPress={() => setInlineForm("member")}
        />
      ) : null}
      {supervisionRequired && !elderCare && !babysitting && (
        <View ref={registerFieldAnchor("booking-supervision")} collapsable={false}>
          <SupervisionModeChoices
            value={supervisionMode}
            onChange={(mode) => {
              touch("supervisionMode");
              setSupervisionMode(mode);
            }}
          />
        </View>
      )}
      {isOnlineBooking && recipient === "myself" && !profile.data?.date_of_birth ? (
        <OwnBirthDateForm
          onSave={async (dob) => {
            const userId = session?.user.id;
            if (!userId) return;
            const { error } = await supabase
              .from("profiles")
              .update({ date_of_birth: dob })
              .eq("id", userId);
            if (error) throw error;
            await profile.refetch();
          }}
        />
      ) : null}
      {isOnlineBooking && onlineLearnerAgeIssue === "age_minimum" ? (
        <Text tone="danger">{t("bookFlow.errors.ONLINE_AGE_MINIMUM")}</Text>
      ) : null}
      {isOnlineBooking && onlineLearnerAgeIssue === "parent_supervision_required" ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: parentSupervised }}
          accessibilityLabel={t("onlineWeb.request.parentSupervision")}
          onPress={() => setParentSupervised((v) => !v)}
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: space.sm,
            padding: space.md,
            minHeight: 44,
            borderRadius: radius.lg,
            ...(parentSupervised
              ? selectionControl.selected
              : { backgroundColor: colors.surface2 }),
          }}
        >
          <Text size="xxl">{parentSupervised ? "☑" : "☐"}</Text>
          <View style={{ flex: 1, gap: 4 }}>
            <Text weight="bold">{t("onlineWeb.request.parentSupervision")}</Text>
            <Text tone="muted" size="sm">
              {t("onlineWeb.request.parentSupervisionHint")}
            </Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
  // When the provider or the price can't load, show one clear error and one retry: no empty
  // name, no "0، 0 حجز", no NaN total (issue 801).
  const loadFailed =
    readFailed(provider) ||
    readFailed(servicesQ) ||
    readFailed(billing) ||
    (provider.isSuccess && !provider.data);
  if (loadFailed) {
    return (
      <Page
        header={<CustomerPageHeader title={t("bookFlow.loadFailedTitle")} onBack={goBackStep} />}
        title={t("bookFlow.loadFailedTitle")}
      >
        <View style={[ui.card, { gap: space.md }]}>
          <Text>{t("bookFlow.loadFailedBody")}</Text>
          <Button
            label={t("common.retry")}
            onPress={() => {
              void provider.refetch();
              void servicesQ.refetch();
              void billing.refetch();
              void bookable.refetch();
              void settings.refetch();
            }}
          />
        </View>
      </Page>
    );
  }
  // Lessons only ask "where" on step 3; babysitting asks where and for whom (issue 799).
  const providerFirstName = provider.data?.profile.full_name?.split(" ")[0] || "";
  // Until the provider (and so the name) has loaded, never render «من ؟» or a half-empty card.
  const providerPending = !provider.data;
  const stepTitleKey =
    BOOKING_SCREENS[step] === "service" && !providerFirstName
      ? "customerBooking.titles.serviceNoName"
      : BOOKING_SCREENS[step] === "whereWho" && tutoring
        ? "customerBooking.titles.where"
        : BOOKING_SCREENS[step] === "whereWho" && babysitting
          ? "customerBooking.titles.whereChildren"
          : BOOKING_SCREENS[step] === "review"
            ? "bookFlow.summaryTitle"
            : `customerBooking.titles.${BOOKING_SCREENS[step]}`;
  const quranLesson = service?.service.category?.slug === "quran";
  const lessonCtaKey = (screen: (typeof BOOKING_SCREENS)[number], reviewing: boolean) =>
    screen === "when" && !reviewing && tutoring
      ? quranLesson
        ? "bookFlow.ctaConfirmQuranLesson"
        : "bookFlow.ctaConfirmLesson"
      : bookingScreenPrimaryCtaKey(screen, reviewing, isOnlineBooking);
  return (
    <Page
      scrollViewRef={scrollRef}
      onScrollOffset={(y) => {
        scrollY.current = y;
      }}
      header={
        <BookingStepHeader
          step={step + 1}
          total={isOnlineBooking ? ONLINE_LESSON_BOOK_STEPS : 4}
          color={colors.brand}
          onBack={goBackStep}
        />
      }
      title={t(stepTitleKey, {
        name: provider.data?.profile.full_name?.split(" ")[0] || "",
      })}
      footer={(() => {
        const ctaLabel = t(
          isOnlineBooking && isOnlineRequestStep(step, isOnlineBooking)
            ? "onlineLesson.requestLesson"
            : step === 3
              ? "mobileBooking.confirmBooking"
              : lessonCtaKey(BOOKING_SCREENS[step], editing),
        );
        const onCta = () => {
          setError("");
          if (missing || blocked) {
            if (missing) {
              // One next action: the footer button takes the user to the missing step.
              const target = BOOKING_SCREENS.indexOf(bookingScreenForStep(missing, tutoring));
              if (target >= 0 && target !== step) {
                setFieldHint(null);
                setStep(target);
                return;
              }
              const hint = bookingFieldHintForStep(missing, tutoring, fieldHintContext);
              if (hint) revealBookingFieldHint(hint);
            }
            return;
          }
          if (isOnlineRequestStep(step, isOnlineBooking) || step === 3) void submit();
          else {
            setFieldHint(null);
            const last = isOnlineBooking ? ONLINE_LESSON_BOOK_STEPS - 1 : 3;
            setStep(editing ? last : Math.min(step + 1, last));
            setEditing(false);
          }
        };
        const ctaDisabled =
          busy ||
          loading ||
          providerPending ||
          (tutoring && step === 0 && (!hasApprovedCapabilities || caps.isLoading));
        const missingReason = reason && !busy ? t(reason) : "";
        // One row: the total on the start side, a compact button on the end side.
        // The reason the button is disabled gets its own full-width line above the bar.
        return (
          <>
            {missingReason ? (
              <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
                {missingReason}
              </Text>
            ) : null}
            <StickyPriceBar
              priceLabel={t("mobile.price.total")}
              priceValue={
                <Text size="xxl" weight="heavy" tone="brand" style={moneyTextStyle(lang)}>
                  {loading
                    ? t("common.loading")
                    : tutoring && !capability
                      ? t("customerBooking.tutoringPrice")
                      : Number.isFinite(amountDue)
                        ? money(amountDue, lang)
                        : t("bookFlow.dash")}
                </Text>
              }
              caption={t("bookFlow.totalIncludesFees")}
              ctaLabel={ctaLabel}
              ctaTestID="booking-step-continue"
              ctaLoading={busy}
              ctaAppearDisabled={!!missing || !!blocked}
              ctaDisabled={ctaDisabled}
              onCta={onCta}
            />
          </>
        );
      })()}
      queries={[
        provider,
        servicesQ,
        addresses,
        bookable,
        settings,
        slots,
        requirements,
        methods,
        billing,
      ]}
    >
      <BookingStepTitle
        title={t(stepTitleKey, { name: providerFirstName })}
        chip={
          service
            ? joinUiParts([localized(service.service, lang), providerFirstName], lang)
            : undefined
        }
        chipColor={serviceColorForCategory(service?.service.category?.slug)}
        chipTextColor={serviceAccentForCategory(service?.service.category?.slug)}
      />
      <FeeDebtBanner />
      <QueryState query={provider} skeleton="detail" />
      <QueryState query={servicesQ} />
      <QueryState query={bookable} />
      <QueryState query={settings} />
      <QueryState query={billing} />
      {needsRate && <QueryState query={packageRate} />}
      <RebookPrefillNoticeList notices={rebookNotices} />
      {!isOnlineBooking && !pinned.length && !addresses.isLoading && (
        <>
          <Text>{t("customerHome.addressHint")}</Text>
          <Button label={t("addresses.addAddress")} onPress={() => setInlineForm("address")} />
        </>
      )}
      {step === 0 && !isOnlineBooking && (
        <>
          <View
            ref={registerFieldAnchor("booking-services")}
            nativeID="booking-services"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              padding: 12,
              borderRadius: radius.card,
              backgroundColor: colors.surface,
              ...shadow.card,
            }}
          >
            <Avatar
              raw={provider.data?.profile.avatar_url}
              avatarStyle={provider.data?.profile.avatar_style}
              name={provider.data?.profile.full_name ?? undefined}
              size={48}
              round
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text weight="heavy">{provider.data?.profile.full_name}</Text>
              <Text size="xs" tone="muted">
                {Number(provider.data?.ratings?.rating_count ?? 0) > 0 ? (
                  <>
                    <Star size={12} color={colors.warning} />{" "}
                    {providerRatingSummary(
                      Number(provider.data?.ratings?.rating_avg ?? 0),
                      t("customerBooking.jobs", {
                        count: provider.data?.ratings?.rating_count ?? 0,
                        countLabel: String(provider.data?.ratings?.rating_count ?? 0),
                      }),
                      lang,
                    )}
                  </>
                ) : (
                  // A teacher with no reviews yet is new, not "0.0" (issue 799).
                  t("providerPage.newOnFamy")
                )}
              </Text>
            </View>
          </View>
          <Text weight="bold">{t("search2.service")}</Text>
          {fieldHint?.focusId === "booking-services" ? (
            <Text tone="danger">{t(fieldHint.messageKey)}</Text>
          ) : null}
          {services.map((s) => (
            <BookingServiceCard
              key={s.service.id}
              selected={s.service.id === service?.service.id}
              title={localized(s.service, lang)}
              subtitle={(() => {
                // Same subtitles as web book.$providerId ServiceCard.
                if (isFixedPackage(s.service))
                  return t(packageLabel(s.service, lang).key, packageLabel(s.service, lang).values);
                if (isTutoringCategorySlug(s.service.category?.slug)) {
                  const prices = (allCaps.data ?? [])
                    .filter((c) => c.serviceId === s.service.id)
                    .map((c) => capabilitySessionPriceFromOption(c, serviceMode));
                  return prices.length
                    ? t("customerBooking.tutoringFrom", {
                        price: customerNumber(Math.min(...prices), lang),
                      })
                    : t("customerBooking.tutoringPrice");
                }
                return `${customerNumber(Number(s.price_override ?? provider.data?.hourly_rate ?? 0), lang)} ${t("pricePicker.hourUnit")}`;
              })()}
              trailing={
                isFixedPackage(s.service) && s.price_override != null
                  ? money(Number(s.price_override), lang)
                  : undefined
              }
              icon={
                isTutoringCategorySlug(s.service.category?.slug) ? (
                  <BookOpen size={22} color={colors.brand} />
                ) : isFixedPackage(s.service) ? (
                  <Clock size={22} color={colors.brand} />
                ) : (
                  <UserRound size={22} color={colors.brand} />
                )
              }
              onPress={() => {
                setServiceId(s.service.id);
                setCapId("");
                userCap.current = false;
                setChoices({});
                const def = defaultElderCareDurationHours(
                  s.service.category?.slug === "elderly-care" ? s.service.slug : null,
                );
                if (def != null) setHours(def);
              }}
            >
              {!isFixedPackage(s.service) && !isTutoringCategorySlug(s.service.category?.slug)
                ? (() => {
                    const elderStepper =
                      s.service.category?.slug === "elderly-care"
                        ? elderCareHourlyStepperConfig(s.service.slug)
                        : null;
                    const stepper = elderStepper ?? { min: 2, max: 8, step: 2 };
                    if (s.service.category?.slug === "elderly-care" && !elderStepper) return null;
                    const selected = s.service.id === service?.service.id;
                    if (!selected) return null;
                    return (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                        <Button
                          variant="secondary"
                          label={t("mobileBooking.less")}
                          disabled={hours <= stepper.min}
                          onPress={() =>
                            setHours(
                              normalizeElderCareDurationHours(
                                Math.max(stepper.min, hours - stepper.step),
                                s.service.slug,
                              ),
                            )
                          }
                        />
                        <Text weight="heavy" style={{ flex: 1, textAlign: "center" }}>
                          {t("customerBooking.duration", bookingHoursDurationParams(hours, lang))}
                        </Text>
                        <Button
                          variant="secondary"
                          label={t("mobileBooking.more")}
                          disabled={hours >= stepper.max}
                          onPress={() =>
                            setHours(
                              normalizeElderCareDurationHours(
                                Math.min(stepper.max, hours + stepper.step),
                                s.service.slug,
                              ),
                            )
                          }
                        />
                      </View>
                    );
                  })()
                : null}
            </BookingServiceCard>
          ))}
          {tutoring ? (
            <>
              {recipientUI}
              <QueryState query={caps} empty={!hasApprovedCapabilities} />
              {service?.service.id ? (
                <TutoringCapabilityCascade
                  serviceId={service.service.id}
                  serviceSlug={service.service.slug}
                  serviceMode={serviceMode}
                  capabilities={caps.data ?? []}
                  pick={capabilityPick}
                  capabilityId={capId}
                  onPickChange={(next, source) => {
                    setCapabilityPick(next);
                    setCurriculum(next.curriculumId);
                    setLevel(next.levelId);
                    if (source !== "normalize") {
                      userCap.current = true;
                      setCapId("");
                    }
                  }}
                  onCapabilityChange={(id) => {
                    userCap.current = true;
                    setCapId(id);
                  }}
                />
              ) : null}
              {!isLessonService ? (
                <Choices
                  layout="cards"
                  label={t("mobileBooking.saveSchool")}
                  value={saveSchool ? "yes" : "no"}
                  onChange={(v) => setSaveSchool(v === "yes")}
                  options={[
                    { value: "yes", label: t("mobileBooking.yes") },
                    { value: "no", label: t("mobileBooking.no") },
                  ]}
                />
              ) : null}
            </>
          ) : fixed ? (
            <Text>
              {t(
                packageLabel(service!.service, lang).key,
                packageLabel(service!.service, lang).values,
              )}
            </Text>
          ) : null}
        </>
      )}
      {isOnlineWhenStep(step, isOnlineBooking) && (
        <>
          {isOnlineBooking && tutoring ? recipientUI : null}
          {fieldHint?.focusId === "booking-recipient" ? (
            <Text tone="danger">{t(fieldHint.messageKey)}</Text>
          ) : null}
          {isOnlineBooking && service ? (
            <Text weight="bold">
              {localized(service.service, lang)} · {provider.data?.profile.full_name?.split(" ")[0]}
            </Text>
          ) : null}
          {!isOnlineBooking ? (
            <BookingVisitRequirements
              supervisionRequired={supervisionRequired}
              requirements={requirements.data ?? []}
              supervisionChosen={!!supervisionMode}
            />
          ) : null}
          {fieldHint?.focusId === "booking-schedule" ? (
            <Text tone="danger">{t(fieldHint.messageKey)}</Text>
          ) : null}
          <View ref={registerFieldAnchor("booking-schedule")} nativeID="booking-schedule">
            <CustomerBookingWhen
              providerId={providerId}
              serviceId={service?.service.id ?? ""}
              addressId={isOnlineBooking ? "" : addressId}
              service={service?.service ?? {}}
              durationMinutes={duration || 120}
              maxAdvanceDays={settings.data?.max_advance_days}
              cairoTime
              locale={locale}
              date={date}
              selected={currentSlot}
              slots={available}
              loading={
                slots.isLoading ||
                slots.isFetching ||
                (firstBookableDayQ.isFetching && !userDate.current)
              }
              error={slots.isError}
              onRetry={() => slots.refetch()}
              slotEmptyReason={slotDayEmptyQ.reason}
              nearestBookableDay={nearestBookableQ.data ?? null}
              nearestDayLoading={nearestBookableQ.isFetching}
              onOpenNearestDay={
                nearestBookableQ.data
                  ? () => {
                      userDate.current = true;
                      setDate(nearestBookableQ.data!);
                      setSlot(null);
                    }
                  : undefined
              }
              onDateChange={(day) => {
                userDate.current = true;
                setDate(day);
                setSlot(null);
              }}
              onTimeChange={setSlot}
              refusedSlots={refusedSlots}
              slotsDataUpdatedAt={slots.dataUpdatedAt}
            />
          </View>
          {isOnlineBooking ? (
            <Field
              label={t("onlineLesson.noteOptional")}
              value={notes}
              onChangeText={setNotes}
              multiline
            />
          ) : null}
        </>
      )}
      {step === 2 && (
        <>
          {!isOnlineBooking ? (
            <>
              <QueryState query={addresses} empty={!pinned.length} />
              {fieldHint?.focusId === "booking-addresses" ? (
                <Text tone="danger">{t(fieldHint.messageKey)}</Text>
              ) : null}
              <View
                ref={registerFieldAnchor("booking-addresses")}
                nativeID="booking-addresses"
                style={{ gap: space.md }}
              >
                <Choices
                  layout="cards"
                  label={t("bookingUx.chooseAddress")}
                  value={addressId}
                  onChange={(v) => {
                    touch("addressId");
                    setAddressId(v);
                    setSlot(null);
                  }}
                  options={pinned.map((a) => ({
                    value: a.id,
                    label: joinUiParts(
                      [a.area ? customerAreaLabel(a.area, t) : "", a.street, a.building].filter(
                        Boolean,
                      ) as string[],
                      lang,
                    ),
                  }))}
                />
                <Button
                  variant="secondary"
                  label={t("addresses.addAddress")}
                  onPress={() => setInlineForm("address")}
                />
              </View>
              <QueryState
                query={bookable}
                empty={addressOutside}
                emptyKey="bookingUx.outsideArea"
              />
            </>
          ) : null}
          {fieldHint?.focusId === "booking-recipient" ? (
            <Text tone="danger">{t(fieldHint.messageKey)}</Text>
          ) : null}
          {fieldHint?.focusId === "booking-supervision" ? (
            <Text tone="danger">{t(fieldHint.messageKey)}</Text>
          ) : null}
          {!tutoring && recipientUI}
          <QueryState query={requirements} />
          {required.map((r) => (
            <CustomerQuestionBlock key={r.id} title={lang === "ar" ? r.name_ar : r.name_en}>
              {r.fulfillment_mode === "either" ? (
                <Choices
                  layout="cards"
                  label={t("bookingUx.chooseRequirements")}
                  value={choices[r.id] || ""}
                  onChange={(v) =>
                    setChoices((c) => ({ ...c, [r.id]: v as "customer" | "provider" }))
                  }
                  options={[
                    { value: "customer", label: t("mobileBooking.customerProvides") },
                    {
                      value: "provider",
                      label: joinUiParts(
                        [t("mobileBooking.providerProvides"), money(r.provider_extra_fee, lang)],
                        lang,
                      ),
                    },
                  ]}
                />
              ) : (
                <Text>
                  {t(
                    r.fulfillment_mode === "provider"
                      ? "mobileBooking.providerProvides"
                      : "mobileBooking.customerProvides",
                  )}
                </Text>
              )}
            </CustomerQuestionBlock>
          ))}
          <Field label={t("setup.notes")} value={notes} onChangeText={setNotes} multiline />
        </>
      )}
      {(step === 3 || isOnlineRequestStep(step, isOnlineBooking)) && (
        <>
          <FirstLessonGuaranteePromise categorySlug={service?.service.category?.slug} />
          <View style={styles.reviewSummary} testID="review-summary">
            <Avatar
              raw={provider.data?.profile.avatar_url}
              avatarStyle={provider.data?.profile.avatar_style}
              name={provider.data?.profile.full_name ?? undefined}
              size={48}
              round
            />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text weight="bold">
                {joinUiParts([providerFirstName, localized(service?.service, lang)], lang)}
              </Text>
              <Text size="caption" tone="muted">
                {currentSlot ? bookingSummaryDateTime(currentSlot.start, lang) : t("bookFlow.dash")}
              </Text>
            </View>
            <Pressable
              testID="review-edit-when"
              accessibilityRole="button"
              accessibilityLabel={`${t("common.edit")} ${t("bookFlow.rowDate")}`}
              onPress={() => {
                setEditing(true);
                setStep(1);
              }}
              style={{
                minWidth: 44,
                minHeight: 44,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Text size="sm" tone="brand" weight="bold">
                {t("common.edit")}
              </Text>
            </Pressable>
          </View>
          <View style={styles.reviewCard}>
            {[
              {
                label: t("bookFlow.stepName.service"),
                value: joinUiParts(
                  [
                    localized(service?.service, lang),
                    capability
                      ? t("bookFlow.sessionLine", { minutes: String(capability.durationMin) })
                      : fixed
                        ? t(
                            packageLabel(service!.service, lang).key,
                            packageLabel(service!.service, lang).values,
                          )
                        : t("customerBooking.duration", bookingHoursDurationParams(hours, lang)),
                  ],
                  lang,
                ),
                step: 0,
              },
              ...(isOnlineBooking
                ? []
                : [
                    {
                      label: t("bookFlow.rowAddress"),
                      value: reviewAddressLine,
                      step: 2,
                    },
                  ]),
              {
                label: babysitting
                  ? t("customerBooking.childrenLabel")
                  : t("customerBooking.recipient"),
                value: babysitting
                  ? joinUiParts(
                      childIds
                        .map((id) => members.data?.find((m) => m.id === id)?.full_name ?? "")
                        .filter(Boolean),
                      lang,
                    )
                  : recipient === "myself"
                    ? t("bookFlow.forWhomMyself")
                    : members.data?.find((m) => m.id === recipient)?.full_name,
                step: tutoring ? 0 : 2,
              },
              ...(babysitting
                ? babysittingAnswerSummaryRows(bsAnswers, t, (parts) =>
                    joinUiParts(parts, lang),
                  ).map((row) => ({ ...row, step: 2 }))
                : supervisionRequired && isSupervisionMode(supervisionMode)
                  ? [
                      {
                        label: t("bookFlow.supervision.label"),
                        value: supervisionModeOptionLabel(supervisionMode, t),
                        step: tutoring ? 0 : 2,
                      },
                    ]
                  : []),
              ...(notes ? [{ label: t("bookFlow.rowNotes"), value: notes, step: 2 }] : []),
            ].map((row, index, rows) => (
              <View
                key={row.label}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 10,
                  borderBottomWidth: index === rows.length - 1 ? 0 : 1,
                  borderBottomColor: colors.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text size="xs" tone="muted">
                    {row.label}
                  </Text>
                  <Text weight="bold">{row.value}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t("common.edit")} ${row.label}`}
                  onPress={() => {
                    setEditing(true);
                    setStep(row.step);
                  }}
                  style={{ minWidth: 44, minHeight: 44, justifyContent: "center" }}
                >
                  <Text size="sm" tone="brand" weight="bold">
                    {t("common.edit")}
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
          <CustomerPreparationNotesSection
            notes={service?.preparation_notes}
            providerServiceId={service?.id}
          />
          <View style={[styles.reviewCard, { gap: space.sm, paddingVertical: space.md }]}>
            {Object.entries({
              subtotal: quote.baseSubtotal,
              extra_children: quote.extraChildrenTotal,
              platform_fee: quote.fee,
              vat: quote.vat,
              extras_total: quote.extrasTotal,
              travel_fee: quote.travelFee,
              discount: applied?.discount ?? 0,
              carried_fees: carriedFees,
              total: amountDue,
            })
              .filter(
                ([key, v]) =>
                  ![
                    "extra_children",
                    "extras_total",
                    "travel_fee",
                    "discount",
                    "carried_fees",
                  ].includes(key) || Number(v) > 0,
              )
              .map(([key, v]) => (
                <View
                  key={key}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    ...(key === "total"
                      ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 }
                      : {}),
                  }}
                >
                  <Text
                    style={{ flex: 1 }}
                    weight={key === "total" ? "heavy" : "regular"}
                    tone={key === "total" ? "default" : "muted"}
                  >
                    {key === "subtotal"
                      ? capability
                        ? t("bookFlow.sessionLine", { minutes: String(capability.durationMin) })
                        : fixed
                          ? t("packages.fixedPrice")
                          : t("customerBooking.rateLine", {
                              rate: money(quote.baseSubtotal / (duration / 60), lang),
                              ...bookingHoursDurationParams(hours, lang),
                            })
                      : key === "extra_children"
                        ? t("babysittingBooking.extraChildrenLine", {
                            price: money(Number(bsTerms?.extra_child_price ?? 0), lang),
                            ...bookingHoursDurationParams(duration / 60, lang),
                          })
                        : t(
                            {
                              platform_fee: "bookFlow.serviceFee",
                              vat: "customerRound2.vat",
                              extras_total: "bookFlow.extrasTotal",
                              travel_fee: "bookFlow.travelFee",
                              discount: "bookFlow.promoDiscount",
                              carried_fees: "bookFlow.carriedFees",
                              total: "bookFlow.total",
                            }[key] ?? `mobile.price.${key}`,
                          )}
                  </Text>
                  <Text
                    size={key === "total" ? "xxl" : "body"}
                    weight={key === "total" ? "heavy" : "regular"}
                    tone={key === "total" ? "brand" : "default"}
                    style={moneyTextStyle(lang)}
                  >
                    {key === "discount" ? "-" : ""}
                    {money(v, lang)}
                  </Text>
                </View>
              ))}
            {checkoutWalletSplit ? (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <Text style={{ flex: 1 }} tone="muted">
                    {t("bookFlow.walletFromCheckout")}
                  </Text>
                  <Text tone="default" style={moneyTextStyle(lang)}>
                    −{money(checkoutWalletSplit.walletPart, lang)}
                  </Text>
                </View>
                {!checkoutWalletSplit.walletOnly ? (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Text style={{ flex: 1 }} weight="heavy">
                      {t("bookFlow.walletRemainder")}
                    </Text>
                    <Text weight="heavy" style={moneyTextStyle(lang)}>
                      {money(checkoutWalletSplit.cardPart, lang)}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
          {(walletBalances.data?.available_amount ?? 0) > 0 &&
          (isOnlineBooking || walletOnlyCheckout) ? (
            <View
              testID="pay-wallet"
              style={[
                ui.card,
                {
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: space.lg,
                },
              ]}
            >
              <Text weight="heavy">{t("bookFlow.walletBalanceLabel")}</Text>
              <Text weight="bold" style={moneyTextStyle(lang)}>
                {t("bookFlow.walletAvailable", {
                  amount: money(walletBalances.data?.available_amount ?? 0, lang),
                })}
              </Text>
            </View>
          ) : null}
          {isOnlineBooking ? (
            <>
              <Text size="sm" tone="muted">
                {t("wallet.refundDisclosure")}
              </Text>
              <Text size="sm" tone="muted">
                {t("onlineLesson.requestHint", {
                  role:
                    service?.service.category?.slug === "quran"
                      ? t("onlineLesson.requestHintRoleQuran")
                      : t("onlineLesson.requestHintRoleTeacher"),
                })}
              </Text>
            </>
          ) : null}
          {policyLine ? (
            <Text size="sm" weight="bold" accessibilityRole="text">
              {t(policyLine.key, policyLine.params)}
            </Text>
          ) : null}
          {!isOnlineBooking && !walletOnlyCheckout ? (
            <QueryState query={methods} empty={!methods.data?.length} />
          ) : null}
          {!isOnlineBooking && !walletOnlyCheckout && checkoutPaymentRows.length ? (
            <View style={{ gap: space.sm }}>
              <Text weight="bold" size="h2">
                {t("payment.title")}
              </Text>
              <CheckoutPaymentMethodCard
                value={methodId}
                onChange={setMethodId}
                rows={checkoutPaymentRows}
              />
            </View>
          ) : null}
          {service ? (
            <CheckoutPromoPicker
              serviceId={service.service.id}
              serviceMode={serviceMode}
              subtotal={quote.subtotal}
              applied={applied}
              onApplied={setApplied}
            />
          ) : null}
        </>
      )}
      {error && <Text tone="danger">{error}</Text>}
      {phoneNeedsVerify ? (
        <Button
          label={t("phoneVerify.title")}
          variant="secondary"
          onPress={() =>
            // Back to this booking after the phone is confirmed, not to Home.
            router.push({ pathname: "/oauth-setup", params: { returnTo: "back" } })
          }
          testID="booking-verify-phone"
        />
      ) : null}
      {(blocked || !services.length) && !loading ? (
        // Said once, not twice (issue 801).
        <Text>{t("bookFlow.unavailableBody")}</Text>
      ) : null}

      <BookingInlineForm
        kind={inlineForm}
        onClose={() => setInlineForm(null)}
        onSaved={(id) => {
          if (inlineForm === "member") {
            touch("forWhom");
            setRecipient(id);
          } else {
            setAddressId(id);
            setSlot(null);
          }
          setInlineForm(null);
        }}
      />
    </Page>
  );
}
