import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Bell, ChevronDown, MapPin, Video } from "lucide-react";
import { useOnlineSessionsAvailable } from "@/lib/online/useOnlineSessionsAvailable";
import { GuestZonePicker } from "@/components/home/GuestZonePicker";
import { AppShell } from "@/components/famio/ui";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { QueryError } from "@/components/famio/QueryError";
import { latinCustomerText } from "@/components/famio/customerProviders";
import { HomePromos } from "@/components/home/HomePromoStrip";
import { HomeActiveBookingCard } from "@/components/home/HomeActiveBookingCard";
import { HomeRebookRow } from "@/components/home/HomeRebookRow";
import { HomeTrustLine } from "@/components/home/HomeTrustLine";
import { LANDING_SERVICE_ICONS } from "@/components/site/LandingServiceIcon";
import {
  LANDING_SERVICE_ACCENTS,
  LANDING_SERVICE_COLORS,
} from "@/components/site/landingServiceColors";
import { ICON_STROKE_BOLD } from "@/lib/icons/constants";
import { useFeaturedPromoCodes } from "@/lib/db/promo-codes-queries";
import { rebookProvidersFromBookings } from "@/lib/home/rebookProviders";
import {
  useCategories,
  useUnreadNotificationCount,
  useMyProfile,
  useDefaultAddress,
  useMyBookings,
} from "@/lib/db/queries";
import { v5Card } from "@/lib/web/v5Classes";
import { visibleHomeDoors, type HomeDoorId } from "@/lib/catalog/homeCategories";
import { useProviderOnlyCustomerRedirect } from "@/lib/auth/providerOnlyCustomerGuard";
import { useAuth } from "@/lib/auth/useAuth";
import { useGuestZoneId } from "@/lib/catalog/guestZone";
import { useActiveZones } from "@/lib/provider/onboarding-queries";
import { currentLang } from "@/lib/i18n";

export const Route = createFileRoute("/home")({ component: Home });

