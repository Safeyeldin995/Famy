import { readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { useOnlineCancellationPolicySummary } from "@/lib/online/useOnlineCancellationPolicy";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { markCustomerPushPromptPending } from "@/lib/push-prompt";
import { PrimaryButton } from "@/components/famio/ui";
import { FirstLessonGuaranteePromise } from "@/components/booking/FirstLessonGuarantee";
import { TutoringCapabilityCascadeFields } from "@/components/booking/TutoringCapabilityCascadeFields";
import {
  useAvailableSlots,
  useBookableServiceIds,
  useCreateBooking,
  useFirstBookableDay,
  useNearestBookableDayAfter,
  useProviderBookingSettings,
  useProviderServices,
  useSlotDayEmptyReason,
} from "@/lib/db/queries";
import {
  nearestBookableDayLabel,
  slotDayEmptyMessageKey,
  slotDayEmptyMessageParams,
} from "@/lib/booking/slotDayPresentation";
import { useApprovedTeachingCapabilities } from "@/lib/db/teaching-queries";
import { buildBookingRequest } from "@/lib/booking/bookingRequest";
import { useBillingSettings } from "@/lib/db/settings-queries";
import { onlineLessonRequestQuote } from "@/lib/online/onlineLessonRequestQuote";
import { formatSlotLabel } from "@/lib/online/onlineSlotLabel";
import { bookingFamilyMemberId } from "@/lib/booking/babysittingRecipient";
import { onlineWebLessonPath } from "@/lib/web/onlineWebSurface";
import { v5Card, v5Selection } from "@/lib/web/v5Classes";
import { OnlineWebCustomerDobGate } from "@/components/online/OnlineWebCustomerDobGate";
import {
  isTutoringCategorySlug,
  onlineTeachingCapabilities,
} from "@/lib/tutoring/teachingCapabilities";
import { getBookingErrorMessage } from "@/lib/booking/errors";
import {
  CheckoutPromoPicker,
  type AppliedCheckoutPromo,
} from "@/components/booking/CheckoutPromoPicker";
import {
  cairoDayStrip,
  cairoTodayStart,
  localMidnightForCairoInstant,
  sameCairoCalendarDay,
  ONLINE_WEB_TIME_ZONE,
} from "@/lib/online/onlineWebCairoTime";
import { formatEGP, formatDate, formatTime, formatLocale, formatNumber } from "@/lib/format";
import { currentLang } from "@/lib/i18n";
import type { CapabilityPickValue } from "@/lib/tutoring/providerCapabilityCascade";
import type { TeachingCapabilityOption } from "@/lib/tutoring/teachingCapabilities";
import { capabilityForBookingQuote } from "@/lib/tutoring/capabilitySessionPrice";
import { resolveOnlineLessonRefreshBeforeSubmit } from "@/lib/tutoring/onlineLessonRefreshSubmit";
import { validatePromoCode } from "@/lib/db/promo-codes-queries";
import { useMyFeeDebts } from "@/lib/db/debt-queries";
import { useAuth } from "@/lib/auth/useAuth";
import { useMyProfile } from "@/lib/db/queries";
import { useActiveFamilyMembers } from "@/lib/db/family-members-queries";
import { useCustomerEducationProfile } from "@/lib/db/student-education-queries";
import {
  MYSELF_LEARNER_ID,
  buildLearnerOptions,
  findLearner,
  initialLearnerId as pickInitialLearner,
  learnerFamilyMemberId,
  shouldAskForWhom,
} from "@/lib/tutoring/studentLearnerFlow";
import { chipClass } from "@/components/student/StudentProfileSteps";
import { memberAgeFromDate } from "@/lib/familyMemberAge";
import { ONLINE_PARENT_SUPERVISION_MODE } from "@/lib/online/onlineBookingLearnerAge";
import { Checkbox } from "@/components/ui/checkbox";

type Props = {
  providerId: string;
  /** «الحجز لمين؟» choice carried from the matched tutors list ("myself" or a child id). */
  initialLearnerId?: string;
  /** The matched capability (subject + system + grade, price and duration) to preselect. */
  initialCapabilityId?: string;
};

export function OnlineLessonRequestForm({
  providerId,
  initialLearnerId,
  initialCapabilityId,
}: Props) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const servicesQ = useProviderServices(providerId);
  const bookableQ = useBookableServiceIds(providerId, undefined, "online");
  const create = useCreateBooking();
  const billingQ = useBillingSettings();
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [capabilityPick, setCapabilityPick] = useState<CapabilityPickValue>({
    subjectCode: "",
    curriculumId: "",
    levelId: "",
  });
  const [capabilityId, setCapabilityId] = useState<string | null>(null);
  const lang = currentLang();
  const locale = formatLocale(lang);
  const [day, setDay] = useState(() => cairoTodayStart());
  const [slotStart, setSlotStart] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<AppliedCheckoutPromo | null>(null);
  const [submitNotice, setSubmitNotice] = useState<
    | "load_failed"
    | "capability_unavailable"
    | "session_price_changed"
    | "promo_invalidated"
    | null
  >(null);
  const [refreshingSubmit, setRefreshingSubmit] = useState(false);
  const { user } = useAuth();
  const feeDebtsQ = useMyFeeDebts(user?.id);
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const userPickedDateRef = useRef(false);
  const whenScheduleInitRef = useRef(false);
  const cancelPolicy = useOnlineCancellationPolicySummary();
  const profileQ = useMyProfile();
  const membersQ = useActiveFamilyMembers();
  const educationQ = useCustomerEducationProfile();
  const learners = useMemo(
    () =>
      buildLearnerOptions({
        selfFullName: profileQ.data?.full_name,
        selfProfile: educationQ.data,
        children: (membersQ.data ?? []).map((m) => ({
          id: m.id,
          full_name: m.full_name,
          education_curriculum_id: m.education_curriculum_id,
          education_level_id: m.education_level_id,
        })),
      }),
    [profileQ.data?.full_name, educationQ.data, membersQ.data],
  );
  const [learnerId, setLearnerId] = useState<string>(initialLearnerId ?? MYSELF_LEARNER_ID);
  useEffect(() => {
    if (membersQ.isSuccess) setLearnerId((cur) => pickInitialLearner(learners, cur));
  }, [learners, membersQ.isSuccess]);
  const learner = findLearner(learners, learnerId);
  // The 18+ birth date belongs to the account owner, who books for «أنا».
  // A child's age is checked by the server from the child's record.
  const bookingForSelf = learnerId === MYSELF_LEARNER_ID;
  // A parent may book an online lesson for their own child under 12 once they confirm they will
  // be with the child or supervising (the server stores it as supervision_mode 'parent_online').
  const selectedChild = bookingForSelf
    ? null
    : ((membersQ.data ?? []).find((m) => m.id === learnerId) ?? null);
  const childAge = selectedChild?.date_of_birth
    ? memberAgeFromDate(selectedChild.date_of_birth)
    : null;
  const childNeedsParentSupervision = Boolean(selectedChild && childAge && childAge.years < 12);
  const [parentSupervised, setParentSupervised] = useState(false);
  useEffect(() => {
    setParentSupervised(false);
  }, [learnerId]);
  const parentSupervisionMissing = childNeedsParentSupervision && !parentSupervised;

  const tutoringServices = useMemo(() => {
    const bookable = bookableQ.data;
    if (!bookable) return [];
    return (servicesQ.data ?? []).filter(
      (row: { service?: { id?: string; slug?: string; category?: { slug?: string } } }) => {
        const id = row.service?.id;
        return !!id && bookable.has(id) && isTutoringCategorySlug(row.service?.category?.slug);
      },
    );
  }, [bookableQ.data, servicesQ.data]);

  useEffect(() => {
    if (!tutoringServices.length) {
      setServiceId(null);
      return;
    }
    if (
      serviceId &&
      tutoringServices.some((row: { service?: { id?: string } }) => row.service?.id === serviceId)
    ) {
      return;
    }
    setServiceId(tutoringServices[0]?.service?.id ?? null);
    setCapabilityId(null);
    setSlotStart(null);
  }, [serviceId, tutoringServices]);

  const activeService = useMemo(
    () =>
      tutoringServices.find(
        (row: { service?: { id?: string } }) => row.service?.id === serviceId,
      ) ??
      tutoringServices[0] ??
      null,
    [serviceId, tutoringServices],
  );
  const resolvedServiceId = activeService?.service?.id ?? null;
  const serviceSlug = activeService?.service?.slug ?? null;

  const capabilitiesQ = useApprovedTeachingCapabilities(providerId, resolvedServiceId ?? undefined);
  const capabilities = onlineTeachingCapabilities(capabilitiesQ.data ?? []);
  const selectedCapability: TeachingCapabilityOption | null =
    capabilities.find((row) => row.id === capabilityId) ?? null;

  // Coming from the matched list: switch to the capability's service and preselect it once.
  const appliedCapRef = useRef<string | null>(null);
  const capServiceQ = useApprovedTeachingCapabilities(providerId);
  useEffect(() => {
    if (!initialCapabilityId || appliedCapRef.current === initialCapabilityId) return;
    const cap = onlineTeachingCapabilities(capServiceQ.data ?? []).find(
      (row) => row.id === initialCapabilityId,
    );
    if (!cap) return;
    if (cap.serviceId !== resolvedServiceId) {
      setServiceId(cap.serviceId);
      return;
    }
    appliedCapRef.current = initialCapabilityId;
    setCapabilityPick({
      subjectCode: cap.subjectCode,
      curriculumId: cap.curriculumId,
      levelId: cap.levelId,
    });
    setCapabilityId(cap.id);
  }, [initialCapabilityId, capServiceQ.data, resolvedServiceId]);

  // Otherwise prefill the learner's saved system and grade (the parent still picks the subject).
  useEffect(() => {
    if (initialCapabilityId && appliedCapRef.current === initialCapabilityId) return;
    if (!learner?.curriculumId || !learner.levelId) return;
    setCapabilityPick((cur) =>
      cur.curriculumId || cur.levelId
        ? cur
        : {
            subjectCode: cur.subjectCode,
            curriculumId: learner.curriculumId ?? "",
            levelId: learner.levelId ?? "",
          },
    );
  }, [learner?.curriculumId, learner?.levelId, initialCapabilityId]);
  const slotMinutes = selectedCapability?.durationMin ?? 0;
  const slotsDay = useMemo(() => localMidnightForCairoInstant(day), [day]);
  const slotLoadOpts = useMemo(
    () => ({
      serviceId: resolvedServiceId,
      addressId: null,
      serviceMode: "online" as const,
      cairoTime: true as const,
    }),
    [resolvedServiceId],
  );
  const onlineSettings = useProviderBookingSettings(providerId, {
    serviceId: resolvedServiceId,
    serviceMode: "online",
  });
  const slotsQ = useAvailableSlots(providerId, slotsDay, slotMinutes || 60, slotLoadOpts);
  const slotDayEmptyQ = useSlotDayEmptyReason(
    providerId,
    slotsDay,
    slotMinutes || 60,
    slotLoadOpts,
    activeService?.service ?? null,
    !!selectedCapability &&
      !slotsQ.isLoading &&
      !slotsQ.isFetching &&
      !slotsQ.isError &&
      (slotsQ.data ?? []).length === 0,
  );
  const firstBookableDayQ = useFirstBookableDay(
    providerId,
    slotMinutes || 60,
    slotLoadOpts,
    onlineSettings.data?.max_advance_days,
    activeService?.service ?? null,
    !!selectedCapability && !userPickedDateRef.current,
  );
  const nearestBookableQ = useNearestBookableDayAfter(
    providerId,
    slotsDay,
    slotMinutes || 60,
    slotLoadOpts,
    onlineSettings.data?.max_advance_days,
    activeService?.service ?? null,
    !!selectedCapability &&
      !slotsQ.isLoading &&
      !slotsQ.isFetching &&
      (slotsQ.data ?? []).filter((s) => s.available !== false).length === 0 &&
      !!slotDayEmptyQ.reason &&
      slotDayEmptyQ.reason.kind !== "has_slots",
  );
  const availableSlots = useMemo(
    () => (slotsQ.data ?? []).filter((s) => s.available !== false),
    [slotsQ.data],
  );

  useEffect(() => {
    setSlotStart(null);
  }, [capabilityId, day]);

  useEffect(() => {
    if (!userPickedDateRef.current) whenScheduleInitRef.current = false;
  }, [capabilityId, resolvedServiceId]);

  useEffect(() => {
    if (!selectedCapability) {
      whenScheduleInitRef.current = false;
      return;
    }
    if (userPickedDateRef.current || whenScheduleInitRef.current) return;
    if (firstBookableDayQ.isLoading || firstBookableDayQ.isFetching) return;
    whenScheduleInitRef.current = true;
    if (firstBookableDayQ.data) {
      setDay(firstBookableDayQ.data);
    }
  }, [
    selectedCapability,
    firstBookableDayQ.data,
    firstBookableDayQ.isFetching,
    firstBookableDayQ.isLoading,
  ]);

  useEffect(() => {
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [resolvedServiceId, capabilityId, slotStart?.toISOString()]);

  const dayOptions = useMemo(() => cairoDayStrip(14), []);

  // The discount depends on the lesson price, so a code is re-applied after
  // the service or the capability changes.
  useEffect(() => {
    setAppliedPromo(null);
  }, [resolvedServiceId, capabilityId]);

  useEffect(() => {
    setSubmitNotice(null);
  }, [capabilityId, slotStart?.toISOString()]);

  const quotedCapability = useMemo(
    () => (selectedCapability ? capabilityForBookingQuote(selectedCapability, "online") : null),
    [selectedCapability],
  );
  const quote = useMemo(() => {
    if (!quotedCapability || !billingQ.data) return null;
    return onlineLessonRequestQuote(
      quotedCapability,
      billingQ.data,
      appliedPromo?.discount ?? 0,
    );
  }, [appliedPromo?.discount, billingQ.data, quotedCapability]);
  const carriedFees = feeDebtsQ.data?.total ?? 0;
  const priceTotal = quote?.total ?? null;
  const amountDue = priceTotal != null ? priceTotal + carriedFees : null;

  const selectedSlot = useMemo(() => {
    if (!slotStart) return null;
    return availableSlots.find((s) => s.start.getTime() === slotStart.getTime()) ?? null;
  }, [availableSlots, slotStart]);

  const submit = async () => {
    if (
      !resolvedServiceId ||
      !selectedSlot ||
      !selectedCapability ||
      create.isPending ||
      refreshingSubmit
    ) {
      return;
    }
    setSubmitNotice(null);
    setRefreshingSubmit(true);
    let promoToUse = appliedPromo;
    try {
      const freshCaps = await capabilitiesQ.refetch();
      const resolved = await resolveOnlineLessonRefreshBeforeSubmit({
        refetch: freshCaps,
        capabilityId: selectedCapability.id,
        previousCapability: selectedCapability,
        mode: "online",
        eligibleCaps: onlineTeachingCapabilities,
        appliedPromo,
        validatePromo: (code, subtotal) =>
          validatePromoCode(code, resolvedServiceId, subtotal, "online"),
      });
      if (!resolved.proceed) {
        setAppliedPromo(resolved.promo);
        promoToUse = resolved.promo;
        setSubmitNotice(resolved.notice);
        return;
      }
      promoToUse = resolved.promo;
      const payload = buildBookingRequest({
        providerId,
        serviceId: resolvedServiceId,
        addressId: null,
        serviceMode: "online",
        forWhom: learnerId,
        start: selectedSlot.start,
        end: selectedSlot.end,
        promoStatus: promoToUse ? "applied" : "none",
        appliedPromoId: promoToUse?.id ?? null,
        notes: notes.trim(),
        eitherRequirements: [],
        requirementChoices: {},
        selectedCapability: {
          id: selectedCapability.id,
          subjectCode: selectedCapability.subjectCode,
          curriculumCode: selectedCapability.curriculumCode,
          levelCode: selectedCapability.levelCode,
        },
        supervisionMode:
          childNeedsParentSupervision && parentSupervised ? ONLINE_PARENT_SUPERVISION_MODE : null,
      });
      const result = await create.mutateAsync({
        ...payload,
        family_member_id:
          learnerFamilyMemberId(learnerId) ?? bookingFamilyMemberId(MYSELF_LEARNER_ID),
        idempotency_key: idempotencyKeyRef.current,
      });
      toast.success(t("onlineWeb.request.success"));
      // The lesson page then offers browser notifications for the tutor's answer.
      markCustomerPushPromptPending();
      nav({ to: onlineWebLessonPath(result.id), replace: true });
    } catch (error) {
      toast.error(getBookingErrorMessage(error, (key, fallback) => t(key, fallback ?? key)));
    } finally {
      setRefreshingSubmit(false);
    }
  };

  const loading =
    servicesQ.isLoading ||
    bookableQ.isLoading ||
    capabilitiesQ.isLoading ||
    profileQ.isLoading ||
    membersQ.isLoading;
  if (loading) {
    return <p className="text-pro-14 text-muted-foreground">{t("common.loading")}</p>;
  }
  const failed = [servicesQ, bookableQ, capabilitiesQ, membersQ, profileQ, billingQ].filter(
    readFailed,
  );
  if (failed.length > 0) {
    return <QueryError onRetry={() => failed.forEach((q) => void q.refetch())} />;
  }
  if (!resolvedServiceId || tutoringServices.length === 0) {
    return <p className="text-pro-14 text-muted-foreground">{t("onlineWeb.request.noService")}</p>;
  }

  // «الحجز لمين؟» stays outside the birth-date gate: the 18+ rule is for the account owner's
  // own lesson, so a parent booking for a child is never asked for their own birth date (#566).
  const forWhomPicker = shouldAskForWhom(learners) ? (
    <div className="space-y-2">
      <p className="text-pro-13 font-bold text-muted-foreground">
        {t("studentMatch.forWhomTitle")}
      </p>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label={t("studentMatch.forWhomTitle")}
      >
        {learners.map((l) => (
          <button
            key={l.id}
            type="button"
            className={chipClass(l.id === learnerId)}
            aria-pressed={l.id === learnerId}
            onClick={() => {
              setLearnerId(l.id);
              setCapabilityPick({
                subjectCode: "",
                curriculumId: l.curriculumId ?? "",
                levelId: l.levelId ?? "",
              });
              setCapabilityId(null);
            }}
          >
            {l.kind === "self" ? t("studentMatch.me") : l.firstName}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  const form = (
    <div className="space-y-5">
      {childNeedsParentSupervision ? (
        <label className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 p-3 text-pro-14">
          <Checkbox
            checked={parentSupervised}
            onCheckedChange={(v) => setParentSupervised(v === true)}
            aria-label={t("onlineWeb.request.parentSupervision")}
            className="mt-0.5 h-5 w-5"
          />
          <span className="space-y-1">
            <span className="block font-bold text-foreground">
              {t("onlineWeb.request.parentSupervision")}
            </span>
            <span className="block text-pro-13 text-muted-foreground">
              {t("onlineWeb.request.parentSupervisionHint")}
            </span>
          </span>
        </label>
      ) : null}
      {tutoringServices.length > 1 ? (
        <label className="block">
          <span className="text-pro-13 font-bold text-muted-foreground">
            {t("bookingUx.chooseService")}
          </span>
          <select
            className="mt-2 w-full rounded-2xl border border-border bg-white p-3 text-pro-14"
            value={resolvedServiceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setCapabilityId(null);
            }}
          >
            {tutoringServices.map(
              (row: { service?: { id?: string; name_ar?: string; name_en?: string } }) => (
                <option key={row.service?.id} value={row.service?.id}>
                  {row.service?.name_ar || row.service?.name_en}
                </option>
              ),
            )}
          </select>
        </label>
      ) : null}

      <TutoringCapabilityCascadeFields
        serviceId={resolvedServiceId}
        serviceSlug={serviceSlug}
        serviceMode="online"
        capabilities={capabilities}
        pick={capabilityPick}
        capabilityId={capabilityId}
        onPickChange={setCapabilityPick}
        onCapabilityChange={setCapabilityId}
      />

      <div>
        <p className="text-pro-13 font-bold text-muted-foreground">
          {t("onlineWeb.request.pickDay")}
        </p>
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {dayOptions.map((d) => {
            const active = sameCairoCalendarDay(d, day);
            return (
              <button
                key={d.toISOString()}
                type="button"
                disabled={!selectedCapability}
                className={`shrink-0 rounded-[0.875rem] px-3 py-2 text-pro-13 ${v5Selection(active)}`}
                onClick={() => {
                  userPickedDateRef.current = true;
                  setDay(d);
                }}
              >
                {formatDate(
                  d,
                  { weekday: "short", day: "numeric", month: "short" },
                  locale,
                  ONLINE_WEB_TIME_ZONE,
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="text-pro-13 font-bold text-muted-foreground">
          {t("onlineWeb.request.pickTime")}
        </p>
        {!selectedCapability ? (
          <p className="mt-2 text-pro-13 text-muted-foreground">
            {t("customerBooking.sessionDuration")}
          </p>
        ) : slotsQ.isLoading ? (
          <p className="mt-2 text-pro-13 text-muted-foreground">{t("common.loading")}</p>
        ) : readFailed(slotsQ) ? (
          <div className="mt-2">
            <QueryError compact onRetry={() => void slotsQ.refetch()} />
          </div>
        ) : availableSlots.length === 0 ? (
          <div className="mt-2 space-y-2 text-pro-13 text-muted-foreground">
            <p>
              {slotDayEmptyQ.reason &&
              slotDayEmptyMessageKey(slotDayEmptyQ.reason, {
                day: slotsDay,
                cairoTime: true,
              })
                ? t(
                    slotDayEmptyMessageKey(slotDayEmptyQ.reason, {
                      day: slotsDay,
                      cairoTime: true,
                    })!,
                    slotDayEmptyMessageParams(slotDayEmptyQ.reason, lang),
                  )
                : t("onlineWeb.request.noSlots")}
            </p>
            {nearestBookableQ.isFetching ? (
              <p>{t("bookFlow.scanningDates")}</p>
            ) : nearestBookableQ.data ? (
              <button
                type="button"
                className="font-bold text-brand-text underline"
                onClick={() => {
                  userPickedDateRef.current = true;
                  setDay(nearestBookableQ.data!);
                }}
              >
                {nearestBookableDayLabel(nearestBookableQ.data, locale, true, t)}
              </button>
            ) : slotDayEmptyQ.reason && slotDayEmptyQ.reason.kind !== "has_slots" ? (
              <p>{t("bookingSlots.noDaysInRange")}</p>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            {availableSlots.map((s) => {
              const active = slotStart?.getTime() === s.start.getTime();
              return (
                <button
                  key={s.start.toISOString()}
                  type="button"
                  className={`rounded-[0.875rem] px-3 py-2 text-pro-13 ${v5Selection(active)}`}
                  onClick={() => setSlotStart(s.start)}
                >
                  {formatSlotLabel(s.start, lang, ONLINE_WEB_TIME_ZONE)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <label className="block">
        <span className="text-pro-13 font-bold text-muted-foreground">
          {t("onlineWeb.request.notes")}
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="mt-2 min-h-24 w-full rounded-2xl border border-border bg-white p-3 text-pro-14"
          placeholder={t("onlineWeb.request.notesPlaceholder")}
        />
      </label>

      {resolvedServiceId && selectedCapability ? (
        <CheckoutPromoPicker
          serviceId={resolvedServiceId}
          serviceMode="online"
          subtotal={quotedCapability?.price ?? selectedCapability.price}
          applied={appliedPromo}
          onApplied={setAppliedPromo}
        />
      ) : null}

      {priceTotal != null && quote && selectedCapability ? (
        <div className={`p-4 ${v5Card}`}>
          <dl className="mb-3 space-y-1 border-b border-border pb-3 text-pro-13">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("onlineWeb.request.sessionPrice")}</dt>
              <dd className="tabular-nums">{formatEGP(quote.subtotal, undefined, lang)}</dd>
            </div>
            {quote.fee > 0 ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t("bookFlow.serviceFee")}</dt>
                <dd className="tabular-nums">{formatEGP(quote.fee, undefined, lang)}</dd>
              </div>
            ) : null}
            {quote.vat > 0 ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t("onlineWeb.request.vatLine")}</dt>
                <dd className="tabular-nums">{formatEGP(quote.vat, undefined, lang)}</dd>
              </div>
            ) : null}
            {quote.discount > 0 ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t("onlineWeb.request.discountLine")}</dt>
                <dd className="tabular-nums">−{formatEGP(quote.discount, undefined, lang)}</dd>
              </div>
            ) : null}
            {carriedFees > 0 ? (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t("bookFlow.carriedFees")}</dt>
                <dd className="tabular-nums">{formatEGP(carriedFees, undefined, lang)}</dd>
              </div>
            ) : null}
          </dl>
          <p className="text-pro-14 font-extrabold">
            {t("booking.total")}:{" "}
            {formatEGP(amountDue ?? priceTotal, undefined, lang)}
          </p>
          <p className="mt-1 text-pro-13 text-muted-foreground">
            {t("bookFlow.sessionLine", {
              minutes: formatNumber(selectedCapability.durationMin, lang),
            })}
            {selectedSlot
              ? ` · ${t("bookFlow.sessionUntil", {
                  time: formatTime(selectedSlot.end, locale, ONLINE_WEB_TIME_ZONE),
                })}`
              : null}
          </p>
          <p className="mt-2 text-pro-12 text-muted-foreground">{cancelPolicy.summary}</p>
        </div>
      ) : null}

      <p className="text-pro-12 text-muted-foreground">{t("onlineWeb.timezoneLabel")}</p>

      <FirstLessonGuaranteePromise
        categorySlug={
          (activeService?.service as { category?: { slug?: string } } | undefined)?.category
            ?.slug ?? null
        }
      />

      {submitNotice ? (
        <p className="text-pro-14 font-bold text-destructive" role="alert">
          {submitNotice === "load_failed"
            ? t("bookFlow.capabilityRefreshFailed")
            : submitNotice === "capability_unavailable"
              ? t("bookFlow.rebookDropped.capabilityUnavailable")
              : submitNotice === "promo_invalidated"
                ? t("bookFlow.promoError.min_total")
                : t("bookFlow.sessionPriceChanged")}
        </p>
      ) : null}

      <PrimaryButton
        className="h-[54px] w-full"
        disabled={
          !selectedSlot ||
          !selectedCapability ||
          create.isPending ||
          refreshingSubmit ||
          parentSupervisionMissing
        }
        onClick={() => void submit()}
      >
        {refreshingSubmit ? t("common.loading") : t("onlineWeb.walkthrough.requestLesson")}
      </PrimaryButton>
    </div>
  );

  return (
    <div className="space-y-5">
      {forWhomPicker}
      {bookingForSelf ? <OnlineWebCustomerDobGate>{form}</OnlineWebCustomerDobGate> : form}
    </div>
  );
}
