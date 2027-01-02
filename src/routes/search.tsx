import { readFailed } from "@/lib/query/readPolicy";
import { useSchoolTutoringLive } from "@/lib/catalog/useSchoolTutoringLive";
import { CustomerFilterPicker } from "@/components/famio/CustomerFilterPicker";
import { isFixedPackage, packageLabel, type PackageService } from "@/lib/pricing/servicePackages";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { PhoneFrame, Chip, EmptyState } from "@/components/famio/ui";
import { CustomerPageHeader as CustomerPageHero } from "@/components/famio/CustomerPageHeader";
import { ProviderCard } from "@/components/famio/ProviderCard";
import { buildCustomerSearchResults } from "@/lib/catalog/customerSearchResults";
import { QueryError } from "@/components/famio/QueryError";

import {
  useAddresses,
  useCategories,
  useMarketplaceServices,
  useProviders,
} from "@/lib/db/queries";
import { isCustomerOnlySearchError } from "@/lib/catalog/marketplaceSearchError";
import { CustomerOnlyBookingNotice } from "@/components/famio/CustomerOnlyBookingNotice";
import { GuestZonePicker } from "@/components/home/GuestZonePicker";
import { useGuestZoneId } from "@/lib/catalog/guestZone";
import { useAuth } from "@/lib/auth/useAuth";
import { useApprovedTeachingCapabilitiesForProviders } from "@/lib/db/teaching-queries";
import { useElderCareProviderTypes } from "@/lib/db/elder-care-queries";
import {
  formatTeachingCapabilityLine,
  isTutoringCategorySlug,
} from "@/lib/tutoring/teachingCapabilities";
import { capabilitySessionPriceFromOption } from "@/lib/tutoring/capabilitySessionPrice";
import { providerPriceLabel } from "@/lib/db/adapters";
import { currentLang } from "@/lib/i18n";
import { useTranslation } from "react-i18next";
import { Search as SearchIcon, X } from "lucide-react";
import { ICON_STROKE_BOLD } from "@/lib/icons/constants";
import { formatNumber } from "@/lib/format";
import { LessonServiceTileRow } from "@/components/lessons/LessonServiceTileRow";
import { isLessonServiceSlug } from "@/lib/tutoring/lessonServices";
import { v5Card } from "@/lib/web/v5Classes";
import {
  categoryOnlineDiscoverable,
  parseCategoryDeliverySearch,
  writeStoredCategoryDeliveryMode,
} from "@/lib/catalog/categoryDeliveryMode";
import { useOnlineSessionsAvailable } from "@/lib/online/useOnlineSessionsAvailable";
import { CategoryDeliveryModePicker } from "@/components/catalog/CategoryDeliveryModePicker";
import type { ServiceDeliveryMode } from "@/lib/online/serviceMode";
import { serviceMatchesSearchContext } from "@/lib/catalog/searchServiceScope";
import {
  patchSearchClearTeachingDoor,
  patchSearchDeliveryMode,
  patchSearchServiceId,
  patchSearchStripInvalidServiceId,
  patchSearchTeachingDoor,
  resolveKeptServiceId,
  scopeForSearchParams,
} from "@/lib/catalog/searchUrlSearch";
import { useActiveServiceZones } from "@/lib/geo/activeServiceZones";
import { addressHasPinAreaMismatch } from "@/lib/geo/addressPinArea";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";

export function searchServiceFilter(search: Record<string, unknown>): {
  serviceId?: string;
  mode?: ServiceDeliveryMode;
  door?: string;
} {
  return {
    ...(typeof search.serviceId === "string" ? { serviceId: search.serviceId } : {}),
    ...(parseCategoryDeliverySearch(search.mode)
      ? { mode: parseCategoryDeliverySearch(search.mode) }
      : {}),
    ...(typeof search.door === "string" ? { door: search.door } : {}),
  };
}
export const Route = createFileRoute("/search")({
  validateSearch: searchServiceFilter,
  component: SearchPage,
});

type Filter = "all" | "babysitting" | "tutoring" | "elderly-care" | "top";

const SEARCH_TEACHING_DOORS = ["languages", "quran", "music", "tutoring"] as const;

