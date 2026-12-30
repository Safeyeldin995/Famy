import { readFailed } from "@/lib/query/readPolicy";
import { ElderCareTypeBadge } from "@/components/booking/ElderCareTypeBadge";
import { useElderCareProviderTypes } from "@/lib/db/elder-care-queries";
import { CustomerPreparationNotesSection } from "@/components/booking/CustomerPreparationNotesSection";
import { providerServiceCategorySlugs } from "@/lib/offers/launchOffers";
import { isFixedPackage, packageLabel } from "@/lib/pricing/servicePackages";
import { Link, useNavigate, getRouteApi, useRouterState } from "@tanstack/react-router";
import { GuestZonePicker } from "@/components/home/GuestZonePicker";
import { useGuestZoneId } from "@/lib/catalog/guestZone";
import { useAuth } from "@/lib/auth/useAuth";
import { rememberCustomerReturnTo } from "@/lib/web/customerReturnTo";
import { consumeProviderListReturnTo } from "@/lib/web/providerListReturnTo";
import { PhoneFrame, EmptyState } from "@/components/famio/ui";
import { CustomerPageHero } from "@/components/famio/CustomerPageHero";
import { StickyCta } from "@/components/famio/StickyCta";
import { QueryError } from "@/components/famio/QueryError";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { customerRoleLabel } from "@/components/famio/customerProviders";
import {
  useBookableServiceIds,
  useDefaultAddress,
  useProvider,
  useProviderServices,
  useFavoriteIds,
  useGuestPublicProvider,
  useToggleFavorite,
} from "@/lib/db/queries";
import { useApprovedTeachingCapabilities } from "@/lib/db/teaching-queries";
import {
  isTutoringCategorySlug,
  type TeachingCapabilityOption,
} from "@/lib/tutoring/teachingCapabilities";
import { groupTeaching, teachingGroupPrice } from "@/lib/provider/teachingGroups";
import { useCurriculaWithStyle } from "@/lib/db/student-match-queries";
import { ProviderTrustBadges, PublicProviderReviews } from "@/components/provider/ProviderTrust";
import { ProviderCredentialsSection } from "@/components/provider/ProviderCredentialsSection";
import { useProviderAvailability } from "@/lib/db/provider-queries";
import { workingHoursSummary } from "@/lib/provider/workingHoursSummary";
import { toUIProvider, type UIProvider } from "@/lib/db/adapters";
import { useTranslation } from "react-i18next";
import { currentLang } from "@/lib/i18n";
import { TranslatedText } from "@/components/translation/TranslatedText";
import { translationKey, useTextTranslations } from "@/lib/translation/useTextTranslations";
import { formatDate, formatEGP, formatNumber } from "@/lib/format";
import type { ReactNode } from "react";
import { ArrowLeft, Heart, Share2, Star } from "lucide-react";
import { toast } from "sonner";
import { useProviderOnlyCustomerRedirect } from "@/lib/auth/providerOnlyCustomerGuard";
import { SiteLayout } from "@/components/site/SiteLayout";
import { ProviderWebShare } from "@/components/site/ProviderWebShare";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { FirstLessonGuaranteePromise } from "@/components/booking/FirstLessonGuarantee";
import { upcomingPolicyLine } from "@/lib/booking/upcomingNextSteps";
import { useCancellationPolicyForMode } from "@/lib/db/useCancellationPolicyForMode";
import { ProviderBookingDecision } from "@/components/booking/ProviderBookingDecision";
import { v5BackCircle, v5Card } from "@/lib/web/v5Classes";
import { localizedPlaceLabel } from "@/components/famio/customerAreaLabel";

const routeApi = getRouteApi("/provider/$id");
type ServiceRow = {
  id?: string;
  price_override: number | null;
  preparation_notes?: string | null;
  service: {
    id: string;
    name_ar: string;
    name_en: string;
    pricing_model?: string | null;
    duration_min?: number | null;
    fixed_start_time?: string | null;
    category?: { slug?: string | null; name_ar?: string | null; name_en?: string | null } | null;
  };
};

const iconButton = v5BackCircle;

/** A guest arrives from a link: the website's header and footer are their way around. */
function ProviderPageFrame({ guest, children }: { guest: boolean; children: ReactNode }) {
  const page = (
    <PhoneFrame bg="bg-background" wide>
      {children}
    </PhoneFrame>
  );
  return guest ? <SiteLayout reserveMobileBookBarSpace>{page}</SiteLayout> : page;
}

