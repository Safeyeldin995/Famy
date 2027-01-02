import { readFailed } from "@/lib/query/readPolicy";
import { bookingWhenValues } from "@/lib/booking/bookingLabels";
import { cairoPickerToday } from "@/lib/booking/bookingDayWindow";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { applyServiceSubtitle } from "@/lib/provider/applyServiceSubtitle";
import { buildBookingRequest, buildBookingQuote } from "@/lib/booking/bookingRequest";
import { paymentPresentation } from "@/lib/booking/paymentPresentation";
import { bookingDisabledReason } from "@/lib/booking/disabledReason";
import {
  bookableBookingSlots,
  rememberRefusedBookingSlot,
  type RefusedBookingSlot,
} from "@/lib/booking/bookingRefusedSlot";
import {
  checkoutAddressOutsideArea,
  checkoutAddressReady,
  checkoutEligibilityServiceId,
} from "@/lib/booking/checkoutGates";
import { reviewLineForAddressId } from "@/lib/booking/savedAddressReviewLine";
import {
  BOOKING_SCREENS,
  bookingScreenMissingStep,
  bookingScreenForStep,
  nextBookingScreen,
  type BookingScreen,
} from "@/lib/booking/bookingScreens";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { localizedPlaceLabel } from "@/components/famio/customerAreaLabel";
import { StickyCta } from "@/components/famio/StickyCta";
import { ServiceCard } from "@/components/famio/ServiceCard";
import { NumberStepper } from "@/components/famio/NumberStepper";
import { CheckChip } from "@/components/famio/CheckChip";
import { BabysittingBookingDetails } from "@/components/booking/BabysittingBookingDetails";
import {
  EMPTY_BABYSITTING_ANSWERS,
  babysittingAnswerSummaryRows,
  babysittingAnswersReady,
  babysittingSupervisionForHome,
  buildBabysittingDetails,
  childForSitter,
  sitterMaxChildren,
  type BabysittingAnswers,
} from "@/lib/booking/babysittingDetails";
import { useBabysittingTerms } from "@/lib/db/queries";
import { TextField } from "@/components/famio/TextField";
import { BookingWhen } from "@/components/booking/BookingWhen";
import { BookingVisitRequirements } from "@/components/booking/BookingVisitRequirements";
import { RebookPrefillNoticeList } from "@/components/booking/RebookPrefillNotice";
import { bookingScreenPrimaryCtaKey } from "@/lib/booking/bookingStepCta";
import { bookingFieldHintForStep } from "@/lib/booking/bookingFieldHints";
import { CustomerPreparationNotesSection } from "@/components/booking/CustomerPreparationNotesSection";
import { CheckoutPromoPicker } from "@/components/booking/CheckoutPromoPicker";
import { BookingDetailsSheet } from "@/components/booking/BookingDetailsSheet";
import { SupervisionModeFields } from "@/components/booking/SupervisionModeFields";
import {
  bookingNeedsSupervision,
  type SupervisionMode,
  supervisionModeOptionLabel,
  isSupervisionMode,
} from "@/lib/booking/supervisionMode";
import "@/components/booking/customerBooking.css";
import { bookingHoursDurationParams } from "@/lib/i18n/arabicHours";
import {
  cairoWallTime,
  isFixedPackage,
  filterFixedStartSlots,
  packageLabel,
} from "@/lib/pricing/servicePackages";
import { Link, useBlocker, useNavigate, getRouteApi } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ensureBookingPopstateListener,
  isBackForwardDocumentNavigation,
  isRecentPopstateNavigation,
  shouldHoldBookPageForCreatedBooking,
} from "@/lib/booking/bookingDocumentNavigation";
import { PhoneFrame, Card, EmptyState } from "@/components/famio/ui";
import { QueryError } from "@/components/famio/QueryError";
import {
  useProvider,
  useProviderServices,
  useBookableServiceIds,
  useFixedPackageRate,
  useCreateBooking,
  useAddresses,
  useAvailableSlots,
  useResolveZone,
  useProviderBookingSettings,
  useMyProfile,
} from "@/lib/db/queries";
import { useActiveFamilyMembers } from "@/lib/db/family-members-queries";
import {
  bookingHasRecordedPayment,
  mapPaymentInsertError,
  useCreatePayment,
} from "@/lib/db/payment-queries";
import { redirectToPaymobCheckout } from "@/lib/paymob/paymobRedirect";
import { useProviderOnlyCustomerRedirect } from "@/lib/auth/providerOnlyCustomerGuard";
import { useActivePaymentMethods } from "@/lib/db/payment-methods-queries";
import { CardBrands, PaymentMethodIcon } from "@/components/famio/PaymentLogos";
import { FeeDebtBanner } from "@/components/famio/FeeDebtBanner";
import { useMyFeeDebts } from "@/lib/db/debt-queries";
import { useAuth } from "@/lib/auth/useAuth";
import { useRequirementsForService } from "@/lib/db/provider-queries";
import { toUIProvider } from "@/lib/db/adapters";
import { currentLang } from "@/lib/i18n";
import {
  MapPin,
  Check,
  Loader2,
  Home,
  Briefcase,
  Users,
  Plus,
  Copy,
  X,
  Clock,
  BookOpen,
  Sun,
  UserRound,
  Star,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatEGP, formatNumber, formatLocale } from "@/lib/format";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useBillingSettings, DEFAULT_BILLING_SETTINGS } from "@/lib/db/settings-queries";
import {
  BookingError,
  getBookingErrorMessage,
  isSlotStaleBookingError,
} from "@/lib/booking/errors";
import {
  bookingSubmissionFingerprint,
  resolveIdempotencyKey,
  type IdempotencyKeyState,
} from "@/lib/booking/idempotency";
import { planPostCreatePayment, stashPendingPayment } from "@/lib/booking/post-create-payment";
import { useCustomerWalletBalances } from "@/lib/db/customer-wallet-queries";
import { resolveWalletOnlyPaymentMethod, walletSplitView } from "@/lib/booking/walletCheckout";
import { applyWalletAtCheckout, walletCheckoutCaptured } from "@/lib/booking/applyWalletAtCheckout";
import {
  canContinueForWhom,
  defaultForWhom,
  familyMemberSelectableForBabysitting,
  isBabysittingCategorySlug,
  showMyselfOption,
} from "@/lib/booking/babysittingRecipient";
import {
  buildElderCareDetails,
  consumeNeedsNursing,
  elderCareAnswersReady,
  EMPTY_ELDER_CARE_ANSWERS,
  type ElderCareAnswers,
} from "@/lib/booking/elderCareDetails";
import {
  defaultElderCareDurationHours,
  elderCareBookingDurationReady,
  elderCareHourlyStepperConfig,
  elderCareShowsHourlyDurationPicker,
  normalizeElderCareDurationHours,
} from "@/lib/booking/elderCareDuration";
import {
  canContinueElderRecipient,
  eligibleElderRecipients,
  isElderCareCategorySlug,
} from "@/lib/booking/elderCareRecipient";
import { useElderCareProviderTypes } from "@/lib/db/elder-care-queries";
import { ElderCareBookingDetails } from "@/components/booking/ElderCareBookingDetails";
import { isClosedBetaCategorySlug } from "@/lib/catalog/closedBetaCategories";
import { useApprovedTeachingCapabilities } from "@/lib/db/teaching-queries";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { capabilitySessionPriceFromOption } from "@/lib/tutoring/capabilitySessionPrice";
import { isLessonServiceSlug } from "@/lib/tutoring/lessonServices";
import { markCustomerPushPromptPending } from "@/lib/push-prompt";
import {
  educationValueFromIds,
  type EducationProfileValue,
} from "@/components/famio/EducationProfileFields";
import { TutoringCapabilityCascadeFields } from "@/components/booking/TutoringCapabilityCascadeFields";
import {
  capabilityPickFromCapability,
  type CapabilityPickValue,
} from "@/lib/tutoring/providerCapabilityCascade";
import {
  useCustomerEducationProfile,
  useSaveStudentEducationProfile,
} from "@/lib/db/student-education-queries";
import { resolveStudentEducationProfile } from "@/lib/tutoring/studentEducationProfile";
import {
  pickDefaultCapabilityForEducation,
  persistEducationProfileAfterBooking,
  resolveAutoFillCapabilityId,
  shouldPersistEducationAfterBookingSuccess,
} from "@/lib/tutoring/bookingEducationAutofill";
import type { RebookFormInitial } from "@/lib/booking/rebookFormBootstrap";
import type { RebookPrefillNotice } from "@/lib/booking/rebookPrefill";
import { useRebookSeedGuard } from "@/lib/booking/rebookSeedGuard";
import { BookRebookGate } from "@/components/booking/BookRebookGate";
import { bookingBackAction } from "@/lib/booking/bookingBack";
import {
  clearBookingDraft,
  clearCreatedBooking,
  isBookingScreen,
  peekCreatedBooking,
  readBookingDraft,
  rememberCreatedBooking,
  shouldUseBookingDraft,
  slotFromStored,
  slotToStored,
  writeBookingDraft,
  type StoredBookingDraft,
} from "@/lib/booking/bookingDraftStorage";
import { isExistingBookingPaymentError } from "@/lib/booking/bookingPaymentErrors";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const routeApi = getRouteApi("/book/$providerId");
export function Book() {
  const { blocking } = useProviderOnlyCustomerRedirect();
  const { providerId } = routeApi.useParams();
  const {
    serviceId: searchServiceId,
    capabilityId: searchCapabilityId,
    rebookFrom: searchRebookFrom,
  } = routeApi.useSearch();
  if (blocking) return null;
  return (
    <BookContent
      providerId={providerId}
      searchServiceId={searchServiceId}
      searchCapabilityId={searchCapabilityId}
      searchRebookFrom={searchRebookFrom}
    />
  );
}

export function BookContent(props: {
  providerId: string;
  searchServiceId?: string;
  searchCapabilityId?: string;
  searchRebookFrom?: string;
}) {
  return (
    <BookRebookGate providerId={props.providerId} rebookFrom={props.searchRebookFrom}>
      {({ mountKey, rebookInitial, rebookNotices }) => (
        <BookContentForm
          key={mountKey}
          {...props}
          rebookInitial={rebookInitial}
          rebookNotices={rebookNotices}
        />
      )}
    </BookRebookGate>
  );
}

