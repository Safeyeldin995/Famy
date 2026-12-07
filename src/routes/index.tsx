import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  Baby,
  CalendarCheck,
  Camera,
  ChevronDown,
  GraduationCap,
  Headphones,
  MapPin,
  MousePointerClick,
  ShieldCheck,
  Video,
  Wallet,
  HeartHandshake,
} from "lucide-react";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { StoreBadges } from "@/components/site/StoreBadges";
import { useServiceAreas } from "@/components/site/useServiceAreas";
import { LandingDownloadVisual, LandingHeroVisual } from "@/components/site/LandingVisuals";
import { SiteReveal } from "@/components/site/SiteReveal";
import {
  siteCardRadius,
  siteDoorCta,
  sitePageTitle,
  siteSectionLead,
  siteSectionTitle,
  siteSectionY,
} from "@/components/site/siteStyles";
import { siteHead, siteLanguage, siteStructuredData } from "@/lib/site/seo";
import { LessonIllustration } from "@/components/lessons/LessonIllustration";
import { useCategories } from "@/lib/db/queries";
import { landingDoorKeys } from "@/lib/catalog/homeCategories";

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

function serviceGridClass(count: number): string {
  if (count <= 3) return "lg:grid-cols-3";
  if (count === 4) return "lg:grid-cols-4";
  if (count === 5) return "lg:grid-cols-5";
  return "lg:grid-cols-3";
}