function ProfileSkeleton() {
  return (
    <div className="safe-top px-5 pt-16" aria-busy="true">
      <div className="mx-auto h-24 w-24 animate-pulse rounded-full bg-surface-2" />
      <div className="mx-auto mt-4 h-6 w-40 animate-pulse rounded-full bg-surface-2" />
      <div className="mt-8 h-32 animate-pulse rounded-3xl bg-surface-2" />
    </div>
  );
}

/** Who the provider is, before the guest's area is known or when it is not one they serve. */
function GuestAreaStep({
  provider,
  zoneId,
  onZoneChange,
}: {
  provider: UIProvider;
  zoneId: string | null;
  onZoneChange: (id: string | null) => void;
}) {
  const { t } = useTranslation();
  const name = provider.name || t("provider2.unnamed");
  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10 pt-8">
      <section className="flex flex-col items-center text-center">
        <ProfileAvatar
          src={provider.avatar}
          avatarStyle={provider.avatarStyle}
          name={name}
          className="h-24 w-24 rounded-full text-3xl ring-4 ring-brand/10"
        />
        <h1 className="mt-3 max-w-full break-words text-pro-22 font-extrabold leading-snug text-foreground">
          {name}
        </h1>
        <p className="mt-1 text-pro-14 text-muted-foreground">
          {customerRoleLabel([provider.categorySlug], t)}
        </p>
      </section>
      {zoneId ? (
        <p
          role="status"
          className="mt-5 rounded-2xl bg-surface-2 p-4 text-center text-pro-14 font-semibold text-foreground"
        >
          {t("provider2.notInArea", { name: name.split(" ")[0] || name })}
        </p>
      ) : null}
      <GuestZonePicker
        zoneId={zoneId}
        title={t("provider2.chooseArea")}
        onChange={onZoneChange}
      />
    </div>
  );
}

