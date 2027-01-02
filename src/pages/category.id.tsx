import { readFailed } from "@/lib/query/readPolicy";
import { CustomerFilterPicker } from "@/components/famio/CustomerFilterPicker";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { isFixedPackage, packageLabel, type PackageService } from "@/lib/pricing/servicePackages";
import { Link, getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PhoneFrame, Chip, EmptyState } from "@/components/famio/ui";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { QueryError } from "@/components/famio/QueryError";
import { ProviderCard } from "@/components/famio/ProviderCard";
import { useElderCareProviderTypes } from "@/lib/db/elder-care-queries";
import {
  CAREGIVER_GENDER_PREFERENCE,
  elderCareGenderEmptyOffer,
  filterProvidersByNursingNeed,
  writeNeedsNursing,
  type CaregiverGenderPreference,
} from "@/lib/booking/elderCareDetails";
import { useLang } from "@/components/famio/LanguageToggle";
import { GuestZonePicker } from "@/components/home/GuestZonePicker";
import { useGuestZoneId } from "@/lib/catalog/guestZone";
import {
  defaultServicePickKey,
  shouldAutoPickDefaultService,
  type AutoServicePick,
} from "@/lib/catalog/defaultServicePick";
import { useAuth } from "@/lib/auth/useAuth";
import { useActiveFamilyMembers, type FamilyMemberRow } from "@/lib/db/family-members-queries";
import {
  useAddresses,
  useCategories,
  useMarketplaceServices,
  useDefaultAddress,
  useMyProfile,
  useProviders,
} from "@/lib/db/queries";
import { useOnlineSessionsAvailable } from "@/lib/online/useOnlineSessionsAvailable";
import {
  categoryOnlineDiscoverable,
  resolveCategoryDeliveryMode,
  writeStoredCategoryDeliveryMode,
} from "@/lib/catalog/categoryDeliveryMode";
import { categoryAllowsOnlineDiscovery } from "@/lib/catalog/discoveryOnlineDelivery";
import { CategoryDeliveryModePicker } from "@/components/catalog/CategoryDeliveryModePicker";
import type { ServiceDeliveryMode } from "@/lib/online/serviceMode";
import { useActiveServiceZones } from "@/lib/geo/activeServiceZones";
import { addressHasPinAreaMismatch } from "@/lib/geo/addressPinArea";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { onlineTeachingCapabilities } from "@/lib/tutoring/teachingCapabilities";
import { useCustomerEducationProfile } from "@/lib/db/student-education-queries";
import { useApprovedTeachingCapabilitiesForProviders } from "@/lib/db/teaching-queries";
import { resolveStudentEducationProfile } from "@/lib/tutoring/studentEducationProfile";
import {
  filterProvidersForStudentEducation,
  hasStudentEducation,
  providerMatchesStudentEducation,
  tutoringMatchBadgeLabel,
  tutoringServiceKind,
} from "@/lib/tutoring/tutoringProviderMatch";
import { toUICategory, toUIProvider, providerPriceLabel } from "@/lib/db/adapters";
import { v5Card } from "@/lib/web/v5Classes";
import { formatNumber } from "@/lib/format";
import { SlidersHorizontal } from "lucide-react";
import { ICON_STROKE_BOLD } from "@/lib/icons/constants";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { shouldShowCategoryServicePicker } from "@/lib/catalog/categoryServicePicker";
import { isHomeCategoryUnavailable } from "@/lib/catalog/homeCategories";
import { defaultDoorServiceId } from "@/lib/catalog/defaultDoorService";
import {
  isCustomerOnlySearchError,
  isMissingAddressSearchError,
} from "@/lib/catalog/marketplaceSearchError";
import { CustomerOnlyBookingNotice } from "@/components/famio/CustomerOnlyBookingNotice";

