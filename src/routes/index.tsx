import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { SiteStickyBookBar } from "@/components/site/SiteStickyBookBar";
import { LandingAppPhoneMock, LandingHeroPhoneMock } from "@/components/site/LandingVisuals";
import {
  LandingV2ServiceTilesFragment,
  LandingV2TimelineFragment,
  LandingV2WhenFragment,
} from "@/components/site/LandingV2Fragments";
import { LandingServiceDecor, LandingServiceIcon } from "@/components/site/LandingServiceIcon";
import { SiteReveal } from "@/components/site/SiteReveal";
import { LANDING_SERVICE_COLORS } from "@/components/site/landingServiceColors";
import { landingDoorPath } from "@/components/site/landingServiceDestinations";
import { BookingEntryLink } from "@/components/site/BookingEntryLink";
import { useBookingEntry } from "@/lib/auth/accountRole";
import { siteSectionY } from "@/components/site/siteStyles";
import { siteHead, siteLanguage, siteStructuredData } from "@/lib/site/seo";
import { useCategories } from "@/lib/db/queries";
import { hasStoreLinks, useStoreLinksSettings } from "@/lib/db/settings-queries";
import { StoreBadges } from "@/components/site/StoreBadges";
import { landingDoorKeys, type HomeDoorId } from "@/lib/catalog/homeCategories";

const LANDING_ORDER: HomeDoorId[] = [
  "babysitting",
  "quran",
  "elderly-care",
  "languages",
  "music",
  "tutoring",
];

const DOOR_TITLE_KEY: Record<HomeDoorId, string> = {
  babysitting: "home.doors.babysitterTitle",
  quran: "home.doors.quranTitle",
  music: "home.doors.musicTitle",
  languages: "home.doors.languagesTitle",
  "elderly-care": "home.doors.elderCareTitle",
  tutoring: "home.doors.tutorTitle",
};

export const Route = createFileRoute("/")({
  head: ({ matches }) => {
    const seo = siteHead(
      "/",
      {
        ar: {
          title:
            "فامي | جليسات أطفال ومحفظون للقرآن ومدرسون للموسيقى في المنزل وللغات أونلاين في مصر",
          description:
            "تربط فامي العائلات في مصر بجليسات أطفال ومحفظي قرآن ومدرسي لغات أونلاين ودروس موسيقى في المنزل، واحجز الحصص الأونلاين من الموقع مباشرة",
        },
        en: {
          title: "Famy | Babysitters, Quran, in-home music and online languages in Egypt",
          description:
            "Famy connects families in Egypt with trusted babysitters, Quran and language tutors online, and in-home music teachers. Book online lessons right on the website.",
        },
      },
      siteLanguage(matches),
    );
    return {
      ...seo,
      scripts: [{ type: "application/ld+json", children: JSON.stringify(siteStructuredData) }],
    };
  },
  component: Landing,
});