/** Subject + curriculum + duration + price groups, with grade ranges. */
export function ProviderProfileContent({ providerId }: { providerId: string }) {
  const { blocking } = useProviderOnlyCustomerRedirect();
  const id = providerId;
  const addressQ = useDefaultAddress();
  const auth = useAuth();
  const isGuest = !auth.loading && !auth.isAuthenticated;
  const [guestZoneId, setGuestZoneId] = useGuestZoneId();
  const provQ = useProvider(id, addressQ.data?.id, "in_person", isGuest ? guestZoneId : null);
  const guestCardQ = useGuestPublicProvider(
    id,
    isGuest && (!guestZoneId || (provQ.isSuccess && !provQ.data)),
  );
  const curriculaQ = useCurriculaWithStyle();
  const servicesQ = useProviderServices(id);
  const offersElderCare = (
    (servicesQ.data ?? []) as { service?: { category?: { slug?: string | null } | null } | null }[]
  ).some((row) => row.service?.category?.slug === "elderly-care");
  // Customer-only RPCs: guests skip them (all listed services show; eligibility is
  // checked at booking after login).
  const signedIn = !auth.loading && auth.isAuthenticated;
  const elderTypesQ = useElderCareProviderTypes(id ? [id] : [], offersElderCare && signedIn);
  const bookableQ = useBookableServiceIds(id, addressQ.data?.id, "in_person", signedIn);
  const availQ = useProviderAvailability(id);
  const capsQ = useApprovedTeachingCapabilities(id);
  const favIdsQ = useFavoriteIds();
  const toggleFav = useToggleFavorite();
  const { t } = useTranslation();
  const nav = useNavigate();
  const ar = currentLang() === "ar";
  const lang = ar ? "ar" : "en";
  const cancellationPolicy = useCancellationPolicyForMode("in_person", signedIn);
  const cancelHint = upcomingPolicyLine(
    cancellationPolicy.data
      ? {
          fee_mode: cancellationPolicy.data.fee_mode === "percent" ? "percent" : "fixed",
          fee_value: Number(cancellationPolicy.data.fee_value) || 0,
          free_cancel_hours: Number(cancellationPolicy.data.free_cancel_hours) || 0,
        }
      : null,
    formatEGP,
  );
  const bioTranslations = useTextTranslations("provider", [id], lang);

  if (blocking) return null;

  // Guests see prices and booking only in an area the provider serves. Until then the page
  // shows the public card and asks for the area.
  const needsGuestCard = isGuest && !(guestZoneId && provQ.data);
  const mainQ = needsGuestCard && !(guestZoneId && !provQ.isSuccess) ? guestCardQ : provQ;

  if (auth.loading || mainQ.isLoading) {
    return (
      <ProviderPageFrame guest={isGuest}>
        <ProfileSkeleton />
      </ProviderPageFrame>
    );
  }
  if (readFailed(mainQ)) {
    return (
      <ProviderPageFrame guest={isGuest}>
        {isGuest ? null : <CustomerPageHero title={t("common.errorTitle")} backTo="/home" />}
        <QueryError onRetry={() => mainQ.refetch()} />
      </ProviderPageFrame>
    );
  }
  if (!mainQ.data) {
    return (
      <ProviderPageFrame guest={isGuest}>
        {isGuest ? null : <CustomerPageHero title={t("provider2.notFound")} backTo="/home" />}
        <EmptyState icon="user-x" title={t("provider2.notFound")} />
      </ProviderPageFrame>
    );
  }
  if (needsGuestCard || !provQ.data) {
    return (
      <ProviderPageFrame guest={isGuest}>
        <GuestAreaStep
          provider={toUIProvider(mainQ.data)}
          zoneId={guestZoneId}
          onZoneChange={setGuestZoneId}
        />
      </ProviderPageFrame>
    );
  }

  const p = toUIProvider(provQ.data);
  const name = p.name || t("provider2.unnamed");
  const firstName = name.split(" ")[0] || name;
  const isFav = (favIdsQ.data ?? []).includes(p.id);
  const bookable = bookableQ.data ?? null;
  const caps = capsQ.data ?? [];

  // Only services the customer can actually book. A tutoring service also
  // needs at least one approved subject group.
  const services = ((servicesQ.data ?? []) as ServiceRow[]).filter((row) => {
    if (bookable && !bookable.has(row.service.id)) return false;
    if (isTutoringCategorySlug(row.service.category?.slug))
      return caps.some((cap) => cap.serviceId === row.service.id);
    return true;
  });
  const careServices = services.filter(
    (row) => !isTutoringCategorySlug(row.service.category?.slug),
  );
  const tutoringServiceIds = new Set(
    services
      .filter((row) => isTutoringCategorySlug(row.service.category?.slug))
      .map((row) => row.service.id),
  );
  const groups = groupTeaching(
    caps.filter((cap) => tutoringServiceIds.has(cap.serviceId)),
    new Map((curriculaQ.data ?? []).map((c) => [c.code, c.level_label_style] as const)),
    ar ? "ar" : "en",
  );
  const onlyTutoring = services.length > 0 && careServices.length === 0;
  const categories = [
    ...new Set(
      services.map(
        (row) => (ar ? row.service.category?.name_ar : row.service.category?.name_en) ?? "",
      ),
    ),
  ].filter(Boolean);
  const hours = workingHoursSummary(availQ.data ?? [], t);
  // A failed list is not an empty one: never say the provider can't be booked because of it.
  const servicesFailed = [servicesQ, capsQ].filter(readFailed);
  const canBook = services.length > 0;

  const priceFor = (row: ServiceRow) => {
    const effective = bookable?.get(row.service.id) ?? null;
    const value = isFixedPackage(row.service)
      ? (row.price_override ?? effective)
      : (effective ?? row.price_override ?? p.hourlyRate);
    if (value == null) return null;
    return isFixedPackage(row.service)
      ? formatEGP(Number(value))
      : t("providerPage.perHour", { price: formatEGP(Number(value)) });
  };

  const goBackFromProfile = () => {
    const target = consumeProviderListReturnTo() ?? "/home";
    void nav({ to: target as "/home" });
  };
  const onShare = async () => {
    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set("share", "1");
    const url = shareUrl.toString();
    if (navigator.share) {
      try {
        await navigator.share({ title: name, url });
      } catch {
        /* user dismissed */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("common.linkCopied"));
    } catch {
      /* clipboard unavailable */
    }
  };

  const languageLabel = (code: string) =>
    code === "ar" ? t("common.arabic") : code === "en" ? t("common.english") : code;

  return (
    <ProviderPageFrame guest={isGuest}>
      <header className="safe-top flex items-center justify-between px-4 pt-3">
        <button
          type="button"
          onClick={goBackFromProfile}
          aria-label={t("common.back")}
          className={iconButton}
        >
          <ArrowLeft className="h-5 w-5 rtl-flip" aria-hidden="true" />
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onShare}
            aria-label={t("common.share")}
            className={iconButton}
          >
            <Share2 className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => toggleFav.mutate({ providerId: p.id, on: !isFav })}
            aria-label={isFav ? t("provider2.removeFromFavorites") : t("provider2.addToFavorites")}
            aria-pressed={isFav}
            className={iconButton}
          >
            <Heart
              className={`h-5 w-5 ${isFav ? "fill-brand text-brand-text" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </header>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6 lg:px-5">
        <div className="px-5 pb-40 lg:px-0 lg:pb-10">
          <section className="mt-2 flex flex-col items-center text-center">
            <ProfileAvatar
              src={p.avatar}
              avatarStyle={p.avatarStyle}
              name={name}
              className="h-24 w-24 rounded-full text-3xl ring-4 ring-brand/10"
            />
            <h1 className="mt-3 text-pro-22 font-extrabold leading-snug text-foreground">{name}</h1>
            <ElderCareTypeBadge
              careType={offersElderCare ? (elderTypesQ.data?.[p.id] ?? null) : null}
              gender={p.gender}
              className="mt-1"
            />
            {services.length > 0 ? (
              <p className="mt-1 text-pro-14 text-muted-foreground">
                {customerRoleLabel(
                  services.map((row) => row.service.category?.slug ?? ""),
                  t,
                ) || categories.join(" · ")}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-pro-13 font-semibold">
              {p.reviews > 0 ? (
                <span className="inline-flex items-center gap-1 text-foreground">
                  <Star className="h-4 w-4 fill-warning text-warning" aria-hidden="true" />
                  {formatNumber(Number(p.rating.toFixed(1)))}
                  <span className="font-normal text-muted-foreground">
                    ({t("providerPage.reviewCount", { count: p.reviews })})
                  </span>
                </span>
              ) : (
                <span className="text-muted-foreground">{t("providerPage.newOnFamy")}</span>
              )}
            </div>
          </section>

          <div className="mt-5">
            <ProviderTrustBadges
              providerId={p.id}
              tutoring={onlyTutoring}
              verifiedFallback={p.badges.includes("ID Verified")}
            />
          </div>

          <dl
            className={`mt-5 grid grid-cols-3 divide-x divide-[var(--site-line)] py-3 text-center rtl:divide-x-reverse ${v5Card}`}
          >
            <div>
              <dt className="text-pro-12 text-muted-foreground">{t("providerPage.reviewsStat")}</dt>
              <dd className="mt-0.5 text-pro-16 font-bold text-foreground">
                {formatNumber(p.reviews)}
              </dd>
            </div>
            <div>
              <dt className="text-pro-12 text-muted-foreground">{t("providerPage.experience")}</dt>
              <dd className="mt-0.5 text-pro-16 font-bold text-foreground">
                {t("providerPage.years", { count: p.yearsExp })}
              </dd>
            </div>
            <div>
              <dt className="text-pro-12 text-muted-foreground">{t("providerPage.area")}</dt>
              <dd className="mt-0.5 truncate px-2 text-pro-16 font-bold text-foreground">
                {p.areas[0] ? localizedPlaceLabel(p.areas[0], lang, t) : "—"}
              </dd>
            </div>
          </dl>

          {careServices.length > 0 ? (
            <Section title={t("providerPage.services")}>
              <ul className="divide-y divide-border/60">
                {careServices.map((row) => {
                  const price = priceFor(row);
                  const label = isFixedPackage(row.service) ? packageLabel(row.service) : null;
                  return (
                    <li key={row.service.id} className="space-y-2 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-pro-14 font-bold text-foreground">
                            {ar ? row.service.name_ar : row.service.name_en}
                          </p>
                          <p className="mt-0.5 text-pro-12 text-muted-foreground">
                            {label
                              ? label.key === "packages.fullDay"
                                ? t("providerPage.fullDayHint")
                                : label.key === "packages.overnight"
                                  ? t("providerPage.overnightHint")
                                  : t(label.key, label.values)
                              : t("providerPage.hourlyHint")}
                          </p>
                        </div>
                        {price ? (
                          <span className="shrink-0 text-pro-14 font-bold text-brand-text">{price}</span>
                        ) : null}
                      </div>
                      <CustomerPreparationNotesSection
                        notes={row.preparation_notes}
                        providerServiceId={row.id}
                      />
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}

          {groups.length > 0 ? (
            <Section title={t("providerPage.teaches")}>
              {caps.some((c) => c.subjectCode.startsWith("lang_")) ? (
                <p className="mb-2 text-pro-13 font-semibold leading-relaxed text-muted-foreground">
                  {t("languages.boundary")}
                </p>
              ) : null}
              <ul className="space-y-2.5">
                {groups.map((group) => (
                  <li key={group.key} className="rounded-2xl bg-surface-2/70 p-3.5">
                    <p className="text-pro-14 font-bold text-foreground">
                      {group.curriculum ? `${group.subject} · ${group.curriculum}` : group.subject}
                    </p>
                    <p className="mt-1 text-pro-13 text-muted-foreground">
                      {group.ranges
                        .map((range) =>
                          range.to
                            ? t("providerPage.levelRange", { from: range.from, to: range.to })
                            : range.from,
                        )
                        .join("، ")}
                    </p>
                    {teachingGroupPrice(group, t, (v) => formatEGP(v)) ? (
                      <p className="mt-1.5 text-pro-13 font-bold text-brand-text">
                        {teachingGroupPrice(group, t, (v) => formatEGP(v))}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
              <FirstLessonGuaranteePromise
                categorySlugs={providerServiceCategorySlugs(provQ.data)}
                className="mt-3"
              />
            </Section>
          ) : null}

          {servicesFailed.length > 0 ? (
            <div className="mt-5">
              <QueryError compact onRetry={() => servicesFailed.forEach((q) => void q.refetch())} />
            </div>
          ) : !canBook && !servicesQ.isLoading && !bookableQ.isLoading && !capsQ.isLoading ? (
            <p className="mt-5 rounded-2xl bg-surface-2 p-4 text-center text-pro-14 text-muted-foreground">
              {t("providerPage.notBookable", { name: firstName })}
            </p>
          ) : null}

          <Section title={t("providerPage.hours")}>
            {availQ.isLoading ? (
              <div className="h-10 animate-pulse rounded-xl bg-surface-2" />
            ) : readFailed(availQ) ? (
              <QueryError compact onRetry={() => void availQ.refetch()} />
            ) : hours.length > 0 ? (
              <ul className="space-y-1.5">
                {hours.map((line) => (
                  <li key={line} className="text-pro-14 text-foreground">
                    {line}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-pro-14 text-muted-foreground">{t("providerPage.noHours")}</p>
            )}
            <p className="mt-2 text-pro-12 text-muted-foreground">{t("providerPage.hoursHint")}</p>
          </Section>

          {p.bio || p.bioAr || p.bioEn ? (
            <Section title={t("providerPage.about", { name: firstName })}>
              <TranslatedText
                authored={{ ar: p.bioAr, en: p.bioEn }}
                translation={bioTranslations.data?.get(translationKey(p.id, "bio"))}
                lang={lang}
                className="whitespace-pre-line text-pro-14 leading-relaxed text-foreground/85"
              />
              {p.languages.length > 0 ? (
                <p className="mt-3 text-pro-13 text-muted-foreground">
                  {t("providerPage.languages")}: {p.languages.map(languageLabel).join("، ")}
                </p>
              ) : null}
            </Section>
          ) : null}

          <ProviderCredentialsSection providerId={p.id} className="mt-6 space-y-4" />

          <Section title={t("providerTrust.reviewsHeading")}>
            <PublicProviderReviews providerId={p.id} emptyText={t("providerPage.noReviews")} />
          </Section>
        </div>

        {canBook ? (
          <div className={`fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-[430px] bg-background/95 px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3 backdrop-blur lg:sticky lg:inset-auto ${isGuest ? "lg:top-24" : "lg:top-6"} lg:mt-4 lg:max-w-none lg:rounded-3xl lg:bg-white lg:p-5 lg:shadow-sm`}>
            <ProviderBookingDecision
              providerId={p.id}
              services={services}
              hourlyRate={p.hourlyRate}
            />
            <StickyCta
              hint={cancelHint ? t(cancelHint.key, cancelHint.params) : undefined}
              onClick={() => {
                if (isGuest) {
                  // Log in first, then come back to this provider.
                  const back = `/provider/${p.id}`;
                  rememberCustomerReturnTo(back);
                  void nav({ to: "/login", search: { next: back } as never });
                  return;
                }
                void nav({ to: `/book/${p.id}`, search: { serviceId: undefined } });
              }}
            >
              {t("providerProfile.bookWith", { name: firstName })}
            </StickyCta>
          </div>
        ) : null}
      </div>
    </ProviderPageFrame>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-pro-16 font-extrabold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** Browsing opens the full profile with «احجز»; only shared links (?share=1) open the share page. */
export function ProviderProfile() {
  const { id } = routeApi.useParams();
  const shared = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown> | undefined)?.share,
  });
  if (String(shared ?? "") === "1") return <ProviderWebShare providerId={id} />;
  return <ProviderProfileContent providerId={id} />;
}