const EMPTY_CARE_TYPES: Record<string, "nurse" | "companion" | null> = {};
const routeApi = getRouteApi("/category/$id");
export function CategoryPageContent({
  categoryId,
  initialMode,
  initialServiceId,
}: {
  categoryId: string;
  initialMode?: ServiceDeliveryMode;
  initialServiceId?: string;
}) {
  const id = categoryId;
  const navigate = useNavigate({ from: "/category/$id" });
  const { t } = useTranslation();
  const lang = useLang();
  const catsQ = useCategories();
  const servicesQ = useMarketplaceServices(id);
  const [serviceId, setServiceId] = useState(initialServiceId ?? "");
  // Open on a service someone actually offers, not the first by name (babysitting opened on
  // «ليوم كامل» with no full-day sitters). Same query as the list before a service is picked.
  const auth = useAuth();
  const isGuest = !auth.loading && !auth.isAuthenticated;
  const defaultAddress = useDefaultAddress();
  const onlineCaps = useOnlineSessionsAvailable();
  const onlineSwitchKnown = onlineCaps.isSuccess || onlineCaps.isError;
  const [modeTouched, setModeTouched] = useState(Boolean(initialMode));
  const [guestZoneId, setGuestZoneId] = useGuestZoneId();
  const guestZone = isGuest ? guestZoneId : null;
  const offeredQ = useProviders({ categorySlug: id, limit: 50, guestZoneId: guestZone });
  const offeredSettled = offeredQ.isSuccess || offeredQ.isError;
  // Wait for a guest's area and its providers; pick again when the area changes.
  const [autoPick, setAutoPick] = useState<AutoServicePick | null>(null);
  useEffect(() => {
    if (initialServiceId) setServiceId(initialServiceId);
  }, [initialServiceId]);
  useEffect(() => {
    const ready = shouldAutoPickDefaultService({
      authLoading: auth.loading,
      isGuest,
      guestZoneId,
      servicesReady: !!servicesQ.data?.length,
      offeredSettled,
      offeredFetching: offeredQ.isFetching,
      serviceId,
      autoPick,
    });
    if (!ready || !servicesQ.data) return;
    const pick = defaultDoorServiceId(servicesQ.data, offeredQ.data);
    if (!pick) return;
    setServiceId(pick);
    setAutoPick({ key: defaultServicePickKey(isGuest, guestZoneId), id: pick });
  }, [
    auth.loading,
    isGuest,
    guestZoneId,
    serviceId,
    servicesQ.data,
    offeredSettled,
    offeredQ.isFetching,
    offeredQ.data,
    autoPick,
  ]);
  const selectedServiceSlug = (servicesQ.data ?? []).find(
    (row: { id: string; slug?: string | null }) => row.id === serviceId,
  )?.slug;
  // Quran and music match on a skill level picked at booking time (#536 PR 2), not on the school profile.
  const schoolMatching = id === "tutoring" && tutoringServiceKind(selectedServiceSlug) !== "skill";
  const [caregiverGenderPreference, setCaregiverGenderPreference] =
    useState<CaregiverGenderPreference>("any");
  const familyMembersQ = useActiveFamilyMembers();
  const customerEducationQ = useCustomerEducationProfile();
  const myProfileQ = useMyProfile();
  const [sort, setSort] = useState<"top" | "price" | "experience">("top");
  const [forWhom, setForWhom] = useState("myself");
  const isTutoring = isTutoringCategorySlug(id);

  const cat = useMemo(() => {
    const row = (catsQ.data ?? []).find((c: { slug: string }) => c.slug === id);
    return row ? toUICategory(row) : null;
  }, [catsQ.data, id]);
  const categoryRow = useMemo(
    () =>
      (catsQ.data ?? []).find(
        (c: { slug: string; online_allowed?: boolean | null }) => c.slug === id,
      ) as { slug: string; online_allowed?: boolean | null } | undefined,
    [catsQ.data, id],
  );
  const onlineChoosable = categoryOnlineDiscoverable({
    onlineSessions: Boolean(onlineCaps.data?.onlineSessions),
    onlineSwitchKnown,
    categorySlug: id,
    categoryOnlineAllowed: categoryRow?.online_allowed,
    categoriesLoaded: catsQ.isSuccess,
    signedIn: !isGuest,
  });
  const addressSettled = isGuest || defaultAddress.isSuccess || defaultAddress.isError;
  const waitingOnlineCapability =
    !isGuest &&
    catsQ.isSuccess &&
    categoryAllowsOnlineDiscovery(id, categoryRow?.online_allowed) &&
    (!onlineSwitchKnown || !addressSettled);
  const deliveryMode = resolveCategoryDeliveryMode({
    categorySlug: id,
    urlMode: initialMode,
    onlineChoosable,
    hasAddress: Boolean(defaultAddress.data),
    addressSettled,
    addressLoadFailed: !isGuest && defaultAddress.isError,
    modeTouched,
  });
  const chooseDeliveryMode = (mode: ServiceDeliveryMode) => {
    setModeTouched(true);
    writeStoredCategoryDeliveryMode(id, mode);
    void navigate({ search: (prev) => ({ ...prev, mode }), replace: true });
  };
  const onlineDiscoveryReady = !auth.loading && catsQ.isSuccess && onlineSwitchKnown;
  useEffect(() => {
    if (!onlineDiscoveryReady || isGuest) return;
    if (!onlineChoosable && initialMode === "online") {
      void navigate({ search: (prev) => ({ ...prev, mode: undefined }), replace: true });
    }
  }, [onlineDiscoveryReady, isGuest, onlineChoosable, initialMode, navigate]);

  const provsQ = useProviders({
    categorySlug: id,
    serviceId: serviceId || undefined,
    serviceMode: onlineChoosable && deliveryMode === "online" ? "online" : "in_person",
    limit: 50,
    guestZoneId: guestZone,
    caregiverGenderPreference:
      id === "elderly-care" && !isGuest ? caregiverGenderPreference : undefined,
  });
  // In-home search needs the customer's area: when search_marketplace_providers says there is
  // no customer-owned address, the customer is asked to add one. Other errors show QueryError.
  const needsAddress =
    deliveryMode === "in_person" &&
    !isGuest &&
    provsQ.isError &&
    isMissingAddressSearchError(provsQ.error);
  const addressesQ = useAddresses();
  const zonesQ = useActiveServiceZones();
  const searchAddress =
    !isGuest && addressesQ.data?.length
      ? (addressesQ.data.find((a) => a.is_default) ?? addressesQ.data[0])
      : null;
  const addressPinMismatch =
    deliveryMode === "in_person" &&
    !!searchAddress &&
    !!zonesQ.data?.length &&
    addressHasPinAreaMismatch(searchAddress, zonesQ.data);
  // An admin or provider account is refused by the customer search: say booking is for customers.
  const customerOnly = !isGuest && provsQ.isError && isCustomerOnlySearchError(provsQ.error);

  const list = useMemo(() => (provsQ.data ?? []).map(toUIProvider), [provsQ.data]);
  const studentEducation = useMemo(
    () =>
      resolveStudentEducationProfile({
        forWhom,
        customerProfile: customerEducationQ.data,
        customerFullName: myProfileQ.data?.full_name,
        familyMembers: (familyMembersQ.data ?? []) as FamilyMemberRow[],
      }),
    [forWhom, customerEducationQ.data, myProfileQ.data?.full_name, familyMembersQ.data],
  );
  const providerIds = useMemo(() => list.map((row) => row.id), [list]);
  const capsQ = useApprovedTeachingCapabilitiesForProviders(isTutoring ? providerIds : []);
  const isElderCategory = id === "elderly-care";
  const careTypesQ = useElderCareProviderTypes(isElderCategory ? providerIds : []);
  const careTypes = careTypesQ.data ?? EMPTY_CARE_TYPES;
  const [needsNursing, setNeedsNursing] = useState<boolean | null>(null);
  // A new visit starts with no answer, so an old one never filters or pre-fills.
  useEffect(() => writeNeedsNursing(null), []);
  const careTypesBlocking =
    isElderCategory && needsNursing === true && (careTypesQ.isLoading || readFailed(careTypesQ));
  const chooseNeedsNursing = (value: boolean) => {
    setNeedsNursing(value);
    writeNeedsNursing(value);
  };
  const sorted = useMemo(() => {
    let base = isElderCategory ? filterProvidersByNursingNeed(list, careTypes, needsNursing) : list;
    if (deliveryMode === "online" && isTutoring && capsQ.data?.length) {
      const onlineProviderIds = new Set(
        onlineTeachingCapabilities(capsQ.data ?? []).map((c) => c.providerId),
      );
      base = base.filter((p) => onlineProviderIds.has(p.id));
    }
    const compare = (a: (typeof list)[number], b: (typeof list)[number]) =>
      sort === "price"
        ? a.hourlyRate - b.hourlyRate
        : sort === "experience"
          ? b.yearsExp - a.yearsExp
          : b.rating - a.rating;
    if (!schoolMatching) return [...base].sort(compare);
    // Strict matching (#536): with the student's system and grade known, only matching tutors show.
    return [
      ...filterProvidersForStudentEducation(base, capsQ.data ?? [], {
        serviceId: serviceId || null,
        curriculumId: studentEducation.educationCurriculumId,
        levelId: studentEducation.educationLevelId,
      }),
    ].sort(compare);
  }, [
    isElderCategory,
    careTypes,
    needsNursing,
    schoolMatching,
    list,
    capsQ.data,
    serviceId,
    sort,
    studentEducation.educationCurriculumId,
    studentEducation.educationLevelId,
    deliveryMode,
    isTutoring,
  ]);
  const matchBadge = tutoringMatchBadgeLabel(studentEducation.studentFirstName, t);
  const strictMatching =
    schoolMatching &&
    hasStudentEducation({
      curriculumId: studentEducation.educationCurriculumId,
      levelId: studentEducation.educationLevelId,
    });
  const waitingForMatch = strictMatching && capsQ.isLoading;
  const showServicePicker = shouldShowCategoryServicePicker(
    (servicesQ.data ?? []) as ({ id: string } & PackageService)[],
  );
  const elderGenderEmpty = elderCareGenderEmptyOffer({
    genderPreference: caregiverGenderPreference,
    searchCount: (provsQ.data ?? []).length,
    listCount: list.length,
    sortedCount: sorted.length,
    searchSettled: provsQ.isSuccess,
    needsNursing,
  });
  const showServiceSummaryCard =
    !(isGuest && !guestZoneId) &&
    (sorted.length > 0 || servicesQ.isLoading || readFailed(servicesQ) || showServicePicker);

  // An old link or notification to a switched-off service (school tutoring at launch).
  if (
    isHomeCategoryUnavailable(
      id,
      catsQ.data?.map((c: { slug: string }) => c.slug),
    )
  ) {
    return (
      <PhoneFrame bg="bg-background" wide>
        <CustomerPageHeader title={t("category.unavailableTitle")} backTo="/home" />
        <div className="px-5 pt-6" data-testid="category-unavailable">
          <EmptyState
            title={t("category.unavailableTitle")}
            body={t("category.unavailableBody")}
            action={
              <Link
                to={"/home"}
                className="focus-ring inline-flex min-h-11 items-center rounded-2xl bg-brand px-5 text-pro-14 font-extrabold text-white"
              >
                {t("category.unavailableCta")}
              </Link>
            }
          />
        </div>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame bg="bg-background" wide>
      <CustomerPageHeader
        title={cat?.title ?? "—"}
        subtitle={cat?.description ?? cat?.subtitle ?? ""}
        backTo="/home"
        right={
          <Link
            to={"/search"}
            search={{
              serviceId: serviceId || undefined,
              mode: onlineChoosable && deliveryMode === "online" ? "online" : undefined,
              door: id,
            }}
            className="focus-ring tap-scale inline-flex items-center gap-1.5 rounded-full border border-[var(--site-line)] bg-white px-3.5 min-h-11 text-pro-12 font-bold text-brand-text shadow-[var(--site-card-shadow)]"
          >
            <SlidersHorizontal
              className="h-3.5 w-3.5"
              strokeWidth={ICON_STROKE_BOLD}
              aria-hidden="true"
            />
            {t("category.filters")}
          </Link>
        }
      />

      <div className="px-5">
        {isGuest ? <GuestZonePicker zoneId={guestZoneId} onChange={setGuestZoneId} /> : null}
        {waitingOnlineCapability ? (
          <div
            className="mt-4 h-12 animate-pulse rounded-2xl bg-surface-2"
            aria-busy="true"
            data-testid="category-delivery-mode-pending"
          />
        ) : onlineChoosable ? (
          <CategoryDeliveryModePicker value={deliveryMode} onChange={chooseDeliveryMode} />
        ) : null}
        {showServiceSummaryCard ? (
          <div className={`mt-4 p-4 ${v5Card}`} data-testid="category-service-summary-card">
            <div className="flex items-center justify-between gap-3">
              {/* No «متاح 0 مقدم خدمة»: the empty state below says it plainly. */}
              {sorted.length > 0 ? (
                <p className="text-pro-14 font-extrabold tracking-tight text-foreground">
                  {t("customerRound2.results", { countLabel: formatNumber(sorted.length) })}
                </p>
              ) : null}
            </div>

            {servicesQ.isLoading ? (
              <div className="mt-3 h-12 animate-pulse rounded-full bg-surface-2" />
            ) : servicesQ.isError ? (
              <div className="mt-3">
                <QueryError compact onRetry={() => servicesQ.refetch()} />
              </div>
            ) : showServicePicker ? (
              <div className="mt-3">
                <CustomerFilterPicker
                  label={t("search2.service")}
                  value={serviceId}
                  onChange={setServiceId}
                  options={(servicesQ.data ?? []).map(
                    (
                      service: { id: string; name_en: string; name_ar?: string } & PackageService,
                    ) => ({
                      value: service.id,
                      label:
                        (lang === "ar"
                          ? service.name_ar || service.name_en
                          : service.name_en || service.name_ar || "") +
                        (isFixedPackage(service)
                          ? ` · ${t(packageLabel(service).key, packageLabel(service).values)}`
                          : ""),
                    }),
                  )}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {isTutoring ? (
          <div className="mt-3 space-y-2">
            <CustomerFilterPicker
              label={t("studentEducation.studentPicker", "Student")}
              value={forWhom}
              onChange={setForWhom}
              options={[
                { value: "myself", label: t("bookFlow.forWhomMyself", "Myself") },
                ...(familyMembersQ.data ?? []).map((member: FamilyMemberRow) => ({
                  value: member.id,
                  label: `${member.full_name} · ${t(memberAgeTranslation(member.date_of_birth).key, { count: memberAgeTranslation(member.date_of_birth).count })}`,
                })),
              ]}
            />
          </div>
        ) : null}
      </div>

      <div className="flex-1 px-5 pb-24 pt-5">
        {readFailed(catsQ) ? (
          <div className="mb-4">
            <QueryError compact onRetry={() => catsQ.refetch()} />
          </div>
        ) : null}

        {isElderCategory ? (
          <section
            className="mb-3 rounded-2xl border border-border bg-white p-4"
            data-testid="elder-needs-nursing"
          >
            <p className="text-pro-14 font-bold">{t("elderCareBooking.needsNursingTitle")}</p>
            <p className="mt-1 text-pro-12 text-muted-foreground">
              {t("elderCareBooking.needsNursingHint")}
            </p>
            <div className="mt-2 flex gap-2">
              <Chip active={needsNursing === true} onClick={() => chooseNeedsNursing(true)}>
                {t("elderCareBooking.needsNursingYes")}
              </Chip>
              <Chip active={needsNursing === false} onClick={() => chooseNeedsNursing(false)}>
                {t("elderCareBooking.needsNursingNo")}
              </Chip>
            </div>
            {needsNursing === true ? (
              <p className="mt-2 text-pro-12 text-muted-foreground">
                {t("elderCareBooking.nursesOnlyNote")}
              </p>
            ) : null}
            {!isGuest ? (
              <div className="mt-4" data-testid="elder-caregiver-gender">
                <p className="text-pro-14 font-bold">
                  {t("elderCareBooking.caregiverGenderTitle")}
                </p>
                <div className="mt-2 flex gap-2">
                  {CAREGIVER_GENDER_PREFERENCE.map((g) => (
                    <Chip
                      key={g}
                      active={caregiverGenderPreference === g}
                      onClick={() => setCaregiverGenderPreference(g)}
                    >
                      {t(`elderCareBooking.caregiverGender.${g}`)}
                    </Chip>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        <div className="mb-4 flex gap-2 overflow-x-auto no-scrollbar">
          <Chip active={sort === "top"} onClick={() => setSort("top")}>
            {t("category.sortTop")}
          </Chip>
          <Chip active={sort === "price"} onClick={() => setSort("price")}>
            {t("category.sortPrice")}
          </Chip>
          <Chip active={sort === "experience"} onClick={() => setSort("experience")}>
            {t("category.sortExperience")}
          </Chip>
        </div>

        {isGuest && !guestZoneId ? null : provsQ.isLoading ||
          waitingOnlineCapability ||
          waitingForMatch ||
          (careTypesBlocking && careTypesQ.isLoading) ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-[2rem] bg-surface-2" />
            ))}
          </div>
        ) : careTypesBlocking && readFailed(careTypesQ) ? (
          <QueryError onRetry={() => void careTypesQ.refetch()} />
        ) : customerOnly ? (
          <CustomerOnlyBookingNotice />
        ) : needsAddress ? (
          <EmptyState
            icon="search"
            title={t("category.addAddressTitle")}
            body={t("category.addAddressBody")}
            action={
              <Link
                to={"/addresses/new" as const}
                className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
              >
                {t("category.addAddressCta")}
              </Link>
            }
          />
        ) : addressPinMismatch && searchAddress ? (
          <EmptyState
            icon="map-pin"
            title={t("addresses.pinOutsideChosenTitle")}
            body={t("addresses.pinOutsideChosenBody", {
              area: customerAreaLabel(searchAddress.area ?? "", t),
            })}
            action={
              <Link
                to={`/addresses/${searchAddress.id}` as "/addresses/$id"}
                params={{ id: searchAddress.id }}
                className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
              >
                {t("addresses.pinOutsideChosenCta")}
              </Link>
            }
          />
        ) : readFailed(provsQ) || (strictMatching && readFailed(capsQ)) ? (
          <QueryError
            onRetry={() => {
              void provsQ.refetch();
              void capsQ.refetch();
            }}
          />
        ) : sorted.length === 0 ? (
          <EmptyState
            icon="search"
            title={
              isElderCategory && elderGenderEmpty
                ? t("elderCareBooking.noProvidersGenderTitle")
                : strictMatching && studentEducation.studentFirstName
                  ? t("studentEducation.noMatchTitle", { name: studentEducation.studentFirstName })
                  : deliveryMode === "online"
                    ? t("category.noOnlineTitle")
                    : onlineChoosable
                      ? t("category.tryOnlineTitle")
                      : t("customerRound2.noProviders")
            }
            body={
              isElderCategory && elderGenderEmpty
                ? t("elderCareBooking.noProvidersGenderBody")
                : strictMatching
                  ? t("studentEducation.noMatchBody")
                  : deliveryMode === "online"
                    ? t("category.noOnlineBody")
                    : onlineChoosable
                      ? t("category.tryOnlineBody")
                      : t("customerRound2.noProvidersBody")
            }
            action={
              isElderCategory && elderGenderEmpty ? (
                <button
                  type="button"
                  className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
                  onClick={() => setCaregiverGenderPreference("any")}
                >
                  {t("elderCareBooking.caregiverGender.any")}
                </button>
              ) : deliveryMode === "in_person" && onlineChoosable ? (
                <button
                  type="button"
                  onClick={() => chooseDeliveryMode("online")}
                  className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
                >
                  {t("onlineNationwide.showOnline")}
                </button>
              ) : (
                <Link
                  to={"/search"}
                  search={{
                    serviceId: serviceId || undefined,
                    mode: deliveryMode === "online" ? "online" : undefined,
                    door: id,
                  }}
                  className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
                >
                  {t("category.filters")}
                </Link>
              )
            }
          />
        ) : (
          <div className={`overflow-hidden divide-y divide-[var(--site-line)] ${v5Card}`}>
            {sorted.map((p) => (
              <div key={p.id}>
                <ProviderCard
                  grouped
                  p={p}
                  subtitle={providerPriceLabel(p, t)}
                  careType={isElderCategory ? (careTypes[p.id] ?? null) : null}
                  linkTo={
                    deliveryMode === "online"
                      ? { to: "/online/tutors/$providerId", params: { providerId: p.id } }
                      : undefined
                  }
                />
                {matchBadge &&
                  schoolMatching &&
                  providerMatchesStudentEducation(p.id, capsQ.data ?? [], {
                    serviceId: serviceId || null,
                    curriculumId: studentEducation.educationCurriculumId,
                    levelId: studentEducation.educationLevelId,
                  }) && (
                    <p className="mt-1 px-4 pb-2 text-pro-12 font-bold text-brand-text">
                      {matchBadge}
                    </p>
                  )}
              </div>
            ))}
          </div>
        )}
      </div>
    </PhoneFrame>
  );
}

export function CategoryPage() {
  const { id } = routeApi.useParams();
  const { mode, serviceId } = routeApi.useSearch();
  return <CategoryPageContent categoryId={id} initialMode={mode} initialServiceId={serviceId} />;
}
