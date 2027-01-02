import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute, Link } from "@tanstack/react-router";
import { providerServiceCategorySlugs } from "@/lib/offers/launchOffers";
import { useTranslation } from "react-i18next";
import { PrimaryButton } from "@/components/famio/ui";
import { FirstLessonGuaranteePromise } from "@/components/booking/FirstLessonGuarantee";
import { QueryError } from "@/components/famio/QueryError";
import { useAuth } from "@/lib/auth/useAuth";
import { useMyProvider } from "@/lib/db/provider-queries";
import { OnlineWebTutorAccountNotice } from "@/components/online/OnlineWebTutorAccountNotice";
import { CustomerOnlyBookingNotice } from "@/components/famio/CustomerOnlyBookingNotice";
import { useMarketplaceViewer } from "@/lib/auth/marketplaceViewer";
import { useBookingEntry } from "@/lib/auth/accountRole";
import { isCustomerOnlySearchError } from "@/lib/catalog/marketplaceSearchError";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import {
  useBookableServiceIds,
  useGuestOnlineTutor,
  useProvider,
  useProviderServices,
} from "@/lib/db/queries";
import { toUIProvider, providerPriceLabel } from "@/lib/db/adapters";
import { formatEGP, formatNumber } from "@/lib/format";
import { Clock, ShieldCheck, Star } from "lucide-react";
import { useApprovedTeachingCapabilities } from "@/lib/db/teaching-queries";
import { onlineTeachingCapabilities } from "@/lib/tutoring/teachingCapabilities";
import { useCurriculaWithStyle } from "@/lib/db/student-match-queries";
import { currentLang } from "@/lib/i18n";
import { TranslatedText } from "@/components/translation/TranslatedText";
import { translationKey, useTextTranslations } from "@/lib/translation/useTextTranslations";
import { v5Card, v5StickyBar } from "@/lib/web/v5Classes";
import { useOnlineCancellationPolicySummary } from "@/lib/online/useOnlineCancellationPolicy";
import {
  summarizeTutorTeaching,
  type DirectoryCapability,
} from "@/lib/online/onlineTutorDirectory";
import { teachingCapabilitiesForMode } from "@/lib/tutoring/capabilitySessionPrice";
import { onlineTutoringServicesBookableNow } from "@/lib/tutoring/onlineTutorRequestEligibility";
import { groupTeaching, teachingGroupPrice } from "@/lib/provider/teachingGroups";
import { ProviderTrustBadges, PublicProviderReviews } from "@/components/provider/ProviderTrust";
import { ProviderCredentialsSection } from "@/components/provider/ProviderCredentialsSection";
import { ONLINE_WEB_ROUTE_IDS, onlineWebTutorRequestPath } from "@/lib/web/onlineWebSurface";
import { stashOnlineWebReturnTo } from "@/lib/web/onlineWebReturnTo";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { fetchOnlineTutorHeadName, onlineTutorHeadCopy } from "@/lib/online/onlineTutorHead";

export const Route = createFileRoute("/online/tutors/$providerId/")({
  // The tutor's name in <title> and the description (server-rendered for search and shares).
  loader: async ({ params }) => ({
    tutorName: await fetchOnlineTutorHeadName(params.providerId),
  }),
  head: ({ matches, params, loaderData }) =>
    siteHead(
      `/online/tutors/${params.providerId}`,
      onlineTutorHeadCopy(loaderData?.tutorName),
      siteLanguage(matches),
    ),
  component: OnlineTutorProfile,
});

