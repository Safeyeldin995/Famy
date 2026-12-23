import { readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MessageCircle, Phone } from "lucide-react";
import { SiteLayout, SitePageHero, SiteSection } from "@/components/site/SiteLayout";
import { siteSectionY } from "@/components/site/siteStyles";
import { v5Card } from "@/lib/web/v5Classes";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { useSupportContact } from "@/lib/db/queries";

export const Route = createFileRoute("/contact")({
  head: ({ matches }) =>
    siteHead(
      "/contact",
      {
        ar: {
          title: "تواصل مع فامي | المساعدة والدعم",
          description:
            "تحتاج مساعدة في فامي؟ تواصل مع فريق الدعم عبر وسائل الاتصال المتاحة على الموقع",
        },
        en: {
          title: "Contact Famy | Help and support",
          description:
            "Need help with Famy? Find the support contact options currently available on the site",
        },
      },
      siteLanguage(matches),
    ),
  component: Contact,
});

const digits = (v: string) => v.replace(/[^\d+]/g, "");

function Contact() {
  const { t } = useTranslation();
  const contact = useSupportContact();
  const phone = contact.data?.phone ? digits(contact.data.phone) : null;
  const whatsapp = contact.data?.whatsapp ? digits(contact.data.whatsapp).replace("+", "") : null;

  return (
    <SiteLayout>
      <SiteSection className={siteSectionY}>
        <SitePageHero title={t("site.contact.title")} lead={t("site.contact.lead")} />
      </SiteSection>
      <SiteSection className="pb-20">
        {contact.isLoading ? (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="h-32 animate-pulse rounded-3xl bg-surface-2" />
            <div className="h-32 animate-pulse rounded-3xl bg-surface-2" />
          </div>
        ) : readFailed(contact) ? (
          <QueryError onRetry={() => void contact.refetch()} />
        ) : !phone && !whatsapp ? (
          <p className="rounded-3xl bg-surface-2 p-6 text-pro-16 text-muted-foreground">
            {t("site.contact.unavailable")}
          </p>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {whatsapp ? (
              <ContactCard
                href={`https://wa.me/${whatsapp}`}
                icon={<MessageCircle className="h-6 w-6" aria-hidden="true" />}
                title={t("site.contact.whatsapp")}
                value={`+${whatsapp}`}
              />
            ) : null}
            {phone ? (
              <ContactCard
                href={`tel:${phone}`}
                icon={<Phone className="h-6 w-6" aria-hidden="true" />}
                title={t("site.contact.call")}
                value={phone}
              />
            ) : null}
          </div>
        )}
      </SiteSection>
    </SiteLayout>
  );
}

function ContactCard({
  href,
  icon,
  title,
  value,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  value: string;
}) {
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noreferrer"
      className={`focus-ring flex items-center gap-5 p-6 transition-opacity hover:opacity-95 ${v5Card}`}
    >
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand-text">
        {icon}
      </span>
      <span>
        <span className="block text-pro-18 font-extrabold">{title}</span>
        <span className="mt-1 block text-pro-16 font-bold text-muted-foreground" dir="ltr">
          {value}
        </span>
      </span>
    </a>
  );
}