function Landing() {
  const { t } = useTranslation();
  const areas = useServiceAreas();
  const faqs = t("helpC.faqs", { returnObjects: true }) as { q: string; a: string }[];
  const categoriesQ = useCategories();

  const iconInner = "h-8 w-8";
  const iconBox = "grid h-14 w-14 shrink-0 place-items-center rounded-2xl";
  const doors = [
    {
      key: "tutoring",
      title: t("home.doors.tutorTitle"),
      body: t("home.doors.tutorBody"),
      compactArt: (
        <span className={`${iconBox} bg-lavender/15 text-lavender`}>
          <GraduationCap className={iconInner} aria-hidden="true" />
        </span>
      ),
      heroArt: <GraduationCap className="h-7 w-7 text-lavender" aria-hidden="true" />,
      online: true,
    },
    {
      key: "quran",
      title: t("home.doors.quranTitle"),
      body: t("home.doors.quranBody"),
      compactArt: (
        <span className={`${iconBox} overflow-hidden`}>
          <LessonIllustration serviceSlug="quran-lessons" className="h-14 w-14" />
        </span>
      ),
      heroArt: <LessonIllustration serviceSlug="quran-lessons" className="h-10 w-10" />,
      online: true,
    },
    {
      key: "music",
      title: t("home.doors.musicTitle"),
      body: t("home.doors.musicBody"),
      compactArt: (
        <span className={`${iconBox} overflow-hidden`}>
          <LessonIllustration serviceSlug="music-lessons" className="h-14 w-14" />
        </span>
      ),
      heroArt: <LessonIllustration serviceSlug="music-lessons" className="h-10 w-10" />,
      online: false,
    },
    {
      key: "languages",
      title: t("home.doors.languagesTitle"),
      body: t("home.doors.languagesBody"),
      compactArt: (
        <span className={`${iconBox} overflow-hidden`}>
          <LessonIllustration serviceSlug="language-learning" className="h-14 w-14" />
        </span>
      ),
      heroArt: <LessonIllustration serviceSlug="language-learning" className="h-10 w-10" />,
      online: true,
    },
    {
      key: "elderly-care",
      title: t("home.doors.elderCareTitle"),
      body: t("home.doors.elderCareBody"),
      compactArt: (
        <span className={`${iconBox} bg-mint/15 text-mint`}>
          <HeartHandshake className={iconInner} aria-hidden="true" />
        </span>
      ),
      heroArt: <HeartHandshake className="h-7 w-7 text-mint" aria-hidden="true" />,
      online: false,
    },
    {
      key: "babysitting",
      title: t("home.doors.babysitterTitle"),
      body: t("home.doors.babysitterBody"),
      compactArt: (
        <span className={`${iconBox} bg-brand/10 text-brand`}>
          <Baby className={iconInner} aria-hidden="true" />
        </span>
      ),
      heroArt: <Baby className="h-7 w-7 text-brand" aria-hidden="true" />,
      online: false,
    },
  ];
  const shownKeys = landingDoorKeys(categoriesQ.data?.map((c) => c.slug));
  const shownDoors = doors.filter((door) => shownKeys.includes(door.key as never));
  const heroTiles = shownDoors.slice(0, 5).map((d) => ({ label: d.title, icon: d.heroArt }));
  const mockLabels = shownDoors.map((d) => d.title);

  return (
    <SiteLayout>
      <div className="relative overflow-hidden bg-gradient-to-b from-brand/[0.07] via-white to-white">
        <SiteSection className={`grid items-center gap-8 ${siteSectionY} md:grid-cols-2 md:gap-12`}>
          <div className="space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-pro-12 font-bold text-brand shadow-sm ring-1 ring-brand/15">
              <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
              {t("site.hero.eyebrow")}
            </span>
            <h1 className={sitePageTitle}>{t("site.hero.title")}</h1>
            <p className="max-w-xl text-pro-16 leading-relaxed text-muted-foreground">
              {t("site.hero.body")}
            </p>
            <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
              <StoreBadges />
              <Link
                to="/online"
                className="focus-ring text-pro-14 font-bold text-brand underline-offset-4 hover:underline"
              >
                {t("site.hero.onlineLessons")}
              </Link>
            </div>
            {areas.length ? (
              <p className="text-pro-13 text-muted-foreground">
                <MapPin className="me-1 inline h-3.5 w-3.5 text-brand" aria-hidden="true" />
                {t("site.hero.areas")}{" "}
                <span className="font-semibold text-foreground">{areas.join(" · ")}</span>
              </p>
            ) : null}
          </div>
          <LandingHeroVisual tiles={heroTiles} />
        </SiteSection>
      </div>

      <SiteSection className={siteSectionY}>
        <SiteReveal>
          <SectionHeading title={t("site.services.title")} body={t("site.services.body")} />
          <div className={`mt-8 grid gap-4 sm:grid-cols-2 ${serviceGridClass(shownDoors.length)}`}>
            {shownDoors.map((door) => (
              <article
                key={door.key}
                data-testid={`landing-door-${door.key}`}
                className={`flex h-full flex-col gap-3 border border-border/60 bg-white p-4 shadow-sm ${siteCardRadius} md:p-5`}
              >
                <div className="flex gap-3 max-sm:items-start sm:flex-col sm:gap-3">
                  {door.compactArt}
                  <div className="min-w-0 flex-1">
                    <h3 className="text-pro-18 font-extrabold md:text-pro-20">{door.title}</h3>
                    <p className="mt-1 text-pro-13 leading-relaxed text-muted-foreground md:text-pro-14">
                      {door.body}
                    </p>
                  </div>
                </div>
                {door.online ? (
                  <Link to="/online" className={siteDoorCta}>
                    <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t("site.services.cardOnlineCta")}
                  </Link>
                ) : (
                  <a href="#download" className={siteDoorCta}>
                    {t("site.services.cardAppCta")}
                  </a>
                )}
              </article>
            ))}
          </div>
        </SiteReveal>
      </SiteSection>

      <div className="border-y border-brand/10 bg-brand/[0.05]">
        <SiteSection className={siteSectionY}>
          <SiteReveal>
            <h2 className={`${siteSectionTitle} text-center`}>{t("site.supervision.title")}</h2>
            <p className={`mx-auto mt-3 max-w-2xl text-center ${siteSectionLead}`}>
              {t("site.trust.lead")}
            </p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-stretch">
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
                <li
                  key={item.title}
                  className={`flex h-full gap-3 bg-white/80 p-4 shadow-sm md:gap-4 md:p-5 ${siteCardRadius}`}
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand md:h-11 md:w-11">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="text-pro-14 font-extrabold whitespace-nowrap md:text-pro-16">
                      {t(item.title)}
                    </h3>
                    <p className="mt-1 flex-1 text-pro-13 leading-relaxed text-muted-foreground">
                      {t(item.body)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </SiteReveal>
        </SiteSection>
      </div>

      <SiteSection className={siteSectionY}>
        <SiteReveal>
          <SectionHeading title={t("site.how.title")} />
          <ol className="relative mt-8 grid gap-6 md:grid-cols-3 md:gap-4">
            <div
              className="pointer-events-none absolute top-8 hidden h-0.5 bg-border md:block md:inset-x-[16.666%] md:w-2/3"
              aria-hidden="true"
            />
            {[
              { icon: MousePointerClick, title: "site.how.step1Title", body: "site.how.step1Body" },
              { icon: CalendarCheck, title: "site.how.step2Title", body: "site.how.step2Body" },
              { icon: ShieldCheck, title: "site.how.step3Title", body: "site.how.step3Body" },
            ].map((step, i) => (
              <li key={step.title} className="relative text-center md:px-2">
                <div className="mx-auto flex w-fit items-center gap-2">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-pro-14 font-extrabold text-brand-foreground shadow-sm">
                    {i + 1}
                  </span>
                  <step.icon className="h-5 w-5 text-brand" aria-hidden="true" />
                </div>
                <h3 className="mt-4 text-pro-16 font-extrabold md:text-pro-18">{t(step.title)}</h3>
                <p className="mt-2 text-pro-13 leading-relaxed text-muted-foreground md:text-pro-14">
                  {t(step.body)}
                </p>
              </li>
            ))}
          </ol>
        </SiteReveal>
      </SiteSection>

      <div id="download" className="scroll-mt-16 border-t border-border/50 bg-surface-2/50">
        <SiteSection className={`grid items-center gap-8 ${siteSectionY} md:grid-cols-2 md:gap-10`}>
          <SiteReveal className="space-y-4 md:order-1">
            <h2 className={siteSectionTitle}>{t("site.download.title")}</h2>
            <p className="max-w-lg text-pro-16 leading-relaxed text-muted-foreground">
              {t("site.download.body")}
            </p>
            <StoreBadges />
          </SiteReveal>
          <SiteReveal className="md:order-2">
            <LandingDownloadVisual serviceLabels={mockLabels} />
          </SiteReveal>
        </SiteSection>
      </div>

      <SiteSection className={`${siteSectionY} pb-12 md:pb-14`}>
        <SiteReveal>
          <SectionHeading title={t("site.faq.title")} />
          <div
            className={`mx-auto mt-6 max-w-3xl divide-y divide-border/70 border border-border/70 ${siteCardRadius}`}
          >
            {faqs.map((f) => (
              <details key={f.q} className="group px-4 md:px-5">
                <summary className="focus-ring flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 text-pro-14 font-extrabold md:text-pro-16">
                  {f.q}
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="pb-4 text-pro-13 leading-relaxed text-muted-foreground md:text-pro-14">
                  {f.a}
                </p>
              </details>
            ))}
          </div>
        </SiteReveal>
      </SiteSection>
    </SiteLayout>
  );
}

export function SectionHeading({ title, body }: { title: string; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <h2 className={siteSectionTitle}>{title}</h2>
      {body ? <p className={siteSectionLead}>{body}</p> : null}
    </div>
  );
}