function OnlineTutorProfile() {
  const { providerId } = Route.useParams();
  const { t, i18n } = useTranslation();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const myProviderQ = useMyProvider();
  // Tutor accounts can't book, and the customer-only profile RPC refuses them:
  // show a clear notice instead of an error.
  const isTutorAccount = isAuthenticated && Boolean(myProviderQ.data?.id);
  // Admin (or any non-customer) accounts are refused by the customer profile RPC too.
  const { viewer } = useMarketplaceViewer();
  // One account, one role: an admin (or a provider without a tutor profile) reads the public
  // profile, with a link to their own area where the booking button would be.
  const entry = useBookingEntry();
  const cannotBook = isAuthenticated && (entry.kind === "workspace" || entry.kind === "none");
  const roleKnown =
    !authLoading &&
    (!isAuthenticated ||
      (!myProviderQ.isLoading && viewer !== "loading" && entry.kind !== "pending"));
  const askCustomerRpc = viewer === "customer" || viewer === "unknown";
  // Visitors and accounts that cannot book read the anon-safe guest card; customers keep the
  // full profile RPC.
  const readsGuestCard = !isAuthenticated || cannotBook;
  const customerProviderQ = useProvider(
    roleKnown && !readsGuestCard && !isTutorAccount && askCustomerRpc ? providerId : undefined,
    undefined,
    "online",
  );
  const guestProviderQ = useGuestOnlineTutor(roleKnown && readsGuestCard ? providerId : undefined);
  const providerQ = readsGuestCard ? guestProviderQ : customerProviderQ;
  const capsQ = useApprovedTeachingCapabilities(
    roleKnown && !isTutorAccount ? providerId : undefined,
  );
  const servicesQ = useProviderServices(
    roleKnown && !isTutorAccount && !cannotBook ? providerId : undefined,
  );
  const bookableQ = useBookableServiceIds(
    roleKnown && !isTutorAccount && !cannotBook ? providerId : undefined,
    undefined,
    "online",
    !cannotBook,
  );
  // Online profile: only what can be taught online (no music at-home-only lessons — #641).
  const caps = onlineTeachingCapabilities(capsQ.data ?? []);
  const onlineCaps = teachingCapabilitiesForMode(caps, "online");
  const summary = summarizeTutorTeaching(onlineCaps as DirectoryCapability[]);
  const curriculaQ = useCurriculaWithStyle();
  const styleByCurriculum = new Map(
    (curriculaQ.data ?? []).map((c) => [c.code, c.level_label_style] as const),
  );
  const policy = useOnlineCancellationPolicySummary();
  const lang = currentLang();
  const bioTranslations = useTextTranslations("provider", [providerId], lang);
  const requestPath = onlineWebTutorRequestPath(providerId);

  if (!roleKnown) {
    return (
      <div
        className="grid gap-6 lg:grid-cols-[1fr_20rem]"
        aria-busy="true"
        aria-label={t("common.loading")}
      >
        <div className="skeleton h-64 rounded-3xl" />
        <div className="skeleton h-48 rounded-3xl" />
      </div>
    );
  }

  if (isTutorAccount) {
    return (
      <div className="space-y-6 rounded-3xl bg-white p-6 shadow-sm">
        <OnlineProfileBackLink />
        <OnlineWebTutorAccountNotice />
      </div>
    );
  }

  if (
    isAuthenticated &&
    !cannotBook &&
    (viewer === "notCustomer" ||
      (customerProviderQ.isError && isCustomerOnlySearchError(customerProviderQ.error)))
  ) {
    return (
      <div className="space-y-6 rounded-3xl bg-white p-6 shadow-sm">
        <OnlineProfileBackLink />
        <CustomerOnlyBookingNotice />
      </div>
    );
  }

  if (providerQ.isError) {
    return <QueryError onRetry={() => void providerQ.refetch()} />;
  }

  if (providerQ.isLoading) {
    return (
      <div
        className="grid gap-6 lg:grid-cols-[1fr_20rem]"
        aria-busy="true"
        aria-label={t("common.loading")}
      >
        <div className="skeleton h-64 rounded-3xl" />
        <div className="skeleton h-48 rounded-3xl" />
      </div>
    );
  }

  if (!providerQ.data) {
    return (
      <div className="space-y-4 rounded-3xl bg-white p-6 shadow-sm">
        <OnlineProfileBackLink toTutorList={!cannotBook} />
        <p className="text-pro-16 font-bold text-foreground">
          {t("onlineWeb.profile.unavailableTitle")}
        </p>
        <p className="text-pro-14 text-muted-foreground">
          {t("onlineWeb.profile.unavailableBody")}
        </p>
      </div>
    );
  }

  const ui = toUIProvider(providerQ.data);
  const priceLabel = providerPriceLabel(ui, t);
  const firstName = (ui.name || t("provider2.unnamed")).split(" ")[0];
  const bookLabel = t("providerProfile.bookWith", { name: firstName });
  const groups = groupTeaching(onlineCaps as DirectoryCapability[], styleByCurriculum, lang);
  // #721: «محفظ» wording when the tutor only teaches Quran online.
  const capCategories = [...new Set(caps.map((c) => c.categorySlug).filter(Boolean))];
  const singleCategory = capCategories.length === 1 ? (capCategories[0] ?? null) : null;
  const quranOnly = singleCategory === "quran";
  const hubKey = (key: "aboutTitle" | "noReviews" | "bookCardBody") =>
    `onlineWeb.hub.${key}${quranOnly ? "Quran" : ""}`;
  const onlineRequestBlocked =
    isAuthenticated &&
    !cannotBook &&
    bookableQ.isFetched &&
    !bookableQ.isError &&
    onlineTutoringServicesBookableNow(servicesQ.data ?? [], bookableQ.data).length === 0;

  const bookCta = cannotBook ? (
    entry.kind === "workspace" ? (
      <Link to={entry.workspace.to} className="block" data-testid="account-workspace-entry">
        <PrimaryButton className="h-12 w-full">{t(entry.workspace.labelKey)}</PrimaryButton>
      </Link>
    ) : null
  ) : onlineRequestBlocked ? null : isAuthenticated ? (
    <Link to="/online/tutors/$providerId/request" params={{ providerId }} className="block">
      <PrimaryButton className="h-12 w-full">{bookLabel}</PrimaryButton>
    </Link>
  ) : (
    <Link
      to={ONLINE_WEB_ROUTE_IDS.login}
      search={{ returnTo: requestPath }}
      onClick={() => stashOnlineWebReturnTo(requestPath)}
      className="block"
    >
      <PrimaryButton className="h-12 w-full">{bookLabel}</PrimaryButton>
    </Link>
  );

  const requestUnavailableNote = onlineRequestBlocked ? (
    <p className="text-pro-13 leading-relaxed text-muted-foreground">
      {t("onlineWeb.request.noService")}
    </p>
  ) : null;

  return (
    <div className="space-y-6 pb-24 lg:pb-0">
      {/* The tutor list is for customers: an admin or provider goes back to /online. */}
      <OnlineProfileBackLink toTutorList={!cannotBook} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          <section className="rounded-3xl bg-white p-6 shadow-sm">
            <div className="flex items-start gap-4">
              <ProfileAvatar
                src={ui.avatar}
                avatarStyle={ui.avatarStyle}
                name={ui.name}
                className="h-20 w-20 rounded-2xl text-pro-24"
              />
              <div className="min-w-0 flex-1">
                <h1 className="flex items-center gap-2 text-pro-24 font-extrabold">
                  <span className="min-w-0 break-words">{ui.name || t("provider2.unnamed")}</span>
                  {ui.badges.includes("ID Verified") ? (
                    <ShieldCheck
                      className="h-5 w-5 shrink-0 text-success"
                      aria-label={t("onlineWeb.hub.verified")}
                    />
                  ) : null}
                </h1>
                {ui.reviews > 0 ? (
                  <p className="mt-1 flex items-center gap-1 text-pro-14 text-muted-foreground">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden />
                    <span className="font-bold text-foreground">
                      {formatNumber(Number(ui.rating.toFixed(1)), i18n.language)}
                    </span>
                    <span aria-hidden>·</span>
                    {t("providerPage.reviewCount", { count: ui.reviews })}
                  </p>
                ) : (
                  <p className="mt-1 text-pro-14 font-bold text-muted-foreground">
                    {t("providerPage.newOnFamy")}
                  </p>
                )}
                <p className="mt-1 text-pro-16 font-extrabold text-foreground lg:hidden">
                  {summary.minPrice !== null
                    ? t("onlineWeb.hub.fromPrice", { price: formatEGP(summary.minPrice) })
                    : priceLabel}
                </p>
                {summary.subjects.length ? (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {summary.subjects.map((s) => (
                      <li
                        key={s.code}
                        className="rounded-full bg-brand/10 px-2.5 py-1 text-pro-12 font-bold text-brand-text"
                      >
                        {lang === "ar" ? s.nameAr : s.nameEn}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </section>

          <ProviderTrustBadges
            providerId={providerId}
            tutoring
            verifiedFallback={ui.badges.includes("ID Verified")}
          />

          <section className="space-y-3 rounded-3xl bg-white p-6 shadow-sm">
            <h2 className="text-pro-18 font-extrabold">{t(hubKey("aboutTitle"))}</h2>
            <TranslatedText
              authored={{ ar: ui.bioAr, en: ui.bioEn }}
              translation={bioTranslations.data?.get(translationKey(providerId, "bio"))}
              lang={lang}
              fallback={t("onlineWeb.hub.noBio")}
              className="whitespace-pre-line text-pro-15 leading-relaxed text-muted-foreground"
            />
          </section>

          <section className="space-y-3 rounded-3xl bg-white p-6 shadow-sm">
            <h2 className="text-pro-18 font-extrabold">{t("onlineWeb.hub.teachesTitle")}</h2>
            {caps.some((c) => c.subjectCode.startsWith("lang_")) ? (
              <p className="text-pro-13 font-semibold leading-relaxed text-muted-foreground">
                {t("languages.boundary")}
              </p>
            ) : null}
            {capsQ.isLoading || curriculaQ.isLoading ? (
              <div
                className="skeleton h-24 rounded-2xl"
                aria-busy="true"
                aria-label={t("common.loading")}
              />
            ) : readFailed(capsQ) ? (
              <QueryError compact onRetry={() => void capsQ.refetch()} />
            ) : groups.length === 0 ? (
              <p className="text-pro-14 text-muted-foreground">{t("onlineWeb.hub.noTeaching")}</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {groups.map((g) => (
                  <li
                    key={g.key}
                    className="min-w-0 space-y-1.5 rounded-2xl bg-[var(--site-soft)] p-4"
                  >
                    <p className="text-pro-15 font-extrabold text-foreground">
                      {g.curriculum ? `${g.subject} · ${g.curriculum}` : g.subject}
                    </p>
                    {languageAudienceKey(caps, g.key) ? (
                      <span className="inline-flex rounded-full bg-brand/10 px-2.5 py-0.5 text-pro-12 font-bold text-brand-text">
                        {t(languageAudienceKey(caps, g.key)!)}
                      </span>
                    ) : null}
                    <p className="text-pro-14 text-muted-foreground">
                      {g.ranges
                        .map((r) => (r.to ? t("providerPage.levelRange", r) : r.from))
                        .join("، ")}
                    </p>
                    {teachingGroupPrice(g, t, (v) => formatEGP(v)) ? (
                      <p className="text-pro-14 font-bold text-brand-text">
                        {teachingGroupPrice(g, t, (v) => formatEGP(v))}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <ProviderCredentialsSection providerId={providerId} />

          <section className="space-y-3 rounded-3xl bg-white p-6 shadow-sm">
            <h2 className="text-pro-18 font-extrabold">{t("onlineWeb.hub.reviewsTitle")}</h2>
            <PublicProviderReviews providerId={providerId} emptyText={t(hubKey("noReviews"))} />
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24">
          <section className="space-y-4 rounded-3xl bg-white p-6 shadow-sm">
            <h2 className="text-pro-18 font-extrabold">
              {t(cannotBook ? "onlineWeb.hub.priceCardTitle" : "onlineWeb.hub.bookCardTitle")}
            </h2>
            <p className="text-pro-22 font-extrabold text-foreground">
              {summary.minPrice !== null
                ? t("onlineWeb.hub.fromPrice", { price: formatEGP(summary.minPrice) })
                : priceLabel}
            </p>
            {summary.durations.length ? (
              <p className="flex items-center gap-1.5 text-pro-14 text-muted-foreground">
                <Clock className="h-4 w-4" aria-hidden />
                {summary.durations
                  .map((d) => t("onlineWeb.hub.durationMin", { count: d }))
                  .join(" · ")}
              </p>
            ) : null}
            {cannotBook ? null : (
              <>
                <p className="text-pro-13 leading-relaxed text-muted-foreground">
                  {t(hubKey("bookCardBody"))}
                </p>
                <FirstLessonGuaranteePromise
                  categorySlug={singleCategory}
                  categorySlugs={providerServiceCategorySlugs(providerQ.data)}
                />
              </>
            )}
            {cannotBook && entry.kind === "none" ? <CustomerOnlyBookingNotice /> : null}
            {requestUnavailableNote}
            <div className="hidden lg:block">{bookCta}</div>
          </section>
          <section className={`space-y-2 p-6 ${v5Card}`}>
            <h2 className="text-pro-16 font-extrabold">{t("onlineWeb.hub.policyTitle")}</h2>
            <p className="text-pro-13 leading-relaxed text-muted-foreground">{policy.summary}</p>
          </section>
        </aside>
      </div>
      {bookCta ? <div className={`${v5StickyBar} z-30 lg:hidden`}>{bookCta}</div> : null}
    </div>
  );
}

function OnlineProfileBackLink({ toTutorList = true }: { toTutorList?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link
      to={toTutorList ? ONLINE_WEB_ROUTE_IDS.tutors : ONLINE_WEB_ROUTE_IDS.home}
      className="focus-ring inline-flex text-pro-14 font-bold text-brand-text"
    >
      {t("common.back")}
    </Link>
  );
}

/** #721: who a language group is for, from the approved capabilities' audience. */
function languageAudienceKey(
  caps: ReadonlyArray<{ subjectCode: string; curriculumCode: string; audience?: string }>,
  groupKey: string,
): string | null {
  const rows = caps.filter((c) => `${c.subjectCode}|${c.curriculumCode}` === groupKey);
  if (!rows.length || !rows[0]!.subjectCode.startsWith("lang_")) return null;
  const audiences = new Set(rows.map((c) => c.audience ?? "all"));
  if (audiences.size === 1 && audiences.has("kids")) return "languages.forKids";
  if (audiences.size === 1 && audiences.has("adults")) return "languages.forAdults";
  return "languages.forAll";
}