function Landing() {
  const { t } = useTranslation();
  const faqsRaw = t("helpC.faqs", { returnObjects: true });
  const faqs = Array.isArray(faqsRaw) ? (faqsRaw as { q: string; a: string }[]) : [];
  const categoriesQ = useCategories();
  const shownKeys = landingDoorKeys(categoriesQ.data?.map((c) => c.slug));
  const doors = LANDING_ORDER.filter((key) => shownKeys.includes(key));
  // Store badges only once a store link is published (admin → store_links); until then «قريبا».
  const storeLinksQ = useStoreLinksSettings();
  const appAvailable = hasStoreLinks(storeLinksQ.data);
  // Service cards open the booking side: an admin or provider account reads them, without a link.
  const entryKind = useBookingEntry().kind;
  const serviceCardsLink = entryKind !== "workspace" && entryKind !== "none";

  const shapeColors = doors.map((key) => LANDING_SERVICE_COLORS[key]);
  const serviceGridClass =
    doors.length === 5
      ? "grid gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-5"
      : doors.length === 6
        ? "grid gap-3 md:grid-cols-2 md:gap-6 lg:grid-cols-3"
        : "grid gap-3 md:grid-cols-2 md:gap-6";

  return (
    <SiteLayout reserveMobileBookBarSpace>
      <SiteStickyBookBar />

      {/* Hero */}
      <SiteSection className="pt-6 pb-10 md:pt-10 md:pb-12">
        <div className="grid items-center gap-8 md:grid-cols-12 md:gap-10">
          <div className="order-1 md:col-span-7">
            <h1 className="site-h1 max-w-none text-balance">{t("site.hero.title")}</h1>
            <p className="site-body mt-5 max-w-xl">{t("site.hero.body")}</p>
            <div className="mt-8">
              <BookingEntryLink workspace="show" className="focus-ring site-btn-primary">
                {t("site.hero.startBooking")}
              </BookingEntryLink>
            </div>
          </div>
          <div className="order-2 max-h-[22rem] overflow-hidden md:col-span-5 md:max-h-none">
            <div>
              <LandingHeroPhoneMock accentColors={shapeColors} />
            </div>
          </div>
        </div>
        <div
          className="mt-8 flex flex-wrap justify-center gap-2 md:mt-10"
          data-testid="landing-service-chips"
        >
          {doors.map((key) => (
            <a
              key={key}
              href={`#service-${key}`}
              className="focus-ring shrink-0 rounded-full px-4 py-2.5 text-sm font-bold text-[var(--site-ink)] md:text-base"
              style={{ background: LANDING_SERVICE_COLORS[key] }}
            >
              {t(DOOR_TITLE_KEY[key])}
            </a>
          ))}
        </div>
      </SiteSection>

      {/* Services */}
      <SiteSection id="services" className="pb-16 md:pb-[7.5rem]">
        <SiteReveal>
          <div className={serviceGridClass}>
            {doors.map((key) => {
              const cardClass =
                "focus-ring relative flex min-h-[5.5rem] scroll-mt-24 flex-row items-center gap-4 overflow-hidden rounded-[1.375rem] p-4 shadow-[var(--site-card-shadow)] md:flex-col md:items-stretch md:gap-5 md:p-5";
              const content = (
                <>
                  <LandingServiceDecor />
                  <LandingServiceIcon id={key} />
                  <div className="relative min-w-0 flex-1">
                    <h2 className="text-lg font-bold leading-7 md:text-xl md:leading-8">
                      {t(DOOR_TITLE_KEY[key])}
                    </h2>
                    <p className="mt-0.5 text-sm leading-6 text-[var(--site-text-2)]">
                      {t(`site.landing.serviceLines.${key}`)}
                    </p>
                  </div>
                  {serviceCardsLink ? (
                    <span
                      className="relative shrink-0 text-2xl font-bold leading-none opacity-70 md:self-end"
                      aria-hidden="true"
                    >
                      ←
                    </span>
                  ) : null}
                </>
              );
              return serviceCardsLink ? (
                <Link
                  key={key}
                  to={landingDoorPath(key)}
                  id={`service-${key}`}
                  data-testid={`landing-door-${key}`}
                  className={cardClass}
                  style={{ background: LANDING_SERVICE_COLORS[key] }}
                >
                  {content}
                </Link>
              ) : (
                <div
                  key={key}
                  id={`service-${key}`}
                  data-testid={`landing-door-${key}`}
                  className={cardClass}
                  style={{ background: LANDING_SERVICE_COLORS[key] }}
                >
                  {content}
                </div>
              );
            })}
          </div>
        </SiteReveal>
      </SiteSection>

      {/* Trust */}
      <section className="bg-[var(--site-plum)] text-white">
        <SiteSection className={`${siteSectionY} grid gap-10 md:grid-cols-2 md:gap-16`}>
          <SiteReveal>
            <h2 className="site-h2 text-white">{t("site.supervision.title")}</h2>
          </SiteReveal>
          <SiteReveal>
            <ul className="space-y-8">
              {[
                {
                  n: "01",
                  title: "site.trust.landingVerifiedTitle",
                  body: "site.trust.verifiedBody",
                },
                {
                  n: "02",
                  title: "site.trust.landingCameraTitle",
                  body: "site.supervision.body",
                },
                {
                  n: "03",
                  title: "site.trust.landingPaymentTitle",
                  body: "site.trust.paymentBody",
                },
                {
                  n: "04",
                  title: "site.trust.landingRatingsTitle",
                  body: "site.trust.ratingsBody",
                },
              ].map((item) => (
                <li key={item.n} className="flex gap-5">
                  <span className="text-4xl font-bold leading-none text-brand-text md:text-5xl">
                    {item.n}
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-base font-bold text-white md:text-lg">{t(item.title)}</p>
                    <p className="mt-1 text-[1.125rem] leading-[1.75rem] text-[var(--site-trust-body)]">
                      {t(item.body)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </SiteReveal>
        </SiteSection>
      </section>

      {/* How it works */}
      <SiteSection className={siteSectionY}>
        <SiteReveal>
          <h2 className="site-h2 mb-10 md:mb-14">{t("site.how.title")}</h2>
          <ol className="space-y-12 md:space-y-16">
            {[
              {
                n: "01",
                title: "site.how.step1Title",
                body: "site.how.step1Body",
                mock: <LandingV2ServiceTilesFragment />,
              },
              {
                n: "02",
                title: "site.how.step2Title",
                body: "site.how.step2Body",
                mock: <LandingV2WhenFragment />,
              },
              {
                n: "03",
                title: "site.how.step3Title",
                body: "site.how.step3Body",
                mock: <LandingV2TimelineFragment />,
              },
            ].map((step) => (
              <li key={step.n} className="grid items-center gap-6 md:grid-cols-2 md:gap-10">
                <div>
                  <p className="text-3xl font-bold text-brand-text md:text-4xl">{step.n}</p>
                  <h3 className="site-h3 mt-3">{t(step.title)}</h3>
                  <p className="site-body mt-3">{t(step.body)}</p>
                </div>
                <div className="hidden md:block md:justify-self-end">{step.mock}</div>
              </li>
            ))}
          </ol>
        </SiteReveal>
      </SiteSection>

      {/* App */}
      <section
        id="download"
        className="scroll-mt-24 overflow-x-clip bg-[var(--site-pink)] text-white"
      >
        <SiteSection
          className={`${siteSectionY} grid items-center gap-10 md:grid-cols-2 md:gap-14`}
        >
          <SiteReveal className="min-w-0 space-y-6 md:order-2">
            <h2 className="site-h2 text-white">{t("site.download.title")}</h2>
            <p className="text-base leading-7 text-white/90 md:text-lg md:leading-8">
              {t("site.download.body")}
            </p>
            {appAvailable ? (
              <StoreBadges availableOnly />
            ) : (
              <p className="site-small text-white/75" data-testid="landing-stores-soon">
                <Trans
                  i18nKey="site.download.storesSoon"
                  components={{ store: <bdi dir="ltr" /> }}
                />
              </p>
            )}
            <BookingEntryLink
              workspace="hide"
              className="focus-ring inline-flex min-h-12 items-center justify-center rounded-full bg-white px-7 text-base font-bold text-brand-text"
            >
              {t("site.hero.startBooking")}
            </BookingEntryLink>
          </SiteReveal>
          <SiteReveal className="min-w-0 md:order-1">
            <div className="max-h-[16.25rem] overflow-hidden md:max-h-none md:overflow-visible">
              <LandingAppPhoneMock />
            </div>
            <p className="site-small mt-4 text-center text-white/70">
              {t("site.download.mockCaption")}
            </p>
          </SiteReveal>
        </SiteSection>
      </section>

      {/* FAQ */}
      <SiteSection className={siteSectionY}>
        <SiteReveal>
          <div className="mx-auto max-w-[47.5rem]">
            <h2 className="site-h2 mb-8">{t("site.faq.title")}</h2>
            <div className="site-divider-y divide-y border-y">
              {faqs.map((f) => (
                <details key={f.q} className="group">
                  <summary className="focus-ring flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-4 text-base font-bold md:text-lg">
                    {f.q}
                    <ChevronDown
                      className="h-4 w-4 shrink-0 opacity-60 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="site-body pb-5">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </SiteReveal>
      </SiteSection>
    </SiteLayout>
  );
}
