import { GeneralProblemForm } from "@/components/support/GeneralProblemForm";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ChevronDown, MessageCircle, Phone } from "lucide-react";
import { SiteLayout, SitePageHero, SiteSection } from "@/components/site/SiteLayout";
import { siteBody, siteContainer, sitePanel, siteSectionY } from "@/components/site/siteStyles";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { useSupportContact } from "@/lib/db/queries";

export const Route = createFileRoute("/help")({
  head: ({ matches }) =>
    siteHead(
      "/help",
      {
        ar: {
          title: "المساعدة | فامي",
          description: "إجابات الأسئلة الشائعة عن فامي، وطرق التواصل مع فريق الدعم",
        },
        en: {
          title: "Help | Famy",
          description: "Answers to common questions about Famy and ways to reach our support team",
        },
      },
      siteLanguage(matches),
    ),
  component: Help,
});

const digits = (v: string) => v.replace(/[^\d+]/g, "");

function Help() {
  const { t } = useTranslation();
  const faqsRaw = t("helpC.faqs", { returnObjects: true });
  const faqs = Array.isArray(faqsRaw) ? (faqsRaw as { q: string; a: string }[]) : [];
  const contact = useSupportContact();
  const whatsapp = contact.data?.whatsapp ? digits(contact.data.whatsapp).replace("+", "") : null;
  const phone = contact.data?.phone ? digits(contact.data.phone) : null;

  return (
    <SiteLayout>
      <SiteSection className={siteSectionY}>
        <SitePageHero title={t("helpC.title")} lead={t("helpC.heroBody")} />
        {whatsapp || phone ? (
          <div className="mt-8 flex flex-wrap gap-3">
            {whatsapp ? (
              <a
                href={`https://wa.me/${whatsapp}`}
                target="_blank"
                rel="noreferrer"
                className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-full bg-brand px-6 text-pro-16 font-extrabold text-brand-foreground"
              >
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                {t("helpC.whatsapp")}
              </a>
            ) : null}
            {phone ? (
              <a
                href={`tel:${phone}`}
                className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-full border border-[var(--site-line)] bg-white px-6 text-pro-16 font-extrabold"
              >
                <Phone className="h-5 w-5" aria-hidden="true" />
                <span dir="ltr">{phone}</span>
              </a>
            ) : null}
          </div>
        ) : null}
      </SiteSection>
      <SiteSection className="pb-16 md:pb-20">
        <h2 className="text-pro-22 font-extrabold md:text-pro-24">{t("helpC.faqsTitle")}</h2>
        <div
          className={`mt-6 max-w-3xl divide-y divide-[var(--site-line)] ${sitePanel} overflow-hidden`}
        >
          {faqs.map((f) => (
            <details key={f.q} className="group px-6">
              <summary className="focus-ring flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-pro-16 font-extrabold">
                {f.q}
                <ChevronDown
                  className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <p className="pb-5 text-pro-14 leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <div className="mt-8">
          <GeneralProblemForm />
        </div>
        <p className="mt-8 text-pro-14 text-muted-foreground">
          {t("helpC.moreHelp")}{" "}
          <Link to="/contact" className="focus-ring font-bold text-brand-text">
            {t("site.nav.contact")}
          </Link>
        </p>
      </SiteSection>
    </SiteLayout>
  );
}