function Home() {
  const { blocking } = useProviderOnlyCustomerRedirect();
  const { t } = useTranslation();
  const auth = useAuth();
  const isGuest = !auth.loading && !auth.isAuthenticated;
  const [guestZoneId, setGuestZoneId] = useGuestZoneId();
  const zonesQ = useActiveZones();
  const guestPickerRef = useRef<HTMLDivElement>(null);
  const profile = useMyProfile();
  const address = useDefaultAddress();
  const categories = useCategories();
  const unread = useUnreadNotificationCount();
  const bookings = useMyBookings();
  const promos = useFeaturedPromoCodes();
  const onlineCaps = useOnlineSessionsAvailable();
  const onlineSwitchKnown = onlineCaps.isSuccess || onlineCaps.isError;
  const showOnlineEntry =
    !isGuest && !auth.loading && onlineSwitchKnown && Boolean(onlineCaps.data?.onlineSessions);
  const showOnlineEntryPlaceholder = !isGuest && !auth.loading && !onlineSwitchKnown;
  const homeDoorsPending = !isGuest && !auth.loading && !onlineSwitchKnown;
  const ar = currentLang() === "ar";
  let guestAreaLabel: string | null = null;
  if (isGuest && guestZoneId) {
    const zone = (zonesQ.data ?? []).find((z) => z.id === guestZoneId);
    if (zone) guestAreaLabel = ar ? zone.name_ar || zone.name_en : zone.name_en || zone.name_ar;
  }
  const guestPickerZoneId = guestAreaLabel ? guestZoneId : null;
  const firstName = profile.data?.full_name?.split(" ")[0] || t("greetings.there");
  const doors = visibleHomeDoors((categories.data ?? []).map((c) => c.slug));
  const headerArea = isGuest
    ? guestAreaLabel || t("customerHome.chooseArea")
    : address.data?.area
      ? customerAreaLabel(address.data.area, t)
      : t("customerHome.chooseArea");
  const focusGuestPicker = () => {
    guestPickerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    guestPickerRef.current?.querySelector<HTMLElement>("#guest-zone")?.focus();
  };

  if (blocking) return null;

  return (
    <AppShell bg="bg-white">
      <header className="relative overflow-hidden rounded-b-[2rem] bg-gradient-to-b from-brand/[0.12] via-brand/[0.05] to-white px-5 pb-6">
        <div className="safe-top flex items-center justify-between gap-3 pt-4">
          {auth.loading ? (
            <div className="h-11 min-w-[9rem] animate-pulse rounded-full bg-white/90 shadow-sm" />
          ) : isGuest ? (
            <button
              type="button"
              onClick={focusGuestPicker}
              className="focus-ring flex min-h-11 min-w-0 items-center gap-2 rounded-full bg-white px-3.5 py-2 text-pro-13 font-bold shadow-sm"
            >
              <MapPin className="h-4 w-4 shrink-0 text-brand-text" strokeWidth={ICON_STROKE_BOLD} />
              <span className="truncate">{headerArea}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          ) : (
            <Link
              to={"/addresses"}
              className="focus-ring flex min-h-11 min-w-0 items-center gap-2 rounded-full bg-white px-3.5 py-2 text-pro-13 font-bold shadow-sm"
            >
              <MapPin className="h-4 w-4 shrink-0 text-brand-text" strokeWidth={ICON_STROKE_BOLD} />
              <span className="truncate">{headerArea}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          )}
          <Link
            to={"/notifications"}
            aria-label={t("common.notifications")}
            className="focus-ring relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white shadow-sm"
          >
            <Bell className="h-5 w-5" />
            {(unread.data ?? 0) > 0 && (
              <span className="absolute end-2.5 top-2.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand" />
            )}
          </Link>
        </div>
        <p className="mt-6 text-pro-14 font-semibold text-muted-foreground">
          {t("greetings.withName", { greeting: t("greetings.hello"), name: firstName })}
        </p>
        <h1 className="mt-1 text-[1.625rem] font-extrabold leading-tight text-balance">
          {t("home.headline")}
        </h1>
      </header>

      {bookings.data ? <HomeActiveBookingCard bookings={bookings.data} /> : null}

      <div className="space-y-8 px-5 pt-6 pb-2">
        <section aria-label={t("home.headline")}>
          {readFailed(categories) ? (
            <QueryError compact onRetry={() => categories.refetch()} />
          ) : categories.isLoading || homeDoorsPending ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-40 animate-pulse rounded-3xl bg-surface-2" />
              ))}
            </div>
          ) : !doors.length ? (
            <p className={`p-4 text-pro-14 ${v5Card}`}>{t("home.doors.empty")}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {doors.map((id, index) => {
                const door = DOOR_COPY[id];
                const spanRow = doors.length % 2 === 1 && index === doors.length - 1;
                const Icon = LANDING_SERVICE_ICONS[id];
                const accent = LANDING_SERVICE_ACCENTS[id];
                return (
                  <Link
                    key={id}
                    data-testid={`home-door-${id}`}
                    to={"/category/$id"}
                    params={{ id }}
                    search={{ mode: undefined, serviceId: undefined }}
                    style={{ background: LANDING_SERVICE_COLORS[id] }}
                    className={`focus-ring tap-scale relative flex min-h-40 flex-col justify-between gap-3 overflow-hidden rounded-3xl p-4 ${spanRow ? "col-span-2" : ""}`}
                  >
                    <span className="grid h-12 w-12 place-items-center overflow-hidden rounded-2xl bg-white shadow-sm">
                      <Icon
                        className="h-6 w-6"
                        strokeWidth={ICON_STROKE_BOLD}
                        style={{ color: accent }}
                        aria-hidden="true"
                      />
                    </span>
                    <span>
                      <span className="block text-pro-18 font-extrabold text-[var(--site-ink)]">
                        {t(door.titleKey)}
                      </span>
                      <span className="mt-1 block text-pro-12 font-semibold leading-snug text-[var(--site-text-2)]">
                        {t(door.bodyKey)}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="absolute end-3 top-3 h-5 w-5 rtl:-scale-x-100"
                      style={{ color: accent }}
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {showOnlineEntryPlaceholder ? (
          <div
            className="h-[5.25rem] animate-pulse rounded-3xl bg-surface-2"
            aria-busy="true"
            data-testid="home-online-lessons-pending"
          />
        ) : null}
        {showOnlineEntry ? (
          <section aria-label={t("customerHome.onlineLessonsCta")}>
            <Link
              to="/online/tutors"
              data-testid="home-online-lessons"
              className={`focus-ring tap-scale flex items-center gap-3 p-4 ${v5Card}`}
            >
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--site-pink-tint)] text-brand-text">
                <Video className="h-6 w-6" strokeWidth={ICON_STROKE_BOLD} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-pro-16 font-extrabold text-foreground">
                  {t("customerHome.onlineLessonsCta")}
                </span>
                <span className="mt-0.5 block text-pro-13 leading-snug text-muted-foreground">
                  {t("customerHome.onlineLessonsHint")}
                </span>
              </span>
              <ArrowUpRight
                className="h-5 w-5 shrink-0 text-muted-foreground rtl:-scale-x-100"
                aria-hidden="true"
              />
            </Link>
          </section>
        ) : null}

        {readFailed(promos) ? (
          <QueryError compact onRetry={() => promos.refetch()} />
        ) : (
          <HomePromos
            offers={(promos.data ?? []).map((offer) => ({
              ...offer,
              description_ar: latinCustomerText(offer.description_ar),
              description_en: latinCustomerText(offer.description_en),
            }))}
          />
        )}

        {auth.loading ? null : isGuest ? (
          <div ref={guestPickerRef}>
            <GuestZonePicker
              zoneId={guestPickerZoneId}
              onChange={setGuestZoneId}
              title={t("customerHome.chooseArea")}
            />
          </div>
        ) : address.isLoading ? (
          <div className="h-24 animate-pulse rounded-2xl bg-surface-2" />
        ) : readFailed(address) ? (
          <QueryError onRetry={() => address.refetch()} />
        ) : !address.data ? (
          <section className="flex items-start gap-3 rounded-3xl bg-surface-2 p-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white text-brand-text">
              <MapPin className="h-5 w-5" strokeWidth={ICON_STROKE_BOLD} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-pro-16 font-extrabold">{t("customerHome.chooseArea")}</h2>
              <p className="mt-1 text-pro-13 leading-relaxed text-muted-foreground">
                {t("customerHome.addressHint")}
              </p>
              <Link
                to={"/addresses/new"}
                className="focus-ring mt-1 inline-flex min-h-11 items-center text-pro-14 font-extrabold text-brand-text"
              >
                {t("addresses.addAddress")}
              </Link>
            </div>
          </section>
        ) : null}
      </div>

      <HomeRebookRow
        providers={rebookProvidersFromBookings(bookings.data ?? [])}
        loading={bookings.isLoading}
        error={readFailed(bookings)}
        onRetry={() => bookings.refetch()}
      />
      <HomeTrustLine />
    </AppShell>
  );
}

const DOOR_COPY: Record<HomeDoorId, { titleKey: string; bodyKey: string }> = {
  tutoring: {
    titleKey: "home.doors.tutorTitle",
    bodyKey: "home.doors.tutorBody",
  },
  quran: {
    titleKey: "home.doors.quranTitle",
    bodyKey: "home.doors.quranBody",
  },
  music: {
    titleKey: "home.doors.musicTitle",
    bodyKey: "home.doors.musicBody",
  },
  languages: {
    titleKey: "home.doors.languagesTitle",
    bodyKey: "home.doors.languagesBody",
  },
  "elderly-care": {
    titleKey: "home.doors.elderCareTitle",
    bodyKey: "home.doors.elderCareBody",
  },
  babysitting: {
    titleKey: "home.doors.babysitterTitle",
    bodyKey: "home.doors.babysitterBody",
  },
};