function BookContentForm({
  providerId,
  searchServiceId,
  searchCapabilityId,
  searchRebookFrom,
  rebookInitial,
  rebookNotices: rebookNoticesProp,
}: {
  providerId: string;
  searchServiceId?: string;
  searchCapabilityId?: string;
  searchRebookFrom?: string;
  rebookInitial: RebookFormInitial | null;
  rebookNotices: RebookPrefillNotice[];
}) {
  const { screen: searchScreen } = routeApi.useSearch();
  const provQ = useProvider(providerId);
  const servicesQ = useProviderServices(providerId);
  const addrsQ = useAddresses();
  const familyMembersQ = useActiveFamilyMembers();
  const createBooking = useCreateBooking();
  const createPayment = useCreatePayment();
  const methodsQ = useActivePaymentMethods();
  const billingQ = useBillingSettings();
  const { user: authUser } = useAuth();
  const customerId = authUser?.id ?? "";
  // Earlier unpaid cancellation fees are added to this booking by the server.
  const feeDebtsQ = useMyFeeDebts(authUser?.id);
  const walletBalancesQ = useCustomerWalletBalances();
  const { t } = useTranslation();
  const nav = useNavigate();

  const [requestedStep, setRequestedStep] = useState<BookingScreen>("service");
  const { guardDefault, touch } = useRebookSeedGuard(rebookInitial?.seededFields);
  const [serviceId, setServiceId] = useState<string | null>(
    rebookInitial?.serviceId ?? searchServiceId ?? null,
  );
  const [capabilityId, setCapabilityId] = useState<string | null>(
    rebookInitial?.capabilityId ?? searchCapabilityId ?? null,
  );
  const [duration, setDuration] = useState(
    rebookInitial?.durationHours ? `${rebookInitial.durationHours}h` : "4h",
  );
  const [date, setDate] = useState<Date | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ start: Date; end: Date } | null>(null);
  const [refusedSlots, setRefusedSlots] = useState<RefusedBookingSlot[]>([]);
  const [addressId, setAddressId] = useState<string | null>(rebookInitial?.addressId ?? null);
  const [forWhom, setForWhom] = useState(rebookInitial?.forWhom ?? "myself");
  // Babysitting: one or more children; the first one is also `forWhom`.
  const [childIds, setChildIds] = useState<string[]>(() => {
    const first = rebookInitial?.forWhom;
    return first && first !== "myself" ? [first] : [];
  });
  const [bsAnswers, setBsAnswers] = useState<BabysittingAnswers>(EMPTY_BABYSITTING_ANSWERS);
  const [ecAnswers, setEcAnswers] = useState<ElderCareAnswers>(() => ({
    ...EMPTY_ELDER_CARE_ANSWERS,
    needsNursing: consumeNeedsNursing(),
  }));
  const [supervisionMode, setSupervisionMode] = useState<SupervisionMode | "">(
    rebookInitial?.supervisionMode ?? "",
  );
  const [notes, setNotes] = useState(rebookInitial?.notes ?? "");
  const [paymentMethodId, setPaymentMethodId] = useState<string | null>(null);
  const [promoCode, setPromoCode] = useState("");
  const [promoStatus, setPromoStatus] = useState<"idle" | "checking" | "applied" | "invalid">(
    "idle",
  );
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [appliedPromoId, setAppliedPromoId] = useState<string | null>(null);
  const [requirementChoices, setRequirementChoices] = useState<
    Record<string, "customer" | "provider">
  >(rebookInitial?.requirementChoices ?? {});
  const [editingReview, setEditingReview] = useState(false);
  const [detailsSheet, setDetailsSheet] = useState<"address" | "member" | null>(null);
  const [inlineError, setInlineError] = useState<{ screen: BookingScreen; message: string } | null>(
    null,
  );
  const [scanningSchedule, setScanningSchedule] = useState(false);
  const [bookingEducation, setBookingEducation] = useState<EducationProfileValue>(
    rebookInitial?.education ?? educationValueFromIds(null, null),
  );
  const [capabilityPick, setCapabilityPick] = useState<CapabilityPickValue>({
    subjectCode: "",
    curriculumId: "",
    levelId: "",
  });
  const [saveEducationForNextTime, setSaveEducationForNextTime] = useState(false);
  const userPickedDateRef = useRef(false);
  const userPickedCapabilityRef = useRef(
    rebookInitial?.capabilityUserPicked ?? !!searchCapabilityId,
  );
  const idempotencyStateRef = useRef<IdempotencyKeyState | null>(null);
  const submittingRef = useRef(false);
  const createdBookingIdRef = useRef<string | null>(null);
  const draftHydratedRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const rebookNotices = rebookNoticesProp;
  const customerEducationQ = useCustomerEducationProfile();
  const myProfileQ = useMyProfile();
  const saveEducation = useSaveStudentEducationProfile();

  // Only addresses with a pinned location can back a real booking — the
  // server enforces this too (booking_locations snapshot trigger rejects a
  // NULL lat/lng), this just keeps the picker from offering a dead end.
  const bookableAddresses = (addrsQ.data ?? []).filter((a: any) => a.lat != null && a.lng != null);
  const defaultBookableAddressId =
    bookableAddresses.find((a: any) => a.is_default)?.id ?? bookableAddresses[0]?.id;
  const slotAddressId = addressId ?? defaultBookableAddressId ?? null;
  // Only services the provider can actually be booked for (same eligibility
  // the booking trigger enforces), so the customer never picks a service that
  // fails later with PROVIDER_INELIGIBLE (e.g. subjects still under review).
  const bookableQ = useBookableServiceIds(providerId, slotAddressId ?? undefined);
  const services = useMemo(
    () =>
      (servicesQ.data ?? []).filter(
        (row: { service?: { id?: string; category?: { slug?: string } } }) =>
          isClosedBetaCategorySlug(row.service?.category?.slug) &&
          (!bookableQ.data || bookableQ.data.has(row.service?.id ?? "")),
      ),
    [servicesQ.data, bookableQ.data],
  );
  const resolvedServiceRow =
    services.find((row: any) => row.service?.id === serviceId) ?? services[0];
  const eligibilityServiceId = checkoutEligibilityServiceId(
    serviceId,
    resolvedServiceRow?.service?.id,
  );
  const selectedAddress = bookableAddresses.find((a: any) => a.id === addressId) ?? null;
  const reviewAddressLine = useMemo(
    () =>
      reviewLineForAddressId(
        bookableAddresses as {
          id: string;
          street?: string;
          line1?: string;
          building?: string;
          compound?: string;
          area?: string;
        }[],
        slotAddressId,
        (area) => (area ? localizedPlaceLabel(area, currentLang(), t) : null),
      ),
    [bookableAddresses, slotAddressId, t],
  );
  // UX-only preview of the resolved service zone — the booking-creation DB
  // trigger re-resolves this itself and is the sole authoritative guard
  // (zone_id is never accepted from the client, see Module 2 migration).
  const zoneQ = useResolveZone(selectedAddress?.lat, selectedAddress?.lng);

  // Seed the address step from the customer's real default/most-recent
  // bookable saved address once it loads. Only runs once, before the
  // customer has interacted with this step, so it never clobbers their edits.
  useEffect(() => {
    if (guardDefault("addressId")) return;
    if (addressId === null && bookableAddresses.length > 0) {
      const def = bookableAddresses.find((a: any) => a.is_default) ?? bookableAddresses[0];
      setAddressId(def.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addrsQ.data, guardDefault]);

  // Auto-select the admin-configured default payment method once it loads —
  // the customer can still change it in the payment step before confirming.
  useEffect(() => {
    if (paymentMethodId === null && (methodsQ.data?.length ?? 0) > 0) {
      const methods = methodsQ.data!;
      const def = methods.find((m) => m.is_default) ?? methods[0];
      setPaymentMethodId(def.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methodsQ.data]);

  const lang = currentLang();
  const activeService = useMemo(
    () => services.find((s: any) => s.service?.id === serviceId) ?? services[0],
    [services, serviceId],
  );
  const isBabysitting = isBabysittingCategorySlug(activeService?.service?.category?.slug);
  const isElderCare = isElderCareCategorySlug(activeService?.service?.category?.slug);
  const elderTypesQ = useElderCareProviderTypes([providerId], isElderCare);
  const elderCareType = elderTypesQ.data?.[providerId] ?? null;
  const isTutoring = isTutoringCategorySlug(activeService?.service?.category?.slug);
  // «مين هيكون موجود مع الطفل؟» is for children only: an adult booking a lesson for themself
  // is not asked (create_booking applies the same rule).
  const supervisionRequired = bookingNeedsSupervision({
    categorySlug: activeService?.service?.category?.slug,
    familyMemberId: forWhom,
    familyMemberBirthDate:
      (familyMembersQ.data ?? []).find((m: { id: string }) => m.id === forWhom)?.date_of_birth ??
      null,
  });
  const isLessonService = isLessonServiceSlug(activeService?.service?.slug);
  const capabilitiesQ = useApprovedTeachingCapabilities(
    providerId,
    activeService?.service?.id ?? serviceId ?? undefined,
  );
  const selectedCapability =
    (capabilitiesQ.data ?? []).find((row) => row.id === capabilityId) ??
    (capabilitiesQ.data ?? []).find((row) => row.id === searchCapabilityId) ??
    null;
  const requestedCapabilityMissing =
    isTutoring && !!searchCapabilityId && !capabilitiesQ.isLoading && !selectedCapability;
  const fixedPackage = !isTutoring && isFixedPackage(activeService?.service);
  const fixedStart = fixedPackage ? activeService?.service?.fixed_start_time : null;
  const needsPackageRate = fixedPackage && activeService?.price_override == null;
  const packageRateQ = useFixedPackageRate(
    providerId,
    needsPackageRate ? activeService?.service?.id : undefined,
    slotAddressId,
  );
  const hours = selectedCapability
    ? selectedCapability.durationMin / 60
    : fixedPackage
      ? Number(activeService?.service?.duration_min) / 60
      : parseInt(duration, 10);
  const elderServiceSlug = isElderCare ? activeService?.service?.slug : null;
  const elderDurationReady = elderCareBookingDurationReady(hours, elderServiceSlug, {
    fixedPackage,
  });
  useEffect(() => {
    if (!isElderCare || fixedPackage) return;
    const slug = activeService?.service?.slug;
    if (!elderCareShowsHourlyDurationPicker(slug)) return;
    setDuration((prev) => {
      const normalized = normalizeElderCareDurationHours(parseInt(prev, 10) || 0, slug);
      const next = `${normalized}h`;
      return next === prev ? prev : next;
    });
  }, [activeService?.service?.id, isElderCare, fixedPackage, activeService?.service?.slug]);
  // Must run unconditionally on every render (Rules of Hooks) — this was
  // previously declared after the loading/not-found early returns below,
  // so the hook count changed between the first render (still loading,
  // returns early) and the next one, which crashes React with a hooks
  // order mismatch as soon as the provider/services queries resolve.
  const bookingSettingsQ = useProviderBookingSettings(providerId, {
    serviceId: eligibilityServiceId,
    addressId: slotAddressId,
  });
  const slotsQ = useAvailableSlots(
    providerId,
    date,
    selectedCapability?.durationMin || hours * 60 || 120,
    {
      serviceId: activeService?.service?.id ?? serviceId,
      addressId: slotAddressId,
      // Provider hours are Cairo wall time: always build and show slots in Africa/Cairo,
      // whatever the device timezone (same as the mobile app).
      cairoTime: true,
      fixedStartTime: fixedStart,
    },
  );
  const requirementsQ = useRequirementsForService(activeService?.service?.id);
  const stepKeys = BOOKING_SCREENS;
  const stepKey =
    searchScreen && isBookingScreen(searchScreen) ? searchScreen : requestedStep;
  const step = stepKeys.indexOf(stepKey);
  const scheduleStep = stepKeys.indexOf("when");
  const setStep = (index: number) => setRequestedStep(stepKeys[index] ?? "service");

  const bookingHasChoices = useCallback(
    () =>
      step > 0 ||
      !!serviceId ||
      !!date ||
      !!time ||
      !!addressId ||
      !!paymentMethodId ||
      !!notes.trim() ||
      childIds.length > 0 ||
      Object.keys(requirementChoices).length > 0,
    [
      step,
      serviceId,
      date,
      time,
      addressId,
      paymentMethodId,
      notes,
      childIds.length,
      requirementChoices,
    ],
  );

  const pushScreen = useCallback(
    (screen: BookingScreen, replace = false) => {
      setRequestedStep(screen);
      void nav({
        to: "/book/$providerId",
        params: { providerId },
        search: (prev: Record<string, unknown>) => ({
          serviceId: typeof prev.serviceId === "string" ? prev.serviceId : searchServiceId,
          capabilityId:
            typeof prev.capabilityId === "string" ? prev.capabilityId : searchCapabilityId,
          rebookFrom: typeof prev.rebookFrom === "string" ? prev.rebookFrom : searchRebookFrom,
          screen,
        }),
        replace,
      });
    },
    [
      nav,
      providerId,
      searchCapabilityId,
      searchRebookFrom,
      searchServiceId,
    ],
  );

  const holdForCreatedBooking = useCallback(() => {
    if (createdBookingIdRef.current) return true;
    if (!customerId) return false;
    const peek = peekCreatedBooking(customerId, providerId);
    return shouldHoldBookPageForCreatedBooking(customerId, providerId, peek);
  }, [customerId, providerId]);

  useLayoutEffect(() => {
    if (searchRebookFrom || !customerId || draftHydratedRef.current) return;
    if (shouldHoldBookPageForCreatedBooking(
      customerId,
      providerId,
      peekCreatedBooking(customerId, providerId),
    )) {
      draftHydratedRef.current = true;
      return;
    }
    draftHydratedRef.current = true;
    const draft = readBookingDraft(customerId, providerId);
    if (
      draft &&
      !shouldUseBookingDraft(draft, searchServiceId ?? null, searchCapabilityId ?? null)
    ) {
      clearBookingDraft(customerId, providerId);
      if (!searchScreen) pushScreen("service", true);
      return;
    }
    if (!draft) {
      if (!searchScreen) pushScreen("service", true);
      return;
    }
    setRequestedStep(draft.screen);
    setServiceId(draft.serviceId);
    setCapabilityId(draft.capabilityId);
    setDuration(draft.duration);
    setDate(draft.dateIso ? new Date(draft.dateIso) : null);
    setTime(draft.time);
    const slot = slotFromStored(draft.selectedSlot);
    setSelectedSlot(slot ? { start: slot.start, end: slot.end } : null);
    setRefusedSlots(
      draft.refusedSlots
        .map((row) => {
          const slot = slotFromStored(row);
          return slot ? { ...slot, refusedAt: draft.at } : null;
        })
        .filter((row): row is RefusedBookingSlot => row != null),
    );
    setAddressId(draft.addressId);
    setForWhom(draft.forWhom);
    setChildIds(draft.childIds);
    setBsAnswers(draft.bsAnswers);
    setEcAnswers(draft.ecAnswers);
    setSupervisionMode(draft.supervisionMode);
    setNotes(draft.notes);
    setPaymentMethodId(draft.paymentMethodId);
    setPromoCode(draft.promoCode);
    setPromoStatus(draft.promoStatus);
    setPromoDiscount(draft.promoDiscount);
    setAppliedPromoId(draft.appliedPromoId);
    setRequirementChoices(draft.requirementChoices);
    setBookingEducation(draft.bookingEducation);
    setCapabilityPick(draft.capabilityPick);
    setSaveEducationForNextTime(draft.saveEducationForNextTime);
    pushScreen(draft.screen, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, searchRebookFrom, customerId]);

  useEffect(() => {
    if (holdForCreatedBooking()) return;
    if (searchScreen && isBookingScreen(searchScreen) && searchScreen !== requestedStep) {
      setRequestedStep(searchScreen);
    }
  }, [searchScreen, requestedStep, holdForCreatedBooking]);

  useEffect(() => {
    if (searchRebookFrom || !draftHydratedRef.current) return;
    const draft: StoredBookingDraft = {
      v: 1,
      at: Date.now(),
      screen: stepKey,
      serviceId,
      capabilityId,
      duration,
      dateIso: date ? date.toISOString() : null,
      time,
      selectedSlot: slotToStored(selectedSlot),
      refusedSlots: refusedSlots.map((row) => slotToStored(row)!),
      addressId,
      forWhom,
      childIds,
      bsAnswers,
      ecAnswers,
      supervisionMode,
      notes,
      paymentMethodId,
      promoCode,
      promoStatus,
      promoDiscount,
      appliedPromoId,
      requirementChoices,
      bookingEducation,
      capabilityPick,
      saveEducationForNextTime,
    };
    if (customerId) writeBookingDraft(customerId, providerId, draft);
  }, [
    customerId,
    providerId,
    searchRebookFrom,
    stepKey,
    serviceId,
    capabilityId,
    duration,
    date,
    time,
    selectedSlot,
    refusedSlots,
    addressId,
    forWhom,
    childIds,
    bsAnswers,
    ecAnswers,
    supervisionMode,
    notes,
    paymentMethodId,
    promoCode,
    promoStatus,
    promoDiscount,
    appliedPromoId,
    requirementChoices,
    bookingEducation,
    capabilityPick,
    saveEducationForNextTime,
  ]);

  useEffect(() => {
    ensureBookingPopstateListener();
    if (!customerId) return;

    const redirectToCreatedBooking = () => {
      const existing = peekCreatedBooking(customerId, providerId);
      if (
        !existing ||
        !(isBackForwardDocumentNavigation() || isRecentPopstateNavigation())
      ) {
        return false;
      }
      createdBookingIdRef.current = existing;
      void nav({
        to: "/booking/$id",
        params: { id: existing },
        search: { created: "1" },
        replace: true,
      });
      return true;
    };

    if (!redirectToCreatedBooking()) {
      const peekLeft = peekCreatedBooking(customerId, providerId);
      if (
        peekLeft &&
        !isBackForwardDocumentNavigation() &&
        !isRecentPopstateNavigation()
      ) {
        clearCreatedBooking(customerId, providerId);
      }
    }

    const onPopstate = () => {
      redirectToCreatedBooking();
    };
    window.addEventListener("popstate", onPopstate);
    return () => window.removeEventListener("popstate", onPopstate);
  }, [customerId, providerId, nav]);

  const leaveBooking = useCallback(
    (target: string) => {
      allowLeaveRef.current = true;
      clearBookingDraft(customerId, providerId);
      void nav({ to: target as "/home", replace: true });
    },
    [customerId, nav, providerId],
  );

  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      !allowLeaveRef.current &&
      current.pathname.startsWith("/book/") &&
      current.pathname !== next.pathname &&
      (submitBusy || createBooking.isPending || createPayment.isPending),
    withResolver: false,
  });

  useEffect(() => {
    if (guardDefault("forWhom")) return;
    if ((isBabysitting || isElderCare) && forWhom === "myself") {
      setForWhom(defaultForWhom(true));
    } else if (!isBabysitting && !isElderCare && forWhom === "") {
      setForWhom(defaultForWhom(false));
    }
  }, [isBabysitting, isElderCare, forWhom, guardDefault]);

  // Babysitting keeps `forWhom` on the first chosen child.
  useEffect(() => {
    if (!isBabysitting) return;
    setForWhom(childIds[0] ?? "");
  }, [isBabysitting, childIds]);
  const bsTermsQ = useBabysittingTerms([providerId], isBabysitting);
  const bsTerms = bsTermsQ.data?.find((row) => row.provider_id === providerId) ?? null;

  useEffect(() => {
    if (guardDefault("supervisionMode")) return;
    setSupervisionMode("");
  }, [activeService?.service?.id, serviceId, guardDefault]);

  const packageSlots = useMemo(
    () =>
      bookableBookingSlots(
        filterFixedStartSlots(slotsQ.data ?? [], activeService?.service),
        refusedSlots,
        slotsQ.dataUpdatedAt ?? 0,
      ),
    [slotsQ.data, slotsQ.dataUpdatedAt, activeService?.service, refusedSlots],
  );
  useEffect(() => {
    if (!fixedStart) return;
    const slot = !slotsQ.isFetching && !slotsQ.isError ? packageSlots[0] : undefined;
    setTime(slot?.label ?? null);
    setSelectedSlot(slot ? { start: slot.start, end: slot.end } : null);
  }, [fixedStart, packageSlots, slotsQ.isFetching, slotsQ.isError]);

  const studentEducation = useMemo(
    () =>
      resolveStudentEducationProfile({
        forWhom,
        customerProfile: customerEducationQ.data,
        customerFullName: myProfileQ.data?.full_name,
        familyMembers: familyMembersQ.data ?? [],
      }),
    [forWhom, customerEducationQ.data, myProfileQ.data?.full_name, familyMembersQ.data],
  );

  useEffect(() => {
    if (!selectedCapability) return;
    setCapabilityPick(capabilityPickFromCapability(selectedCapability));
  }, [selectedCapability?.id]);

  useEffect(() => {
    if (!isTutoring || isLessonService) return;
    if (guardDefault("education")) return;
    const next = educationValueFromIds(
      studentEducation.educationCurriculumId,
      studentEducation.educationLevelId,
    );
    setBookingEducation(next);
    setCapabilityPick((pick) => ({
      ...pick,
      curriculumId: next.educationCurriculumId,
      levelId: next.educationLevelId,
    }));
    userPickedCapabilityRef.current = false;
  }, [
    isTutoring,
    isLessonService,
    forWhom,
    activeService?.service?.id,
    serviceId,
    studentEducation.educationCurriculumId,
    studentEducation.educationLevelId,
    guardDefault,
  ]);

  useEffect(() => {
    if (stepKey !== "service" || !isTutoring || userPickedCapabilityRef.current) return;
    if (guardDefault("capabilityId")) return;
    const match = pickDefaultCapabilityForEducation(
      capabilitiesQ.data ?? [],
      activeService?.service?.id ?? serviceId,
      capabilityPick.curriculumId || studentEducation.educationCurriculumId,
      capabilityPick.levelId || studentEducation.educationLevelId,
    );
    setCapabilityId(
      resolveAutoFillCapabilityId({
        match,
        userPickedCapability: userPickedCapabilityRef.current,
        currentCapabilityId: capabilityId,
      }),
    );
  }, [
    stepKey,
    isTutoring,
    capabilitiesQ.data,
    activeService?.service?.id,
    serviceId,
    capabilityPick.curriculumId,
    capabilityPick.levelId,
    studentEducation.educationCurriculumId,
    studentEducation.educationLevelId,
    capabilityId,
    guardDefault,
  ]);

  useEffect(() => {
    if (step !== scheduleStep) {
      setScanningSchedule(false);
      return;
    }
    if (!date) {
      const d = cairoPickerToday();
      d.setHours(0, 0, 0, 0);
      setDate(d);
      return;
    }
    if (slotsQ.isLoading || slotsQ.isFetching) return;
    if (slotsQ.isError) {
      setScanningSchedule(false);
      return;
    }
    if (userPickedDateRef.current) {
      setScanningSchedule(false);
      return;
    }
    if (packageSlots.length > 0) {
      setScanningSchedule(false);
      return;
    }

    const maxDays = Math.min(14, bookingSettingsQ.data?.max_advance_days ?? 12);
    const today = cairoPickerToday();
    today.setHours(0, 0, 0, 0);
    const dayIndex = Math.round((date.getTime() - today.getTime()) / 86400000);
    if (dayIndex + 1 < maxDays) {
      setScanningSchedule(true);
      const next = new Date(date);
      next.setDate(next.getDate() + 1);
      setDate(next);
      setTime(null);
      setSelectedSlot(null);
      return;
    }
    setScanningSchedule(false);
  }, [
    step,
    scheduleStep,
    date,
    slotsQ.isLoading,
    slotsQ.isFetching,
    slotsQ.isError,
    packageSlots,
    bookingSettingsQ.data?.max_advance_days,
  ]);

  const bookingRequirementsForGates = useMemo(
    () => (requirementsQ.data ?? []).filter((r: { required_during_booking?: boolean }) => r.required_during_booking),
    [requirementsQ.data],
  );
  const eitherRequirementsForGates = useMemo(
    () =>
      bookingRequirementsForGates.filter(
        (r: { fulfillment_mode?: string }) => r.fulfillment_mode === "either",
      ),
    [bookingRequirementsForGates],
  );
  const requirementsReadyForGates =
    requirementsQ.isSuccess &&
    eitherRequirementsForGates.every(
      (r: { id: string }) => !!requirementChoices[r.id],
    );
  const bsChildrenForGates = useMemo(
    () => (familyMembersQ.data ?? []).filter((m: { id: string }) => childIds.includes(m.id)),
    [familyMembersQ.data, childIds],
  );
  const recipientMemberReadyForGates = useMemo(
    () =>
      isBabysitting
        ? bsChildrenForGates.length > 0 &&
          bsChildrenForGates.length === childIds.length &&
          childIds.length <= sitterMaxChildren(bsTerms) &&
          bsChildrenForGates.every(
            (m) =>
              canContinueForWhom({
                isBabysitting,
                forWhom: m.id,
                members: familyMembersQ.data ?? [],
                startAt: selectedSlot?.start ?? null,
              }) && childForSitter(m, selectedSlot?.start ?? null, bsTerms).ok,
          )
        : isElderCare
          ? canContinueElderRecipient(forWhom, familyMembersQ.data ?? [])
          : canContinueForWhom({
              isBabysitting,
              forWhom,
              members: familyMembersQ.data ?? [],
              startAt: selectedSlot?.start ?? null,
            }),
    [
      isBabysitting,
      isElderCare,
      bsChildrenForGates,
      childIds.length,
      bsTerms,
      familyMembersQ.data,
      selectedSlot,
      forWhom,
    ],
  );
  const recipientDetailsReadyForGates = useMemo(
    () =>
      isBabysitting
        ? babysittingAnswersReady(bsAnswers)
        : isElderCare
          ? elderCareAnswersReady(ecAnswers, activeService?.service?.slug, elderCareType) &&
            elderDurationReady
          : true,
    [
      isBabysitting,
      isElderCare,
      bsAnswers,
      ecAnswers,
      activeService?.service?.slug,
      elderCareType,
      elderDurationReady,
    ],
  );
  const supervisionReadyForGates = !supervisionRequired || !!supervisionMode;
  const addressReadyForGates = checkoutAddressReady({
    addressId: slotAddressId,
    hasPinnedAddress: !!selectedAddress,
    bookable: bookableQ,
    serviceId: eligibilityServiceId,
  });
  const missingPrerequisiteStep = useMemo(() => {
    if (provQ.isLoading || servicesQ.isLoading || bookingSettingsQ.isLoading || !activeService) {
      return null;
    }
    return bookingScreenMissingStep(stepKey, {
      service: !!activeService,
      tutoring: isTutoring,
      capability: !!selectedCapability,
      slot: !!date && !!time && (!fixedPackage || !!selectedSlot),
      address: addressReadyForGates,
      recipient: recipientMemberReadyForGates,
      recipientDetails: recipientDetailsReadyForGates,
      supervisionRequired,
      supervision: supervisionReadyForGates,
      requirements: requirementsReadyForGates,
      payment: !!paymentMethodId,
    });
  }, [
    provQ.isLoading,
    servicesQ.isLoading,
    bookingSettingsQ.isLoading,
    activeService,
    stepKey,
    isTutoring,
    selectedCapability,
    date,
    time,
    fixedPackage,
    selectedSlot,
    addressReadyForGates,
    recipientMemberReadyForGates,
    recipientDetailsReadyForGates,
    supervisionRequired,
    supervisionReadyForGates,
    requirementsReadyForGates,
    paymentMethodId,
  ]);

  useEffect(() => {
    if (searchRebookFrom || !draftHydratedRef.current || !missingPrerequisiteStep) return;
    if (holdForCreatedBooking()) return;
    if (missingPrerequisiteStep === "schedule") {
      if (slotsQ.isLoading || slotsQ.isFetching) return;
      const draft = readBookingDraft(customerId, providerId);
      if (draft?.time && !time) return;
    }
    const targetScreen = bookingScreenForStep(missingPrerequisiteStep, isTutoring);
    if (BOOKING_SCREENS.indexOf(targetScreen) < BOOKING_SCREENS.indexOf(stepKey)) {
      pushScreen(targetScreen, true);
    }
  }, [
    searchRebookFrom,
    missingPrerequisiteStep,
    stepKey,
    isTutoring,
    pushScreen,
    slotsQ.isLoading,
    slotsQ.isFetching,
    customerId,
    providerId,
    time,
    holdForCreatedBooking,
  ]);

  const otherProviders = (
    <Link
      to={"/search" as "/search"}
      search={{ serviceId: activeService?.service?.id ?? serviceId ?? undefined }}
      className="inline-flex min-h-11 items-center px-3 text-pro-14 font-bold text-brand-text underline"
    >
      {t("bookingUx.otherProviders")}
    </Link>
  );
  if (readFailed(provQ) || readFailed(servicesQ) || readFailed(bookingSettingsQ)) {
    return (
      <PhoneFrame wide>
        <QueryError
          onRetry={() => {
            void provQ.refetch();
            void servicesQ.refetch();
            void bookingSettingsQ.refetch();
          }}
        />
        {otherProviders}
      </PhoneFrame>
    );
  }
  if (
    provQ.isLoading ||
    servicesQ.isLoading ||
    bookingSettingsQ.isLoading ||
    (needsPackageRate && packageRateQ.isLoading)
  ) {
    return (
      <PhoneFrame wide>
        <div className="grid flex-1 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-brand-text" />
        </div>
      </PhoneFrame>
    );
  }
  const p = provQ.data ? toUIProvider(provQ.data) : null;
  if (!p) {
    return (
      <PhoneFrame wide>
        <EmptyState
          icon="ban"
          title={t("bookFlow.unavailable")}
          body={t("bookFlow.unavailableBody")}
          action={
            <div>
              {otherProviders}
              <Link
                to={"/addresses/new" as "/addresses/new"}
                className="inline-flex min-h-11 items-center px-3 text-pro-14 font-bold text-brand-text"
              >
                {t("addresses.addAddress")}
              </Link>
            </div>
          }
        />
      </PhoneFrame>
    );
  }

  const selectedFamilyMember =
    forWhom !== "myself" && forWhom !== ""
      ? (familyMembersQ.data ?? []).find((m: any) => m.id === forWhom)
      : null;
  const forWhomLabel =
    isBabysitting && childIds.length > 0
      ? (familyMembersQ.data ?? [])
          .filter((m: { id: string }) => childIds.includes(m.id))
          .map((m: { full_name: string | null }) => m.full_name ?? "")
          .join("، ")
      : forWhom === "myself"
        ? t("bookFlow.forWhomMyself", "Myself")
        : (selectedFamilyMember?.full_name ?? t("bookFlow.dash"));

  if (needsPackageRate && (packageRateQ.isError || packageRateQ.data == null)) {
    return (
      <PhoneFrame wide>
        <QueryError onRetry={() => packageRateQ.refetch()} />
      </PhoneFrame>
    );
  }
  const ratePerHour = Number(
    activeService?.price_override ?? (needsPackageRate ? packageRateQ.data : p.hourlyRate),
  );
  // Requirements that must be resolved before this booking can be created.
  // The server re-derives/validates all of this itself (tg_validate_booking_service)
  // — this is purely so the customer sees the right total and can't submit
  // an incomplete "either" choice.
  const bookingRequirements = (requirementsQ.data ?? []).filter(
    (r: any) => r.required_during_booking,
  );
  const eitherRequirements = bookingRequirements.filter(
    (r: any) => r.fulfillment_mode === "either",
  );
  const {
    tutoringQuote,
    subtotal,
    baseSubtotal,
    extraChildrenTotal,
    fee,
    vat,
    extrasTotal,
    travelFee,
    total,
  } = buildBookingQuote({
    service: activeService?.service,
    rate: ratePerHour,
    hours,
    capability: selectedCapability,
    fee: billingQ.data?.platform_fee ?? DEFAULT_BILLING_SETTINGS.platform_fee,
    vatPercent: billingQ.data?.vat_percent ?? DEFAULT_BILLING_SETTINGS.vat_percent,
    requirements: bookingRequirements,
    requirementChoices,
    travelFee: Number(zoneQ.data?.travel_fee ?? 0),
    promoDiscount,
    extraChildren: isBabysitting
      ? { count: Math.max(childIds.length, 1), pricePerHour: bsTerms?.extra_child_price ?? 0 }
      : null,
  });
  const carriedFees = feeDebtsQ.data?.total ?? 0;
  const amountDue = total + carriedFees;
  const checkoutWalletView = walletSplitView({
    eligible: amountDue > 0,
    total: amountDue,
    available: walletBalancesQ.data?.available_amount,
    balanceFetching: walletBalancesQ.isFetching,
    balanceOk: walletBalancesQ.isSuccess,
  });
  const checkoutWalletSplit = checkoutWalletView.kind === "split" ? checkoutWalletView : null;
  const walletOnlyCheckout = checkoutWalletSplit?.walletOnly === true;

  const requirementsReady =
    requirementsQ.isSuccess && eitherRequirements.every((r: any) => !!requirementChoices[r.id]);
  const bsChildren = (familyMembersQ.data ?? []).filter((m) => childIds.includes(m.id));
  const recipientMemberReady = isBabysitting
    ? bsChildren.length > 0 &&
      bsChildren.length === childIds.length &&
      childIds.length <= sitterMaxChildren(bsTerms) &&
      bsChildren.every(
        (m) =>
          canContinueForWhom({
            isBabysitting,
            forWhom: m.id,
            members: familyMembersQ.data ?? [],
            startAt: selectedSlot?.start ?? null,
          }) && childForSitter(m, selectedSlot?.start ?? null, bsTerms).ok,
      )
    : isElderCare
      ? canContinueElderRecipient(forWhom, familyMembersQ.data ?? [])
      : canContinueForWhom({
          isBabysitting,
          forWhom,
          members: familyMembersQ.data ?? [],
          startAt: selectedSlot?.start ?? null,
        });
  const recipientDetailsReady = isBabysitting
    ? babysittingAnswersReady(bsAnswers)
    : isElderCare
      ? elderCareAnswersReady(ecAnswers, activeService?.service?.slug, elderCareType) &&
        elderDurationReady
      : true;
  const supervisionReady = isBabysitting
    ? !!babysittingSupervisionForHome(bsAnswers.homePresence)
    : !supervisionRequired || !!supervisionMode;
  const addressReady = checkoutAddressReady({
    addressId: slotAddressId,
    hasPinnedAddress: !!selectedAddress,
    bookable: bookableQ,
    serviceId: eligibilityServiceId,
  });
  const addressOutside = checkoutAddressOutsideArea({
    addressId: slotAddressId,
    hasPinnedAddress: !!selectedAddress,
    bookable: bookableQ,
    serviceId: eligibilityServiceId,
  });
  const missingStep = bookingScreenMissingStep(stepKey, {
    service: !!activeService,
    tutoring: isTutoring,
    capability: !!selectedCapability,
    slot: !!date && !!time && (!fixedPackage || !!selectedSlot),
    address: addressReady,
    recipient: recipientMemberReady,
    recipientDetails: recipientDetailsReady,
    supervisionRequired,
    supervision: supervisionReady,
    requirements: requirementsReady,
    payment: walletOnlyCheckout || !!paymentMethodId,
  });
  const canNext = () => missingStep === null;
  const paymentCopy = paymentPresentation(
    (methodsQ.data ?? []).find((method) => method.id === paymentMethodId)?.method_type,
  );
  const noPaymentMethods = methodsQ.isSuccess && methodsQ.data.length === 0;
  const stepQuery =
    missingStep === "requirements"
      ? requirementsQ
      : missingStep === "duration"
        ? capabilitiesQ
        : missingStep === "schedule"
          ? slotsQ
          : missingStep === "address"
            ? !addressId
              ? addrsQ
              : bookableQ
            : missingStep === "forWhom"
              ? familyMembersQ
              : missingStep === "payment"
                ? methodsQ
                : servicesQ;
  const scheduleLoadFailed = missingStep === "schedule" && readFailed(slotsQ);
  const disabledReason = bookingDisabledReason({
    step: missingStep ?? "summary",
    allowed: canNext(),
    submitting: createBooking.isPending,
    loading: stepQuery.isLoading,
    error: scheduleLoadFailed || (missingStep === "schedule" ? false : stepQuery.isError),
    hasDate: !!date,
    hasSlots: packageSlots.length > 0,
    hasAddress: !!addressId,
    addressOutside,
    hasRecipient: recipientMemberReady,
    hasRecipientDetails: recipientDetailsReady,
    babysittingDetails: isBabysitting,
    hasSupervision: supervisionReady,
    supervisionRequired,
    lessonService: isLessonService,
  });

  const clearSlot = () => {
    setTime(null);
    setSelectedSlot(null);
    setInlineError(null);
  };
  const editScreen = (screen: BookingScreen) => {
    setEditingReview(true);
    pushScreen(screen);
  };
  const tutoringCapabilitiesReady = !capabilitiesQ.isLoading && !capabilitiesQ.isError;
  const hasApprovedCapabilities = (capabilitiesQ.data ?? []).some(
    (cap) => cap.status === "approved",
  );

  const submit = async () => {
    setInlineError(null);
    if (submittingRef.current || createBooking.isPending || createPayment.isPending) return;
    submittingRef.current = true;
    setSubmitBusy(true);
    if (createdBookingIdRef.current) {
      void nav({
        to: "/booking/$id",
        params: { id: createdBookingIdRef.current },
        search: { created: "1" },
        replace: true,
      });
      return;
    }
    if (!activeService?.service?.id) {
      toast.error(t("bookFlow.missingService"));
      submittingRef.current = false;
      setSubmitBusy(false);
      return;
    }
    if (!date || !time) {
      toast.error(t("bookFlow.missingSlot"));
      submittingRef.current = false;
      setSubmitBusy(false);
      return;
    }
    const selectedMethod = walletOnlyCheckout
      ? resolveWalletOnlyPaymentMethod(methodsQ.data)
      : (methodsQ.data ?? []).find((m) => m.id === paymentMethodId);
    if (!selectedMethod) {
      toast.error(t("bookFlow.paymentFailed"));
      submittingRef.current = false;
      setSubmitBusy(false);
      return;
    }
    // The server adds unpaid fees when it creates the booking: make sure the total shown
    // is still right before confirming.
    const fees = await feeDebtsQ.refetch();
    if (fees.isError || !fees.data) {
      toast.error(t("bookFlow.feesCheckFailed"));
      submittingRef.current = false;
      setSubmitBusy(false);
      return;
    }
    if (fees.data.total !== carriedFees) {
      toast.info(t("bookFlow.feesChanged"));
      submittingRef.current = false;
      setSubmitBusy(false);
      return;
    }
    // Use the real slot's start/end (set when the customer picked it from
    // real availability data) rather than re-parsing the display label —
    // more robust than string-matching a locale-formatted time string.
    let start: Date, end: Date;
    if (selectedSlot) {
      start = selectedSlot.start;
      end = selectedSlot.end;
    } else {
      const [hh, mm, ampm] = time.match(/(\d+):(\d+)\s*(\w+)/)!.slice(1);
      let h = parseInt(hh);
      if (ampm.toUpperCase() === "PM" && h !== 12) h += 12;
      start = cairoWallTime(date, `${h}:${parseInt(mm)}`);
      end = new Date(start.getTime() + hours * 60 * 60 * 1000);
    }
    try {
      // UX-only pre-flight check. This does NOT guarantee consistency and
      // must never be treated as the source of truth — a real race
      // condition (two customers submitting at the same instant) can still
      // pass this check for both. The database's bookings_no_overlap
      // exclusion constraint (extended in migration 20260713150000 to cover
      // every active-lifecycle status) is the sole authoritative guard;
      // useCreateBooking() below still independently catches and surfaces
      // that constraint's 23P01 error regardless of what this check finds.
      // This exists only to give faster, more specific feedback in the
      // common (non-race) case.
      const { data: clashes, error: clashErr } = await supabase.rpc("provider_busy_ranges", {
        p_provider_id: p.id,
        p_from: start.toISOString(),
        p_to: end.toISOString(),
      });
      if (clashErr) throw clashErr;
      if (clashes && clashes.length > 0) {
        setRefusedSlots((rows) =>
          rememberRefusedBookingSlot(rows, { start, end, label: time ?? undefined }),
        );
        toast.error(t("bookFlow.slotTaken"));
        setInlineError({ screen: "when", message: t("bookFlow.slotTaken") });
        setTime(null);
        setSelectedSlot(null);
        setEditingReview(false);
        pushScreen("when", true);
        void slotsQ.refetch();
        return;
      }

      const submissionPayload = buildBookingRequest({
        providerId: p.id,
        serviceId: activeService.service.id,
        addressId: addressId!,
        forWhom,
        start,
        end,
        promoStatus,
        appliedPromoId,
        notes,
        eitherRequirements,
        requirementChoices,
        selectedCapability,
        supervisionMode: isBabysitting
          ? babysittingSupervisionForHome(bsAnswers.homePresence)
          : supervisionRequired && isSupervisionMode(supervisionMode)
            ? supervisionMode
            : null,
        children: isBabysitting ? childIds : null,
        babysittingDetails: isBabysitting ? buildBabysittingDetails(bsAnswers, childIds) : null,
        elderCareDetails: isElderCare
          ? buildElderCareDetails(ecAnswers, activeService?.service?.slug ?? null, elderCareType)
          : null,
      });
      const fingerprint = bookingSubmissionFingerprint(submissionPayload);
      idempotencyStateRef.current = resolveIdempotencyKey(idempotencyStateRef.current, fingerprint);

      const booking = await createBooking.mutateAsync({
        ...submissionPayload,
        idempotency_key: idempotencyStateRef.current.key,
      });
      createdBookingIdRef.current = booking.id;
      if (customerId) {
        rememberCreatedBooking(customerId, providerId, booking.id);
        clearBookingDraft(customerId, providerId);
      }

      if (
        shouldPersistEducationAfterBookingSuccess({
          bookingSucceeded: true,
          isTutoring,
          saveForNextTime: saveEducationForNextTime,
          draft: {
            educationCurriculumId: bookingEducation.educationCurriculumId || null,
            educationLevelId: bookingEducation.educationLevelId || null,
          },
          saved: {
            educationCurriculumId: studentEducation.educationCurriculumId,
            educationLevelId: studentEducation.educationLevelId,
          },
        })
      ) {
        const persistResult = await persistEducationProfileAfterBooking({
          save: () =>
            saveEducation.save({
              forWhom,
              education_curriculum_id: bookingEducation.educationCurriculumId || null,
              education_level_id: bookingEducation.educationLevelId || null,
            }),
        });
        if (!persistResult.ok) {
          toast.error(
            t(
              "studentEducation.saveFailed",
              "Your booking was created, but we could not save school details for next time.",
            ),
          );
        }
      }

      const paymentPlan = planPostCreatePayment(booking, selectedMethod);
      let onlineCheckoutStarted = false;
      if (paymentPlan.action === "create_now") {
        // Amount is loaded server-side from bookings.price_total inside useCreatePayment.
        try {
          const payment = await createPayment.mutateAsync({
            bookingId: booking.id,
            paymentMethodId: paymentPlan.paymentMethodId,
            methodType: paymentPlan.methodType,
          });
          if (payment?.id) {
            const walletResult = await applyWalletAtCheckout(supabase, payment.id);
            const captured = walletCheckoutCaptured(walletResult);
            if (paymentPlan.methodType === "online" && !captured) {
              const checkout = await redirectToPaymobCheckout(booking.id, payment.id);
              if (checkout.ok) {
                onlineCheckoutStarted = true;
              } else {
                toast.error(
                  checkout.message ||
                    t("payment.paymobStartFailed", "Could not start online payment."),
                );
              }
            }
          }
        } catch (pe: unknown) {
          const goToBookingWithPaymentMessage = (issueKey: string) => {
            const message = t("bookFlow.paymentCreatedContinueOnBooking", {
              detail: t(issueKey),
            });
            setInlineError({ screen: "review", message });
            toast.error(message);
            allowLeaveRef.current = true;
            void nav({
              to: "/booking/$id",
              params: { id: booking.id },
              search: { created: "1" },
              replace: true,
            });
          };
          if (isExistingBookingPaymentError(pe)) {
            const verified = await bookingHasRecordedPayment(booking.id);
            if (!verified) {
              goToBookingWithPaymentMessage("bookFlow.paymentRecordFailed");
              return;
            }
          } else {
            const issueKey = mapPaymentInsertError(pe) || "bookFlow.paymentRecordFailed";
            goToBookingWithPaymentMessage(issueKey);
            return;
          }
        }
      } else {
        stashPendingPayment(paymentPlan.bookingId, {
          paymentMethodId: paymentPlan.paymentMethodId,
          methodType: paymentPlan.methodType,
        });
        toast.info(t("bookFlow.paymentDeferred"));
      }
      if (!booking.idempotent_replay) {
        toast.success(t("bookFlow.created"));
        if (booking.created) markCustomerPushPromptPending();
      }
      if (onlineCheckoutStarted) return;
      allowLeaveRef.current = true;
      void nav({
        to: "/booking/$id",
        params: { id: booking.id },
        search: {
          ...(selectedMethod.method_type === "online" ? { paymob_checkout: "1" } : {}),
          created: "1",
        },
        replace: true,
      });
    } catch (e: any) {
      if (createdBookingIdRef.current) {
        allowLeaveRef.current = true;
        void nav({
          to: "/booking/$id",
          params: { id: createdBookingIdRef.current },
          search: { created: "1" },
          replace: true,
        });
        return;
      }
      const code = e instanceof BookingError ? e.code : null;
      setInlineError({
        screen: isSlotStaleBookingError(code) ? "when" : "review",
        message: getBookingErrorMessage(e, (key, fallback) => t(key, fallback ?? "")),
      });
      if (isSlotStaleBookingError(code)) {
        if (selectedSlot) {
          setRefusedSlots((rows) =>
            rememberRefusedBookingSlot(rows, { ...selectedSlot, label: time ?? undefined }),
          );
        }
        toast.error(getBookingErrorMessage(e, (key, fallback) => t(key, fallback ?? "")));
        setTime(null);
        setSelectedSlot(null);
        setEditingReview(false);
        pushScreen("when", true);
        void slotsQ.refetch();
        return;
      }
      toast.error(getBookingErrorMessage(e, (key, fallback) => t(key, fallback ?? "")));
    } finally {
      submittingRef.current = false;
      setSubmitBusy(false);
    }
  };

  const focusBookingField = (id: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    if (el instanceof HTMLElement) el.focus();
  };
  const next = () => {
    if (!canNext() && missingStep) {
      const hint = bookingFieldHintForStep(missingStep, isTutoring, {
        recipientReady: recipientMemberReady,
        recipientDetailsReady,
        babysittingDetails: isBabysitting,
        supervisionRequired,
        supervisionReady,
      });
      if (hint && hint.screen === stepKey) {
        setInlineError({ screen: stepKey, message: t(hint.messageKey) });
        focusBookingField(hint.focusId);
      } else if (hint) {
        pushScreen(hint.screen);
        setEditingReview(false);
        setInlineError({ screen: hint.screen, message: t(hint.messageKey) });
        queueMicrotask(() => focusBookingField(hint.focusId));
      } else {
        // No field hint for this step: still show why and open the missing step.
        const screen = bookingScreenForStep(missingStep, isTutoring);
        const message =
          disabledReason === "bookingUx.chooseRecipient"
            ? t("customerBooking.chooseRecipient", { name: p.name.split(" ")[0] })
            : disabledReason
              ? t(disabledReason)
              : t(`bookFlow.stepName.${missingStep}`);
        if (screen !== stepKey) {
          pushScreen(screen);
          setEditingReview(false);
        }
        setInlineError({ screen, message });
      }
      return;
    }
    if (stepKey === "review") void submit();
    else {
      setInlineError(null);
      pushScreen(nextBookingScreen(stepKey, editingReview));
      setEditingReview(false);
    }
  };
  const locale = formatLocale(lang);
  const firstName = p.name.split(" ")[0];
  const serviceName =
    (lang === "ar" ? activeService?.service?.name_ar : activeService?.service?.name_en) ?? "";
  const durationText = tutoringQuote
    ? t("bookFlow.sessionLine", { minutes: formatNumber(tutoringQuote.durationMin) })
    : fixedPackage
      ? t(
          packageLabel(activeService.service, lang).key,
          packageLabel(activeService.service, lang).values,
        )
      : t("customerBooking.duration", bookingHoursDurationParams(hours, lang));
  const whenText =
    date && selectedSlot
      ? t("customerBooking.whenSummary", bookingWhenValues(date, selectedSlot, locale, true))
      : t("bookFlow.dash");

  const handleBack = () => {
    if (submitBusy || createBooking.isPending || createPayment.isPending) return;
    const action = bookingBackAction(step, bookingHasChoices());
    if (action.type === "step") {
      const previousScreen = BOOKING_SCREENS[action.to];
      if (previousScreen) pushScreen(previousScreen, true);
      return;
    }
    if (action.type === "confirmExit") {
      setExitDialogOpen(true);
      return;
    }
    allowLeaveRef.current = true;
    void nav({ to: "/provider/$id", params: { id: p.id }, replace: true });
  };

  // Elder care is for adults: children are not listed at all.
  const recipientMembers = isElderCare
    ? eligibleElderRecipients(familyMembersQ.data ?? [])
    : (familyMembersQ.data ?? []);
  const recipientFields = (
    <Step
      title={t(isTutoring ? "bookFlow.forWhomTitle" : "customerBooking.who", { name: firstName })}
    >
      {isBabysitting ? (
        <BabysittingBookingDetails
          members={familyMembersQ.data ?? []}
          memberLabel={(member) => {
            const age = memberAgeTranslation(member.date_of_birth ?? "");
            return `${member.full_name ?? ""} · ${t(age.key, { count: age.count })}`;
          }}
          childIds={childIds}
          onChildIds={(ids) => {
            touch("forWhom");
            setChildIds(ids);
          }}
          answers={bsAnswers}
          onAnswers={setBsAnswers}
          terms={bsTerms}
          startAt={selectedSlot?.start ?? null}
        />
      ) : (
        <div className="apply-chips">
          {!isBabysitting && !isElderCare && (
            <CheckChip
              selected={forWhom === "myself"}
              onClick={() => {
                touch("forWhom");
                setForWhom("myself");
              }}
            >
              {t("bookFlow.forWhomMyself")}
            </CheckChip>
          )}
          {familyMembersQ.isError ? (
            <QueryError onRetry={() => familyMembersQ.refetch()} />
          ) : familyMembersQ.isLoading ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            recipientMembers.map((member) => {
              const selectable = isBabysitting
                ? familyMemberSelectableForBabysitting(member, selectedSlot?.start ?? null)
                : { ok: true };
              return (
                <CheckChip
                  key={member.id}
                  selected={forWhom === member.id}
                  disabled={!selectable.ok}
                  onClick={() => {
                    touch("forWhom");
                    setForWhom(member.id);
                  }}
                >
                  {member.full_name} ·{" "}
                  {t(memberAgeTranslation(member.date_of_birth).key, {
                    count: memberAgeTranslation(member.date_of_birth).count,
                  })}
                  {!selectable.ok && (
                    <span className="text-pro-12">{t("bookFlow.forWhomAgeOutOfRange")}</span>
                  )}
                </CheckChip>
              );
            })
          )}
          <button type="button" className="apply-chip" onClick={() => setDetailsSheet("member")}>
            {t("customerBooking.addMember")}
          </button>
        </div>
      )}
      {isBabysitting && (
        <button type="button" className="apply-chip" onClick={() => setDetailsSheet("member")}>
          {t("customerBooking.addMember")}
        </button>
      )}
      {familyMembersQ.isSuccess && recipientMembers.length === 0 && (
        <p className="text-pro-12 text-muted-foreground">
          {t(
            isBabysitting
              ? "customerRound2.forWhomNeedChild"
              : isElderCare
                ? "customerRound2.forWhomNeedElder"
                : "customerRound2.noFamilyMembers",
          )}
        </p>
      )}
    </Step>
  );

  return (
    <PhoneFrame bg="bg-background" wide>
      <main className="apply-ui apply-screen booking-screen" dir={lang === "ar" ? "rtl" : "ltr"}>
        <CustomerPageHeader
          title={t(`customerBooking.titles.${stepKey}`, { name: firstName })}
          subtitle={t("customerRound2.step", {
            step: formatNumber(step + 1),
            total: formatNumber(4),
          })}
          onBack={handleBack}
        />
        <div className="apply-content">
          <FeeDebtBanner />
          <RebookPrefillNoticeList notices={rebookNotices} />
          {inlineError?.screen === stepKey && (
            <p role="alert" className="booking-error">
              {inlineError.message}
            </p>
          )}
          {stepKey === "service" && (
            <>
              <div id="booking-services" className="booking-provider" tabIndex={-1}>
                <ProfileAvatar src={p.avatar} avatarStyle={p.avatarStyle} name={p.name} />
                <span className="booking-provider-text">
                  <b>{p.name}</b>
                  <small>
                    {/* New providers: no «0 · 0 حجز», only what is real. */}
                    {[
                      p.rating > 0 ? (
                        <span key="rating">
                          <Star size={13} className="inline text-warning" />{" "}
                          {formatNumber(p.rating)}
                        </span>
                      ) : null,
                      p.jobs > 0
                        ? t("customerBooking.jobs", {
                            count: p.jobs,
                            countLabel: formatNumber(p.jobs),
                          })
                        : null,
                      p.areas.length
                        ? p.areas.map((area) => localizedPlaceLabel(area, lang, t)).join(" · ")
                        : null,
                    ]
                      .filter(Boolean)
                      .map((part, i) => (
                        <span key={i}>
                          {i > 0 ? " · " : null}
                          {part}
                        </span>
                      ))}
                  </small>
                </span>
              </div>
              {services.length === 0 ? (
                <div>
                  <p>{t("bookFlow.noServices")}</p>
                  {otherProviders}
                </div>
              ) : (
                services.map((s: any) => {
                  const active = activeService?.service?.id === s.service.id;
                  const fixed = isFixedPackage(s.service);
                  const teaching = isTutoringCategorySlug(s.service.category?.slug);
                  const label =
                    (lang === "ar" ? s.service.name_ar : s.service.name_en) || s.service.name_en;
                  const approvedPrices = (capabilitiesQ.data ?? [])
                    .filter((cap) => cap.serviceId === s.service.id && cap.status === "approved")
                    .map((cap) =>
                      capabilitySessionPriceFromOption(cap, "in_person"),
                    );
                  const teachingSubtitle = approvedPrices.length
                    ? t("customerBooking.tutoringFrom", {
                        price: formatNumber(Math.min(...approvedPrices)),
                      })
                    : t("customerBooking.tutoringPrice");
                  const subtitle = fixed
                    ? applyServiceSubtitle(s.service, t)
                    : teaching
                      ? teachingSubtitle
                      : `${formatNumber(Number(s.price_override ?? p.hourlyRate))} ${t("pricePicker.hourUnit")}`;
                  return (
                    <ServiceCard
                      key={s.service.id}
                      selected={active}
                      title={label}
                      subtitle={subtitle}
                      trailing={
                        fixed && s.price_override != null ? (
                          <b className="booking-package-price">
                            {formatEGP(Number(s.price_override))}
                          </b>
                        ) : undefined
                      }
                      icon={
                        fixed ? (
                          s.service.fixed_start_time ? (
                            <Clock size={22} />
                          ) : (
                            <Sun size={22} />
                          )
                        ) : teaching ? (
                          <BookOpen size={22} />
                        ) : (
                          <UserRound size={22} />
                        )
                      }
                      onClick={() => {
                        touch("serviceId");
                        touch("supervisionMode");
                        touch("capabilityId");
                        touch("education");
                        setServiceId(s.service.id);
                        setCapabilityId(null);
                        if (isElderCareCategorySlug(s.service.category?.slug)) {
                          const def = defaultElderCareDurationHours(s.service.slug);
                          if (def != null) setDuration(`${def}h`);
                        }
                        clearSlot();
                      }}
                    >
                      {!teaching && !fixed && active
                        ? (() => {
                            const elderStepper = isElderCareCategorySlug(s.service.category?.slug)
                              ? elderCareHourlyStepperConfig(s.service.slug)
                              : null;
                            const stepper = elderStepper ?? { min: 2, max: 8, step: 2 };
                            if (
                              isElderCareCategorySlug(s.service.category?.slug) &&
                              !elderStepper
                            ) {
                              return null;
                            }
                            return (
                              <NumberStepper
                                value={parseInt(duration, 10)}
                                min={stepper.min}
                                max={stepper.max}
                                step={stepper.step}
                                unitLabel={t("customerBooking.hours")}
                                hint={t("customerBooking.hoursRange", {
                                  min: stepper.min,
                                  max: stepper.max,
                                })}
                                onChange={(nextHours) => {
                                  setDuration(`${nextHours}h`);
                                  clearSlot();
                                }}
                              />
                            );
                          })()
                        : null}
                      {fixed && s.price_override == null && (
                        <b className="text-pro-14">
                          {formatEGP(active ? subtotal : Number(s.price_override ?? p.hourlyRate))}{" "}
                          · {t("packages.fixedPrice")}
                        </b>
                      )}
                    </ServiceCard>
                  );
                })
              )}
              {isTutoring && (
                <>
                  {recipientFields}
                  {supervisionRequired && (
                    <SupervisionModeFields
                      value={supervisionMode}
                      onChange={(mode) => {
                        touch("supervisionMode");
                        setSupervisionMode(mode);
                      }}
                    />
                  )}
                  <Step title={t("bookFlow.pickCapability")}>
                    {requestedCapabilityMissing && (
                      <p className="booking-error">{t("bookFlow.capabilityUnavailable")}</p>
                    )}
                    {capabilitiesQ.isError ? (
                      <QueryError onRetry={() => capabilitiesQ.refetch()} />
                    ) : capabilitiesQ.isLoading ? (
                      <p role="status">{t("common.loading")}</p>
                    ) : !hasApprovedCapabilities ? (
                      <div>
                        <p>{t("customerRound2.noCapabilities")}</p>
                        {otherProviders}
                      </div>
                    ) : activeService?.service?.id ? (
                      <>
                        <TutoringCapabilityCascadeFields
                          serviceId={activeService.service.id}
                          serviceSlug={activeService.service.slug}
                          capabilities={capabilitiesQ.data ?? []}
                          pick={capabilityPick}
                          capabilityId={capabilityId}
                          onPickChange={(next, source) => {
                            touch("education");
                            setCapabilityPick(next);
                            setBookingEducation(
                              educationValueFromIds(next.curriculumId, next.levelId),
                            );
                            if (source !== "normalize") {
                              touch("capabilityId");
                              userPickedCapabilityRef.current = true;
                              clearSlot();
                            }
                          }}
                          onCapabilityChange={(id) => {
                            touch("capabilityId");
                            userPickedCapabilityRef.current = true;
                            setCapabilityId(id);
                            clearSlot();
                          }}
                        />
                        {!isLessonService ? (
                          <label className="apply-agree">
                            <input
                              type="checkbox"
                              checked={saveEducationForNextTime}
                              onChange={(event) =>
                                setSaveEducationForNextTime(event.target.checked)
                              }
                              className="sr-only"
                            />
                            <span
                              className={`apply-checkbox ${saveEducationForNextTime ? "on" : ""}`}
                            >
                              {saveEducationForNextTime && <Check size={14} />}
                            </span>
                            {t("studentEducation.saveForNextTime")}
                          </label>
                        ) : null}
                      </>
                    ) : null}
                  </Step>
                </>
              )}
            </>
          )}
          {stepKey === "when" && (
            <>
              <BookingVisitRequirements
                supervisionRequired={supervisionRequired}
                requirements={bookingRequirements}
              />
              <div id="booking-schedule" tabIndex={-1}>
                <BookingWhen
                  providerId={providerId}
                  serviceId={activeService?.service?.id ?? serviceId ?? ""}
                  addressId={slotAddressId}
                  service={activeService?.service ?? {}}
                  durationMinutes={selectedCapability?.durationMin || hours * 60 || 120}
                  maxAdvanceDays={bookingSettingsQ.data?.max_advance_days}
                  cairoTime
                  locale={locale}
                  date={date}
                  time={time}
                  slots={packageSlots}
                  loading={slotsQ.isLoading || slotsQ.isFetching || scanningSchedule}
                  error={slotsQ.isError}
                  onRetry={() => void slotsQ.refetch()}
                  onDateChange={(day) => {
                    userPickedDateRef.current = true;
                    setScanningSchedule(false);
                    setDate(day);
                    clearSlot();
                  }}
                  onTimeChange={(slot) => {
                    setTime(slot.label);
                    setSelectedSlot({ start: slot.start, end: slot.end });
                    setInlineError(null);
                  }}
                  refusedSlots={refusedSlots}
                  slotsDataUpdatedAt={slotsQ.dataUpdatedAt}
                />
                {!slotsQ.isLoading && packageSlots.length === 0 && otherProviders}
              </div>
            </>
          )}
          {stepKey === "whereWho" && (
            <Step title={t("customerBooking.address")} sub={t("customerRound2.addressSub")}>
              <div id="booking-addresses" tabIndex={-1} />
              {addrsQ.isError ? (
                <QueryError onRetry={() => addrsQ.refetch()} />
              ) : addrsQ.isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="h-16 animate-pulse rounded-2xl bg-surface-2" />
                  ))}
                </div>
              ) : bookableAddresses.length === 0 ? (
                <EmptyState
                  icon="map-pin"
                  title={t("customerRound2.noBookableAddress", "Add an address to continue")}
                  body={
                    (addrsQ.data?.length ?? 0) > 0
                      ? t(
                          "customerRound2.addressesNeedLocation",
                          "Your saved addresses are missing a pinned location. Add one to book.",
                        )
                      : t("customerRound2.noAddressesYet", "You haven't saved an address yet.")
                  }
                  action={
                    <button
                      type="button"
                      onClick={() => setDetailsSheet("address")}
                      className="focus-ring tap-scale inline-flex items-center gap-1.5 rounded-full bg-brand px-5 py-3 text-pro-14 font-extrabold text-brand-foreground"
                    >
                      {t("customerBooking.addAddress")}
                    </button>
                  }
                />
              ) : (
                <div className="space-y-2">
                  {bookableAddresses.map((a: any) => {
                    const Icon =
                      a.label === "home"
                        ? Home
                        : a.label === "work"
                          ? Briefcase
                          : a.label === "family"
                            ? Users
                            : MapPin;
                    const title =
                      a.label === "other"
                        ? a.custom_label || t("addresses.label.other")
                        : t(`addresses.label.${a.label}`);
                    const lineParts = [
                      a.street ?? a.line1,
                      a.building,
                      a.compound,
                      a.area ? localizedPlaceLabel(a.area, lang, t) : "",
                    ].filter(Boolean);
                    return (
                      <button
                        key={a.id}
                        onClick={() => {
                          touch("addressId");
                          setAddressId(a.id);
                        }}
                        aria-pressed={addressId === a.id}
                        className={`booking-option ${addressId === a.id ? "on" : ""}`}
                      >
                        <span className="apply-tile">
                          <Icon size={20} />
                        </span>
                        <div className="booking-option-text">
                          <div className="text-pro-14 font-bold">{title}</div>
                          <div className="text-pro-12 text-muted-foreground">
                            {lineParts.join(", ")}
                          </div>
                        </div>
                        <span
                          className={`booking-radio ${addressId === a.id ? "on" : ""}`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setDetailsSheet("address")}
                    className="focus-ring flex w-full items-center gap-2 rounded-[1.25rem] border border-dashed border-brand/40 p-3.5 text-pro-14 font-extrabold text-brand-text"
                  >
                    {t("customerBooking.addAddress")}
                  </button>
                </div>
              )}
              {selectedAddress && (
                <div className="mt-3">
                  {bookableQ.isError ? (
                    <QueryError onRetry={() => bookableQ.refetch()} />
                  ) : bookableQ.isLoading || bookableQ.isFetching ? (
                    <div className="h-10 animate-pulse rounded-xl bg-surface-2" />
                  ) : addressOutside ? (
                    <div className="flex flex-wrap items-start gap-2 rounded-[1.25rem] bg-brand/8 px-3.5 py-2.5 text-pro-12 font-bold text-brand-text">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {t("bookingUx.outsideArea")}
                      <button
                        type="button"
                        className="min-h-11 underline"
                        onClick={() => {
                          document
                            .getElementById("booking-addresses")
                            ?.scrollIntoView({ block: "center" });
                          document.getElementById("booking-addresses")?.focus();
                        }}
                      >
                        {t("bookingUx.changeAddress")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailsSheet("address")}
                        className="inline-flex min-h-11 items-center underline"
                      >
                        {t("customerBooking.addAddress")}
                      </button>
                    </div>
                  ) : zoneQ.data ? (
                    <div className="flex items-center gap-2 rounded-full bg-success/10 px-3.5 py-2.5 text-pro-12 font-bold text-foreground">
                      <MapPin className="h-3.5 w-3.5 text-success" />
                      {t("bookFlow.zoneServed", "Serves {{zone}}", {
                        zone: lang === "ar" ? zoneQ.data.name_ar : zoneQ.data.name_en,
                      })}
                    </div>
                  ) : null}
                </div>
              )}
            </Step>
          )}

          {stepKey === "whereWho" && !isTutoring && recipientFields}
          {stepKey === "whereWho" && isElderCare && (
            <ElderCareBookingDetails
              providerCareType={elderCareType}
              serviceSlug={activeService?.service?.slug}
              answers={ecAnswers}
              onAnswers={setEcAnswers}
            />
          )}
          {stepKey === "whereWho" && supervisionRequired && !isTutoring && !isElderCare && !isBabysitting && (
            <SupervisionModeFields
              value={supervisionMode}
              onChange={(mode) => {
                touch("supervisionMode");
                setSupervisionMode(mode);
              }}
            />
          )}
          {stepKey === "whereWho" &&
            (!requirementsQ.isSuccess || bookingRequirements.length > 0) && (
              <Step
                title={t("bookFlow.requirementsTitle", "Requirements")}
                sub={t(
                  "customerRound2.requirementsSub",
                  "Some items for this service need to be arranged.",
                )}
              >
                {requirementsQ.isError ? (
                  <QueryError onRetry={() => requirementsQ.refetch()} />
                ) : !requirementsQ.isSuccess ? (
                  <p role="status">{t("common.loading")}</p>
                ) : bookingRequirements.length === 0 ? (
                  <p className="text-pro-14 text-muted-foreground">
                    {t("bookFlow.noRequirements", "Nothing extra needed for this service.")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {bookingRequirements.map((r: any) => {
                      const name = lang === "ar" ? r.name_ar : r.name_en;
                      if (r.fulfillment_mode !== "either") {
                        return (
                          <Card key={r.id} className="p-3 text-pro-14">
                            <div className="font-bold">{name}</div>
                            <div className="text-pro-12 text-muted-foreground">
                              {r.fulfillment_mode === "provider"
                                ? t(
                                    "bookFlow.reqProviderProvides",
                                    "Provided by your professional — {{fee}}",
                                    { fee: formatEGP(Number(r.provider_extra_fee)) },
                                  )
                                : t("bookFlow.reqYouProvide", "You provide this")}
                            </div>
                          </Card>
                        );
                      }
                      const choice = requirementChoices[r.id];
                      return (
                        <Card key={r.id} className="p-3">
                          <div className="text-pro-14 font-bold">{name}</div>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <button
                              onClick={() =>
                                setRequirementChoices((c) => ({ ...c, [r.id]: "customer" }))
                              }
                              aria-pressed={choice === "customer"}
                              className={`apply-chip ${choice === "customer" ? "on" : ""}`}
                            >
                              {t("bookFlow.reqIWillProvide", "I will provide it")}
                            </button>
                            <button
                              onClick={() =>
                                setRequirementChoices((c) => ({ ...c, [r.id]: "provider" }))
                              }
                              aria-pressed={choice === "provider"}
                              className={`apply-chip ${choice === "provider" ? "on" : ""}`}
                            >
                              {t("bookFlow.reqProviderWillProvide", "Provider provides — {{fee}}", {
                                fee: formatEGP(Number(r.provider_extra_fee)),
                              })}
                            </button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </Step>
            )}

          {stepKey === "whereWho" && (
            <label>
              <span className="apply-label">{t("customerBooking.notes", { name: firstName })}</span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("customerRound2.notesPlaceholder")}
                className="booking-notes"
              />
            </label>
          )}
          {stepKey === "review" && (
            <>
              <div>
                <ReviewRow
                  label={t("bookFlow.stepName.service")}
                  value={`${serviceName} · ${durationText}`}
                  onEdit={() => editScreen("service")}
                />
                <ReviewRow
                  label={t("bookFlow.rowDate")}
                  value={whenText}
                  onEdit={() => editScreen("when")}
                />
                <ReviewRow
                  label={t("bookFlow.rowAddress")}
                  value={reviewAddressLine}
                  onEdit={() => editScreen("whereWho")}
                />
                <ReviewRow
                  label={t("customerBooking.recipient")}
                  value={forWhomLabel}
                  onEdit={() => editScreen(isTutoring ? "service" : "whereWho")}
                />
                {isBabysitting
                  ? babysittingAnswerSummaryRows(bsAnswers, t, (parts) =>
                      parts.join(lang === "ar" ? "، " : ", "),
                    ).map((row) => (
                      <ReviewRow
                        key={row.label}
                        label={row.label}
                        value={row.value}
                        onEdit={() => editScreen("whereWho")}
                      />
                    ))
                  : supervisionRequired && isSupervisionMode(supervisionMode)
                    ? (
                        <ReviewRow
                          label={t("bookFlow.supervision.label")}
                          value={supervisionModeOptionLabel(supervisionMode, t)}
                          onEdit={() => editScreen(isTutoring ? "service" : "whereWho")}
                        />
                      )
                    : null}
                {notes && (
                  <ReviewRow
                    label={t("bookFlow.rowNotes")}
                    value={notes}
                    onEdit={() => editScreen("whereWho")}
                  />
                )}
                <CustomerPreparationNotesSection
                  notes={activeService?.preparation_notes}
                  providerServiceId={activeService?.id}
                  className="mt-3"
                />
              </div>
              <div className="booking-bill">
                <Row
                  label={
                    tutoringQuote
                      ? t("bookFlow.sessionLine", {
                          minutes: formatNumber(tutoringQuote.durationMin),
                        })
                      : fixedPackage
                        ? t("packages.fixedPrice")
                        : t("customerBooking.rateLine", {
                            rate: formatEGP(ratePerHour),
                            ...bookingHoursDurationParams(hours, lang),
                          })
                  }
                  value={formatEGP(extraChildrenTotal > 0 ? baseSubtotal : subtotal)}
                />
                {extraChildrenTotal > 0 && (
                  <Row
                    label={t("babysittingBooking.extraChildrenLine", {
                      price: formatEGP(Number(bsTerms?.extra_child_price ?? 0)),
                      ...bookingHoursDurationParams(hours, lang),
                    })}
                    value={formatEGP(extraChildrenTotal)}
                  />
                )}
                <Row label={t("bookFlow.serviceFee")} value={formatEGP(fee)} />
                <Row label={t("customerRound2.vat")} value={formatEGP(vat)} />
                {extrasTotal > 0 && (
                  <Row label={t("bookFlow.extrasTotal")} value={formatEGP(extrasTotal)} />
                )}
                {travelFee > 0 && (
                  <Row label={t("bookFlow.travelFee")} value={formatEGP(travelFee)} />
                )}
                {promoDiscount > 0 && (
                  <Row label={t("bookFlow.promoDiscount")} value={`-${formatEGP(promoDiscount)}`} />
                )}
                {carriedFees > 0 && (
                  <Row label={t("bookFlow.carriedFees")} value={formatEGP(carriedFees)} />
                )}
                {checkoutWalletSplit ? (
                  <>
                    <Row
                      label={t("bookFlow.walletFromCheckout")}
                      value={`-${formatEGP(checkoutWalletSplit.walletPart)}`}
                    />
                    {!checkoutWalletSplit.walletOnly ? (
                      <Row
                        label={t("bookFlow.walletRemainder")}
                        value={formatEGP(checkoutWalletSplit.cardPart)}
                      />
                    ) : null}
                  </>
                ) : null}
                <div className="booking-total">
                  <span>{t("bookFlow.total")}</span>
                  <span>{formatEGP(amountDue)}</span>
                </div>
              </div>
              {(walletBalancesQ.data?.available_amount ?? 0) > 0 ? (
                <div
                  data-testid="pay-wallet"
                  className="flex items-center justify-between rounded-[1.375rem] bg-[var(--site-soft)] px-4 py-3 shadow-[var(--site-card-shadow)]"
                >
                  <span className="text-pro-14 font-extrabold">
                    {t("bookFlow.walletBalanceLabel")}
                  </span>
                  <span className="text-pro-14 font-bold">
                    {t("bookFlow.walletAvailable", {
                      amount: formatEGP(walletBalancesQ.data?.available_amount ?? 0),
                    })}
                  </span>
                </div>
              ) : null}
              {billingQ.isError && <QueryError onRetry={() => billingQ.refetch()} />}
            </>
          )}
          {stepKey === "review" && activeService?.service?.id && (
            <Step title={t("bookFlow.paymentTitle")} sub={t("customerRound2.paymentSub")}>
              <CheckoutPromoPicker
                serviceId={activeService.service.id}
                serviceMode="in_person"
                subtotal={subtotal}
                applied={
                  promoStatus === "applied" && appliedPromoId
                    ? {
                        id: appliedPromoId,
                        discount: promoDiscount,
                        code: promoCode,
                      }
                    : null
                }
                onApplied={(value) => {
                  if (value) {
                    setPromoCode(value.code);
                    setPromoDiscount(value.discount);
                    setAppliedPromoId(value.id);
                    setPromoStatus("applied");
                    toast.success(
                      t("bookFlow.promoApplied", { amount: formatEGP(value.discount) }),
                    );
                  } else {
                    setPromoCode("");
                    setPromoDiscount(0);
                    setAppliedPromoId(null);
                    setPromoStatus("idle");
                  }
                }}
              />
              {walletOnlyCheckout ? (
                <p className="text-pro-13 font-semibold text-muted-foreground">
                  {t("payment.walletCoversAll", {
                    wallet: formatEGP(walletBalancesQ.data?.available_amount ?? 0),
                  })}
                </p>
              ) : methodsQ.isLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="h-[72px] animate-pulse rounded-2xl bg-surface-2" />
                  ))}
                </div>
              ) : methodsQ.isError ? (
                <div className="rounded-[1.25rem] bg-brand/8 p-4 text-center">
                  <p className="text-pro-14 font-bold text-brand-text">
                    {t("customerRound2.paymentLoadError")}
                  </p>
                  <button
                    onClick={() => methodsQ.refetch()}
                    className="mt-2 text-pro-12 font-extrabold text-brand-text underline"
                  >
                    {t("common.retry")}
                  </button>
                </div>
              ) : (methodsQ.data ?? []).length === 0 ? (
                <div>
                  <p className="text-pro-14 text-muted-foreground">
                    {t("customerRound2.paymentEmpty")}
                  </p>
                  <Link
                    to={"/help" as "/help"}
                    className="inline-flex min-h-11 items-center px-3 font-bold text-brand-text"
                  >
                    {t("bookingUx.contactSupport")}
                  </Link>
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {methodsQ.data!.map((m) => {
                      const label = lang === "ar" ? m.name_ar : m.name_en;
                      const sub =
                        (lang === "ar" ? m.instructions_ar : m.instructions_en) ?? undefined;
                      return (
                        <PayOption
                          key={m.id}
                          icon={<PaymentMethodIcon methodType={m.method_type} code={m.code} />}
                          brands={
                            m.method_type === "online" ? (
                              <CardBrands className="mt-2 justify-self-start" />
                            ) : null
                          }
                          label={label}
                          sub={sub}
                          active={paymentMethodId === m.id}
                          onClick={() => setPaymentMethodId(m.id)}
                        />
                      );
                    })}
                  </div>
                  <PaymentMethodInstructions
                    method={methodsQ.data!.find((m) => m.id === paymentMethodId) ?? null}
                    lang={lang}
                    t={t}
                  />
                </>
              )}
              <div className="mt-4 flex items-center justify-center gap-1.5 text-pro-12 font-semibold text-muted-foreground">
                <Check className="h-3 w-3 text-success" aria-hidden="true" />
                {t("customerRound2.encrypted")}
              </div>
              {tutoringQuote ? (
                <p className="mt-3 text-center text-pro-14 font-extrabold">
                  {t("bookFlow.sessionLine", { minutes: formatNumber(tutoringQuote.durationMin) })}{" "}
                  · {formatEGP(tutoringQuote.sessionPrice)}
                </p>
              ) : null}
            </Step>
          )}
        </div>
        {missingStep && bookingScreenForStep(missingStep, isTutoring) !== stepKey && (
          <button
            type="button"
            className="booking-add px-5"
            onClick={() => editScreen(bookingScreenForStep(missingStep, isTutoring))}
          >
            {t(`bookFlow.stepName.${missingStep}`)}
          </button>
        )}
        {stepKey === "review" && (walletOnlyCheckout || paymentMethodId) && !methodsQ.isError && (
          <p className="px-5 text-pro-12 text-muted-foreground">
            {walletOnlyCheckout ? t("payment.payWithWallet") : t(paymentCopy.next)}
          </p>
        )}
        <StickyCta
          onClick={
            stepKey === "review" && noPaymentMethods
              ? () => {
                  void nav({ to: "/help" as "/help" });
                }
              : next
          }
          disabled={submitBusy || createBooking.isPending || createPayment.isPending}
          hint={
            disabledReason
              ? disabledReason === "bookingUx.chooseRecipient"
                ? t("customerBooking.chooseRecipient", { name: firstName })
                : t(disabledReason)
              : undefined
          }
        >
          {submitBusy || createBooking.isPending || createPayment.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : stepKey === "review" && noPaymentMethods ? (
            t("bookingUx.contactSupport")
          ) : stepKey === "review" ? (
            t("customerBooking.confirm", { total: formatEGP(amountDue) })
          ) : (
            t(bookingScreenPrimaryCtaKey(stepKey, editingReview), { total: formatEGP(amountDue) })
          )}
        </StickyCta>
        {detailsSheet && (
          <BookingDetailsSheet
            kind={detailsSheet}
            firstAddress={(addrsQ.data?.length ?? 0) === 0}
            onClose={() => {
              setDetailsSheet(null);
              void addrsQ.refetch();
              void familyMembersQ.refetch();
            }}
          />
        )}
      </main>
      <AlertDialog open={exitDialogOpen} onOpenChange={setExitDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("bookFlow.exitTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("bookFlow.exitBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("bookFlow.exitKeep")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setExitDialogOpen(false);
                leaveBooking("/home");
              }}
            >
              {t("bookFlow.exitLeave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PhoneFrame>
  );
}

/** Receiver handle + Copy button for the selected method, when it has one (e.g. InstaPay). */
function PaymentMethodInstructions({
  method,
  lang,
  t,
}: {
  method: any;
  lang: string;
  t: (k: string, o?: any) => string;
}) {
  if (!method) return null;
  const config = (method.public_config ?? {}) as Record<string, unknown>;
  const handle = typeof config.handle === "string" ? config.handle : null;
  const note = typeof config.note === "string" ? config.note : null;
  if (!handle) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(handle);
      toast.success(t("payment.handleCopied"));
    } catch {
      toast.error(t("payment.copyFailed"));
    }
  };

  return (
    <div className="mt-3 space-y-2 rounded-2xl bg-surface-2 p-3">
      <div className="text-pro-12 font-bold uppercase tracking-wider text-muted-foreground">
        {t("payment.transferTo")}
      </div>
      <button
        onClick={copy}
        className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface p-3 text-start active:scale-[0.99]"
        aria-label={t("payment.copyHandle")}
      >
        <div className="min-w-0">
          <div className="text-pro-12 text-muted-foreground">
            {lang === "ar" ? method.name_ar : method.name_en}
          </div>
          <div className="truncate text-pro-14 font-extrabold text-brand-text" dir="ltr">
            {handle}
          </div>
        </div>
        <Copy className="h-4 w-4 text-muted-foreground" />
      </button>
      {note && <p className="text-pro-12 text-muted-foreground">{note}</p>}
    </div>
  );
}

function Step({ title, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="booking-section">
      <h2 className="apply-label">{title}</h2>
      {children}
    </section>
  );
}

function ReviewRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="booking-review-row">
      <span className="booking-review-text">
        <small>{label}</small>
        <b>{value}</b>
      </span>
      <button
        type="button"
        className="booking-edit"
        onClick={onEdit}
        aria-label={`${t("common.edit")} ${label}`}
      >
        {t("common.edit")}
      </button>
    </div>
  );
}

function PayOption({
  icon,
  label,
  sub,
  brands,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  sub?: string;
  brands?: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`booking-option ${active ? "on" : ""}`}
    >
      <span className="apply-tile">{icon}</span>
      <span className="booking-option-text">
        <b>{label}</b>
        <small>{sub}</small>
        {brands}
      </span>
      <span className={`booking-radio ${active ? "on" : ""}`} aria-hidden="true" />
    </button>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
