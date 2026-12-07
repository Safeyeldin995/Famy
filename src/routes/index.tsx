import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import {
  Baby,
  BookOpen,
  CalendarCheck,
  Camera,
  ChevronDown,
  GraduationCap,
  Headphones,
  Languages,
  MapPin,
  MousePointerClick,
  Music,
  ShieldCheck,
  Video,
  Wallet,
  HeartHandshake,
} from "lucide-react";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { StoreBadges } from "@/components/site/StoreBadges";
import { useServiceAreas } from "@/components/site/useServiceAreas";
import { LandingPhoneMock, LandingServiceIcon } from "@/components/site/LandingVisuals";
import { SiteReveal } from "@/components/site/SiteReveal";
import {
  siteBentoCellClass,
  siteBody,
  siteContainer,
  siteDoorCta,
  siteHeroTitle,
  sitePanel,
  siteSectionTitle,
  siteSectionY,
} from "@/components/site/siteStyles";
import { siteHead, siteLanguage, siteStructuredData } from "@/lib/site/seo";
import { useCategories } from "@/lib/db/queries";
import { landingDoorKeys, type HomeDoorId } from "@/lib/catalog/homeCategories";

const BENTO_LARGE = new Set<HomeDoorId>(["babysitting", "quran"]);

export const Route = createFileRoute("/")({
  head: ({ matches }) => {
    const seo = siteHead(
      "/",
      {
        ar: {
          title:
            "فامي | جليسات أطفال ومحفظون للقرآن ومدرسون للموسيقى في المنزل وللغات أونلاين في مصر",
          description:
            "تربط فامي العائلات بجليسات أطفال ومحفظي قرآن ومدرسي لغات أونلاين ودروس موسيقى في المنزل، نزل التطبيق واحجز بأمان",
        },
        en: {
          title: "Famy | Babysitters, Quran, in-home music and online languages in Egypt",
          description:
            "Famy connects families with trusted babysitters, Quran and language tutors online, and in-home music teachers in Egypt. Get the app to book safely.",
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

type DoorDef = {
  key: HomeDoorId;
  title: string;
  body: string;
  icon: LucideIcon;
  online: boolean;
};

function Landing() {
  const { t } = useTranslation();
  const areas = useServiceAreas();
  const faqs = t("helpC.faqs", { returnObjects: true }) as { q: string; a: string }[];
  const categoriesQ = useCategories();

  const doors: DoorDef[] = [
    {
      key: "tutoring",
      title: t("home.doors.tutorTitle"),
      body: t("home.doors.tutorBody"),
      icon: GraduationCap,
      online: true,
    },
    {
      key: "quran",
      title: t("home.doors.quranTitle"),
      body: t("home.doors.quranBody"),
      icon: BookOpen,
      online: true,
    },
    {
      key: "music",
      title: t("home.doors.musicTitle"),
      body: t("home.doors.musicBody"),
      icon: Music,
      online: false,
    },
    {
      key: "languages",
      title: t("home.doors.languagesTitle"),
      body: t("home.doors.languagesBody"),
      icon: Languages,
      online: true,
    },
    {
      key: "elderly-care",
      title: t("home.doors.elderCareTitle"),
      body: t("home.doors.elderCareBody"),
      icon: HeartHandshake,
      online: false,
    },
    {
      key: "babysitting",
      title: t("home.doors.babysitterTitle"),
      body: t("home.doors.babysitterBody"),
      icon: Baby,
      online: false,
    },
  ];

  const shownKeys = landingDoorKeys(categoriesQ.data?.map((c) => c.slug));
  const bentoOrder: HomeDoorId[] = [
    "babysitting",
    "quran",
    "elderly-care",
    "languages",
    "music",
    "tutoring",
  ];
  const shownDoors = doors
    .filter((door) => shownKeys.includes(door.key))
    .sort((a, b) => bentoOrder.indexOf(a.key) - bentoOrder.indexOf(b.key));
  const mockLabels = shownDoors.map((d) => d.title);
  const bentoReady = shownDoors.length === 5 && !shownKeys.includes("tutoring");

  const doorCta = (online: boolean) =>
    online ? (
      <Link to="/online" className={siteDoorCta}>
        {t("site.services.cardOnlineCta")}
      </Link>
    ) : (
      <a href="#download" className={siteDoorCta}>
        {t("site.services.cardAppCta")}
      </a>
    );

  return (
    <SiteLayout>
      {/* Hero */}
      <SiteSection className="pt-8 pb-2 text-center md:pt-12 md:pb-4">
        <h1 className={`mx-auto max-w-4xl ${siteHeroTitle}`}>{t("site.hero.title")}</h1>
        <p className={`mx-auto mt-5 max-w-2xl ${siteBody}`}>{t("site.hero.body")}</p>
        <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row sm:flex-wrap">
          <StoreBadges />
          <Link
            to="/online"
            className="focus-ring text-pro-15 font-bold text-brand underline-offset-4 hover:underline"
          >
            {t("site.hero.onlineLessons")}
          </Link>
        </div>
        {areas.length ? (
          <p className="mt-6 text-pro-13 text-muted-foreground">
            <MapPin className="me-1 inline h-3.5 w-3.5 text-brand" aria-hidden="true" />
            {t("site.hero.areas")}{" "}
            <span className="font-semibold text-foreground">{areas.join(" · ")}</span>
          </p>
        ) : null}

        <div
          className="mx-auto mt-8 flex w-full max-w-5xl gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] md:mt-10 md:grid md:grid-cols-5 md:gap-3 md:overflow-visible [&::-webkit-scrollbar]:hidden"
          data-testid="landing-hero-bento-strip"
        >
          {shownDoors.slice(0, 5).map((door) => (
            <a
              key={door.key}
              href={`#service-${door.key}`}
              className={`focus-ring flex min-w-[7.5rem] flex-1 flex-col items-center gap-2 ${siteContainer} ${sitePanel} px-3 py-4 transition-transform hover:-translate-y-0.5 md:min-w-0`}
            >
              <LandingServiceIcon icon={door.icon} />
              <span className="text-pro-12 font-extrabold leading-tight text-foreground md:text-pro-14">
                {door.title}
              </span>
            </a>
          ))}
        </div>
      </SiteSection>

      {/* Services bento */}
      <SiteSection id="services" className="pt-6 pb-14 md:pt-8 md:pb-20">
        <SiteReveal>
          <h2 className={`text-center ${siteSectionTitle}`}>{t("site.services.title")}</h2>
          <p className={`mx-auto mt-4 max-w-2xl text-center ${siteBody}`}>
            {t("site.services.body")}
          </p>
          <div
            className={
              bentoReady
                ? "mt-10 grid grid-cols-1 gap-4 lg:grid-cols-6 lg:grid-rows-3"
                : "mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            }
          >
            {shownDoors.map((door) => {
              const size = BENTO_LARGE.has(door.key) ? "large" : "small";
              const bullets = t(`home.doors.landingBullets.${door.key}`, {
                returnObjects: true,
              }) as string[];
              const Watermark = door.icon;
              return (
                <article
                  key={door.key}
                  id={`service-${door.key}`}
                  data-testid={`landing-door-${door.key}`}
                  className={`scroll-mt-28 flex flex-col justify-start gap-4 p-5 max-lg:min-h-0 md:justify-between md:gap-5 md:p-7 ${siteContainer} ${sitePanel} ${
                    bentoReady ? siteBentoCellClass(door.key, size) : ""
                  }`}
                >
                  <div className="relative space-y-3 md:space-y-4">
                    <Watermark
                      className="pointer-events-none absolute -bottom-2 -end-0 h-24 w-24 text-brand/[0.07] md:-bottom-4 md:-end-2 md:h-32 md:w-32"
                      strokeWidth={1.25}
                      aria-hidden="true"
                    />
                    <LandingServiceIcon icon={door.icon} />
                    <div className="relative">
                      <h3 className="text-pro-18 font-extrabold md:text-pro-24">{door.title}</h3>
                      <p className={`mt-1.5 md:mt-2 ${siteBody}`}>{door.body}</p>
                      {Array.isArray(bullets) && bullets.length ? (
                        <ul className="mt-3 space-y-1.5 md:mt-4">
                          {bullets.map((line) => (
                            <li
                              key={line}
                              className="flex items-start gap-2 text-pro-13 font-semibold text-foreground md:text-pro-14"
                            >
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                              {line}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                  <div className="relative">{doorCta(door.online)}</div>
                </article>
              );
            })}
          </div>
        </SiteReveal>
      </SiteSection>

      {/* Trust — ink section */}
      <section className="bg-ink text-ink-foreground">
        <SiteSection className={siteSectionY}>
          <SiteReveal>
            <h2 className={`text-center text-ink-foreground ${siteSectionTitle}`}>
              {t("site.supervision.title")}
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-center text-[1.0625rem] leading-relaxed text-ink-foreground/75 md:text-[1.125rem]">
              {t("site.trust.lead")}
            </p>
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:gap-8">
              {[
                {
                  icon: ShieldCheck,
                  title: "site.trust.verifiedTitle",
                  body: "site.trust.verifiedBody",
                },
                { icon: Camera, title: "site.trust.cameraTitle", body: "site.supervision.body" },
                { icon: Wallet, title: "site.trust.paymentTitle", body: "site.trust.paymentBody" },
                {
                  icon: Headphones,
                  title: "site.trust.supportTitle",
                  body: "site.trust.supportBody",
                },
              ].map((item) => (
                <li key={item.title} className="flex gap-4 md:gap-5">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand/20 text-brand">
                    <item.icon className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-pro-16 font-extrabold whitespace-nowrap text-ink-foreground md:text-pro-18">
                      {t(item.title)}
                    </h3>
                    <p className="mt-2 text-pro-14 leading-relaxed text-ink-foreground/72 md:text-pro-15">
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
          <h2 className={`text-center ${siteSectionTitle}`}>{t("site.how.title")}</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {[
              {
                n: "01",
                icon: MousePointerClick,
                title: "site.how.step1Title",
                body: "site.how.step1Body",
              },
              {
                n: "02",
                icon: CalendarCheck,
                title: "site.how.step2Title",
                body: "site.how.step2Body",
              },
              {
                n: "03",
                icon: ShieldCheck,
                title: "site.how.step3Title",
                body: "site.how.step3Body",
              },
            ].map((step) => (
              <li key={step.n}>
                <p className="text-[3rem] font-extrabold leading-none text-brand/35 md:text-[3.5rem]">
                  {step.n}
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <step.icon className="h-5 w-5 text-brand" aria-hidden="true" />
                  <h3 className="text-pro-18 font-extrabold md:text-pro-20">{t(step.title)}</h3>
                </div>
                <p className={`mt-3 ${siteBody}`}>{t(step.body)}</p>
              </li>
            ))}
          </ol>
        </SiteReveal>
      </SiteSection>

      {/* App download */}
      <div id="download" className="scroll-mt-24 bg-brand/[0.08]">
        <SiteSection
          className={`grid items-center gap-10 ${siteSectionY} md:grid-cols-2 md:gap-14`}
        >
          <SiteReveal className="space-y-6 md:order-2">
            <h2 className={siteSectionTitle}>{t("site.download.title")}</h2>
            <p className={siteBody}>{t("site.download.body")}</p>
            <StoreBadges />
          </SiteReveal>
          <SiteReveal className="md:order-1">
            <LandingPhoneMock serviceLabels={mockLabels} />
          </SiteReveal>
        </SiteSection>
      </div>

      {/* FAQ */}
      <SiteSection className={siteSectionY}>
        <SiteReveal>
          <div className="md:grid md:grid-cols-2 md:gap-12 lg:gap-16">
            <div className="md:sticky md:top-28 md:self-start">
              <h2 className={siteSectionTitle}>{t("site.faq.title")}</h2>
              <p className={`mt-4 hidden md:block ${siteBody}`}>{t("site.faq.lead")}</p>
            </div>
            <div className={`mt-8 divide-y divide-border/60 md:mt-0 ${siteContainer} ${sitePanel}`}>
              {faqs.map((f) => (
                <details key={f.q} className="group px-5 md:px-6">
                  <summary className="focus-ring flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-4 text-pro-14 font-extrabold md:text-pro-16">
                    {f.q}
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className={`pb-5 ${siteBody}`}>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </SiteReveal>
      </SiteSection>

      {/* Final CTA */}
      <section className="border-t border-border/40 bg-surface-2/50">
        <SiteSection className={`${siteSectionY} text-center`}>
          <h2 className={`mx-auto max-w-3xl ${siteSectionTitle}`}>{t("site.finalCta.title")}</h2>
          <p className={`mx-auto mt-4 max-w-xl ${siteBody}`}>{t("site.finalCta.body")}</p>
          <div className="mt-8 flex justify-center">
            <StoreBadges />
          </div>
        </SiteSection>
      </section>
    </SiteLayout>
  );
}