function SearchPage() {
  const { t } = useTranslation();
  const lang = currentLang();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const schoolTutoringLive = useSchoolTutoringLive();
  const search = useSearch({ strict: false });
  const [addressId, setAddressId] = useState("");
  const servicesQ = useMarketplaceServices();
  const addressesQ = useAddresses();
  const categoriesQ = useCategories();
  // Signed-out visitors search by the area they picked (shared with category and provider pages).
  const auth = useAuth();
  const onlineCaps = useOnlineSessionsAvailable();
  const signedIn = !auth.loading && auth.isAuthenticated;
  const onlineSwitchKnown = onlineCaps.isSuccess || onlineCaps.isError;
  const searchTeachingDoor = useMemo(() => {
    if (search.door && isTutoringCategorySlug(search.door)) return search.door;
    return null;
  }, [search.door]);
  const teachingDoorSlug = searchTeachingDoor;
  const teachingQueryEnabled = (slug: string) => !searchTeachingDoor || searchTeachingDoor === slug;
  const categoryRow = useMemo(
    () =>
      teachingDoorSlug
        ? categoriesQ.data?.find(
            (c: { slug: string; online_allowed?: boolean | null }) => c.slug === teachingDoorSlug,
          )
        : undefined,
    [categoriesQ.data, teachingDoorSlug],
  );
  const onlineChoosable = categoryOnlineDiscoverable({
    onlineSessions: Boolean(onlineCaps.data?.onlineSessions),
    onlineSwitchKnown,
    categorySlug: teachingDoorSlug ?? "",
    categoryOnlineAllowed: categoryRow?.online_allowed,
    categoriesLoaded: categoriesQ.isSuccess,
    signedIn,
  });
  const showDeliveryPicker = Boolean(teachingDoorSlug && onlineChoosable);
  const waitingDeliveryPicker =
    Boolean(teachingDoorSlug) && signedIn && categoriesQ.isSuccess && !onlineSwitchKnown;
  const deliveryMode: ServiceDeliveryMode = showDeliveryPicker
    ? (search.mode ?? "in_person")
    : "in_person";
  const listingMode: ServiceDeliveryMode = showDeliveryPicker ? deliveryMode : "in_person";
  const teachingServiceMode = listingMode === "online" ? ("online" as const) : undefined;
  const chooseDeliveryMode = (mode: ServiceDeliveryMode) => {
    const door = teachingDoorSlug;
    if (door && isTutoringCategorySlug(door)) {
      writeStoredCategoryDeliveryMode(door, mode);
    }
    void navigate({
      to: "/search",
      search: (prev) => patchSearchDeliveryMode(prev, mode, servicesQ.data),
      replace: true,
    });
  };
  const chooseServiceId = (id: string) => {
    void navigate({
      to: "/search",
      search: (prev) => patchSearchServiceId(prev, id, servicesQ.data),
      replace: true,
    });
  };
  const clearTeachingDeliveryFromUrl = () => {
    void navigate({
      to: "/search",
      search: () => ({}),
      replace: true,
    });
  };
  const clearTeachingDoorFromUrl = () => {
    void navigate({
      to: "/search",
      search: (prev) => patchSearchClearTeachingDoor(prev, servicesQ.data),
      replace: true,
    });
  };
  const chooseTeachingDoor = (door: (typeof SEARCH_TEACHING_DOORS)[number]) => {
    void navigate({
      to: "/search",
      search: (prev) => patchSearchTeachingDoor(prev, door, servicesQ.data),
      replace: true,
    });
  };
  const teachingDoorTitleKey = (door: (typeof SEARCH_TEACHING_DOORS)[number]) => {
    if (door === "languages") return "home.doors.languagesTitle";
    if (door === "quran") return "home.doors.quranTitle";
    if (door === "music") return "home.doors.musicTitle";
    return schoolTutoringLive ? "categories.tutorTitle" : "categories.tutorTitleQuranMusic";
  };
  useEffect(() => {
    const door = search.door;
    if (door === "babysitting" || door === "elderly-care" || door === "tutoring") {
      setFilter(door);
    } else if (door && isTutoringCategorySlug(door)) {
      setFilter("tutoring");
    }
  }, [search.door]);
  const isGuest = !auth.loading && !auth.isAuthenticated;
  const [guestZoneId, setGuestZoneId] = useGuestZoneId();
  const guestZone = isGuest ? guestZoneId : null;
  const selectedAddressId =
    addressId || (addressesQ.data ?? []).find((a) => a.is_default)?.id || addressesQ.data?.[0]?.id;
  const zonesQ = useActiveServiceZones();
  const selectedAddressRow = (addressesQ.data ?? []).find((a) => a.id === selectedAddressId);
  const addressPinMismatch =
    listingMode !== "online" &&
    !isGuest &&
    !!selectedAddressRow &&
    !!zonesQ.data?.length &&
    addressHasPinAreaMismatch(selectedAddressRow, zonesQ.data);
  const marketplaceServiceId = useMemo(() => {
    const scope = scopeForSearchParams(
      { serviceId: search.serviceId, mode: search.mode, door: search.door },
      filter,
    );
    return resolveKeptServiceId(search.serviceId, scope, servicesQ.data) ?? "";
  }, [search.serviceId, search.mode, search.door, filter, servicesQ.data]);
  useEffect(() => {
    if (!servicesQ.data?.length || !search.serviceId) return;
    void navigate({
      to: "/search",
      search: (prev) => {
        const patched = patchSearchStripInvalidServiceId(prev, servicesQ.data);
        return patched ?? prev;
      },
      replace: true,
    });
  }, [servicesQ.data, search.serviceId, navigate]);
  const inPersonMarketplace = listingMode !== "online";
  const babysittersQ = useProviders({
    categorySlug: "babysitting",
    serviceId: marketplaceServiceId || undefined,
    addressId: selectedAddressId,
    guestZoneId: guestZone,
    limit: 60,
    enabled: inPersonMarketplace,
  });
  // Teaching lives in four categories (school tutoring, Quran, music, languages); the «مدرس» filter covers them all.
  const tutorsQ = useProviders({
    categorySlug: "tutoring",
    serviceId: marketplaceServiceId || undefined,
    addressId: selectedAddressId,
    serviceMode: teachingServiceMode,
    guestZoneId: guestZone,
    limit: 60,
    enabled: teachingQueryEnabled("tutoring"),
  });
  const quranQ = useProviders({
    categorySlug: "quran",
    serviceId: marketplaceServiceId || undefined,
    addressId: selectedAddressId,
    serviceMode: teachingServiceMode,
    guestZoneId: guestZone,
    limit: 60,
    enabled: teachingQueryEnabled("quran"),
  });
  const musicQ = useProviders({
    categorySlug: "music",
    serviceId: marketplaceServiceId || undefined,
    addressId: selectedAddressId,
    serviceMode: teachingServiceMode,
    guestZoneId: guestZone,
    limit: 60,
    enabled: teachingQueryEnabled("music"),
  });
  const languagesQ = useProviders({
    categorySlug: "languages",
    serviceId: marketplaceServiceId || undefined,
    addressId: selectedAddressId,
    serviceMode: teachingServiceMode,
    guestZoneId: guestZone,
    limit: 60,
    enabled: teachingQueryEnabled("languages"),
  });
  const elderCareQ = useProviders({
    categorySlug: "elderly-care",
    serviceId: marketplaceServiceId || undefined,
    addressId: selectedAddressId,
    guestZoneId: guestZone,
    limit: 60,
    enabled: inPersonMarketplace,
  });
  const activeTeachingQueries = (
    [
      { slug: "tutoring", q: tutorsQ },
      { slug: "quran", q: quranQ },
      { slug: "music", q: musicQ },
      { slug: "languages", q: languagesQ },
    ] as const
  )
    .filter(({ slug }) => teachingQueryEnabled(slug))
    .map(({ q }) => q);
  const teachersQ = {
    data: activeTeachingQueries.some((q) => q.data)
      ? activeTeachingQueries.flatMap((q) => q.data ?? [])
      : undefined,
    isLoading: activeTeachingQueries.some((q) => q.isLoading),
    isError: activeTeachingQueries.some(readFailed),
    refetch: () => Promise.all(activeTeachingQueries.map((q) => q.refetch())),
  };
  // An admin or provider account is refused by the customer search: say booking is for customers.
  const customerOnly = [babysittersQ, tutorsQ, quranQ, musicQ, languagesQ, elderCareQ].some(
    (q) => q.isError && isCustomerOnlySearchError(q.error),
  );
  const provsQ = {
    isLoading: inPersonMarketplace
      ? babysittersQ.isLoading || teachersQ.isLoading || elderCareQ.isLoading
      : teachersQ.isLoading,
    isError: inPersonMarketplace
      ? readFailed(babysittersQ) || teachersQ.isError || readFailed(elderCareQ)
      : teachersQ.isError,
    refetch: () =>
      inPersonMarketplace
        ? Promise.all([babysittersQ.refetch(), teachersQ.refetch(), elderCareQ.refetch()])
        : teachersQ.refetch(),
  };

  const results = useMemo(
    () =>
      buildCustomerSearchResults({
        filter,
        term: q,
        babysitters: babysittersQ.data ?? [],
        teachers: teachersQ.data ?? [],
        elderCare: elderCareQ.data ?? [],
        teachingDoorSlug: filter === "tutoring" ? searchTeachingDoor : null,
      }),
    [q, filter, babysittersQ.data, teachersQ.data, elderCareQ.data, searchTeachingDoor],
  );
  const capabilityRows = useApprovedTeachingCapabilitiesForProviders(results.map((p) => p.id));
  const elderProviderIds = useMemo(() => {
    const ids = [...new Set((elderCareQ.data ?? []).map((row) => row.id).filter(Boolean))];
    ids.sort();
    return ids;
  }, [elderCareQ.data]);
  const careTypesQ = useElderCareProviderTypes(elderProviderIds, elderProviderIds.length > 0);
  const careTypes = careTypesQ.data ?? {};
  const careTypeForCard = (providerId: string) =>
    careTypesQ.isLoading || readFailed(careTypesQ) ? null : (careTypes[providerId] ?? null);

  const recoveryActions = (
    <div className="flex flex-wrap justify-center gap-2">
      <button
        type="button"
        className="min-h-11 px-3 font-bold text-brand-text"
        onClick={() => {
          setQ("");
          setFilter("all");
          clearTeachingDeliveryFromUrl();
        }}
      >
        {t("bookingUx.clearFilters")}
      </button>
      <button
        type="button"
        className="min-h-11 px-3 font-bold text-brand-text"
        onClick={() => document.querySelector<HTMLButtonElement>("#search-address button")?.focus()}
      >
        {t("bookingUx.changeArea")}
      </button>
      <Link
        to={"/addresses/new" as const}
        className="inline-flex min-h-11 items-center px-3 font-bold text-brand-text"
      >
        {t("addresses.addAddress")}
      </Link>
    </div>
  );
  return (
    <PhoneFrame bg="bg-background">
      <CustomerPageHero title={t("search.title")} subtitle={t("home.headline")} backTo="/home" />

      <div className="px-5">
        <div className={`mt-4 p-3 focus-within:ring-2 focus-within:ring-brand/30 ${v5Card}`}>
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[1.125rem] bg-brand text-brand-foreground">
              <SearchIcon className="h-5 w-5" strokeWidth={ICON_STROKE_BOLD} aria-hidden="true" />
            </span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("customerSearch.placeholder")}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-pro-14 font-bold outline-none placeholder:font-semibold placeholder:text-muted-foreground"
            />
            {q ? (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label={t("common.cancel")}
                className="focus-ring tap-scale grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" strokeWidth={ICON_STROKE_BOLD} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="px-5 pb-10 pt-5">
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          <Chip
            active={filter === "all"}
            onClick={() => {
              setFilter("all");
              clearTeachingDeliveryFromUrl();
            }}
          >
            {t("common.seeAll")}
          </Chip>
          <Chip
            active={filter === "babysitting"}
            onClick={() => {
              setFilter("babysitting");
              clearTeachingDeliveryFromUrl();
            }}
          >
            {t("categories.kidsTitle")}
          </Chip>
          <Chip
            active={filter === "tutoring" && !searchTeachingDoor}
            onClick={() => {
              setFilter("tutoring");
              clearTeachingDoorFromUrl();
            }}
          >
            {t(schoolTutoringLive ? "categories.tutorTitle" : "categories.tutorTitleQuranMusic")}
          </Chip>
          <Chip
            active={filter === "elderly-care"}
            onClick={() => {
              setFilter("elderly-care");
              clearTeachingDeliveryFromUrl();
            }}
          >
            {t("home.doors.elderCareTitle")}
          </Chip>
          <Chip
            active={filter === "top"}
            onClick={() => {
              setFilter("top");
              clearTeachingDeliveryFromUrl();
            }}
          >
            {t("category.sortTop")}
          </Chip>
        </div>

        {filter === "tutoring" ? (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {SEARCH_TEACHING_DOORS.map((door) => (
              <Chip
                key={door}
                data-testid={`search-door-${door}`}
                active={searchTeachingDoor === door}
                onClick={() => {
                  setFilter("tutoring");
                  chooseTeachingDoor(door);
                }}
              >
                {t(teachingDoorTitleKey(door))}
              </Chip>
            ))}
          </div>
        ) : null}

        {waitingDeliveryPicker ? (
          <div
            className="mt-4 h-12 animate-pulse rounded-2xl bg-surface-2"
            aria-busy="true"
            data-testid="category-delivery-mode-pending"
          />
        ) : showDeliveryPicker ? (
          <CategoryDeliveryModePicker value={deliveryMode} onChange={chooseDeliveryMode} />
        ) : null}

        {filter === "tutoring" && (servicesQ.data?.length ?? 0) > 0 ? (
          <div className="mt-5">
            <LessonServiceTileRow
              services={
                (servicesQ.data ?? []).filter((s: { slug?: string }) =>
                  isLessonServiceSlug(s.slug),
                ) as { id: string; slug: string; name_en: string; name_ar: string }[]
              }
              lang={lang === "ar" ? "ar" : "en"}
              selectedServiceId={marketplaceServiceId || undefined}
              onSelectServiceId={chooseServiceId}
            />
          </div>
        ) : null}

        <div className={`mt-5 grid grid-cols-2 gap-3 p-4 ${v5Card}`}>
          <CustomerFilterPicker
            label={t("search2.service")}
            value={marketplaceServiceId}
            onChange={chooseServiceId}
            options={[
              { value: "", label: t("search2.allServices") },
              ...(servicesQ.data ?? [])
                .filter((service: { slug?: string }) =>
                  serviceMatchesSearchContext({
                    serviceSlug: service.slug,
                    filter,
                    teachingDoor: searchTeachingDoor,
                  }),
                )
                .map(
                  (service: { id: string; name_en: string; name_ar: string } & PackageService) => ({
                    value: service.id,
                    label:
                      (lang === "ar"
                        ? service.name_ar || service.name_en
                        : service.name_en || service.name_ar) +
                      (isFixedPackage(service)
                        ? ` · ${t(packageLabel(service).key, packageLabel(service).values)}`
                        : ""),
                  }),
                ),
            ]}
          />
          {isGuest ? null : (
            <CustomerFilterPicker
              id="search-address"
              label={t("search2.address")}
              value={selectedAddressId ?? ""}
              onChange={setAddressId}
              options={(addressesQ.data ?? []).map((address) => ({
                value: address.id,
                label: address.area || address.city,
              }))}
            />
          )}
        </div>
        {isGuest ? <GuestZonePicker zoneId={guestZoneId} onChange={setGuestZoneId} /> : null}

        {readFailed(servicesQ) && <QueryError compact onRetry={() => servicesQ.refetch()} />}
        {!isGuest && readFailed(addressesQ) && (
          <QueryError compact onRetry={() => addressesQ.refetch()} />
        )}
        {!provsQ.isLoading && !provsQ.isError && results.length > 0 ? (
          <p className="mt-6 text-pro-14 font-extrabold tracking-tight text-foreground">
            {t("customerSearch.results", { value: formatNumber(results.length) })}
          </p>
        ) : null}

        <div className="mt-4">
          {isGuest && !guestZoneId ? null : !isGuest &&
            listingMode !== "online" &&
            readFailed(addressesQ) ? null : !isGuest &&
            listingMode !== "online" &&
            !addressesQ.isLoading &&
            !selectedAddressId ? (
            <EmptyState
              icon="search"
              title={t("customerHome.chooseArea")}
              body={t("customerHome.addressHint")}
              action={
                <Link
                  to={"/addresses/new"}
                  className="focus-ring inline-flex min-h-11 items-center text-pro-14 font-bold text-brand-text"
                >
                  {t("addresses.addAddress")}
                </Link>
              }
            />
          ) : provsQ.isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-[2rem] bg-surface-2" />
            ))
          ) : customerOnly ? (
            <CustomerOnlyBookingNotice />
          ) : provsQ.isError ? (
            <>
              <QueryError onRetry={() => void provsQ.refetch()} />
              <div className="flex justify-center">{recoveryActions}</div>
            </>
          ) : addressPinMismatch && selectedAddressRow ? (
            <EmptyState
              icon="map-pin"
              title={t("addresses.pinOutsideChosenTitle")}
              body={t("addresses.pinOutsideChosenBody", {
                area: customerAreaLabel(selectedAddressRow.area ?? "", t),
              })}
              action={
                <Link
                  to={"/addresses/$id" as const}
                  params={{ id: selectedAddressRow.id }}
                  className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
                >
                  {t("addresses.pinOutsideChosenCta")}
                </Link>
              }
            />
          ) : results.length === 0 ? (
            <EmptyState
              icon="search"
              title={
                showDeliveryPicker && listingMode === "online"
                  ? t("category.noOnlineTitle")
                  : showDeliveryPicker && listingMode === "in_person" && onlineChoosable
                    ? t("category.tryOnlineTitle")
                    : t("search2.noResults")
              }
              body={
                showDeliveryPicker && listingMode === "online"
                  ? t("category.noOnlineBody")
                  : showDeliveryPicker && listingMode === "in_person" && onlineChoosable
                    ? t("category.tryOnlineBody")
                    : t("search2.noResultsBody")
              }
              action={
                showDeliveryPicker && listingMode === "in_person" && onlineChoosable ? (
                  <button
                    type="button"
                    onClick={() => chooseDeliveryMode("online")}
                    className="focus-ring inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-pro-14 font-bold text-white"
                  >
                    {t("onlineNationwide.showOnline")}
                  </button>
                ) : (
                  recoveryActions
                )
              }
            />
          ) : (
            <div className={`overflow-hidden divide-y divide-[var(--site-line)] ${v5Card}`}>
              {results.map((p) => {
                const cap = (capabilityRows.data ?? []).find((row) => row.providerId === p.id);
                const onlineTeachingResult =
                  listingMode === "online" &&
                  p.categorySlugs.some((slug) => isTutoringCategorySlug(slug));
                const subtitle = onlineTeachingResult
                  ? providerPriceLabel(p, t)
                  : p.categorySlugs.some((slug) => isTutoringCategorySlug(slug)) &&
                      filter === "tutoring" &&
                      cap
                    ? formatTeachingCapabilityLine({
                        subject: lang === "ar" ? cap.subjectNameAr : cap.subjectNameEn,
                        curriculum: lang === "ar" ? cap.curriculumNameAr : cap.curriculumNameEn,
                        level: lang === "ar" ? cap.levelNameAr : cap.levelNameEn,
                        durationMin: cap.durationMin,
                        price: capabilitySessionPriceFromOption(cap, "in_person"),
                      })
                    : providerPriceLabel(p, t);
                const onlineLessonLink =
                  showDeliveryPicker &&
                  listingMode === "online" &&
                  p.categorySlugs.some((slug) => isTutoringCategorySlug(slug));
                return (
                  <ProviderCard
                    key={p.id}
                    p={p}
                    subtitle={subtitle}
                    grouped
                    careType={careTypeForCard(p.id)}
                    linkTo={
                      onlineLessonLink
                        ? { to: "/online/tutors/$providerId", params: { providerId: p.id } }
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </PhoneFrame>
  );
}
