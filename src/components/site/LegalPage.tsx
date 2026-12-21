import { Link } from "@tanstack/react-router";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { siteCard } from "@/components/site/siteStyles";
import type { LegalLanguageDoc } from "@/lib/site/legalContent";

/**
 * Public legal page: Arabic first, then English. Plain server-rendered content, no sign-in
 * and no data loading, so store reviewers and crawlers always get the full text.
 */
export function LegalPage({
  id,
  ar,
  en,
  deleteAccountLink = false,
}: {
  id: string;
  ar: LegalLanguageDoc;
  en: LegalLanguageDoc;
  /** The data-deletion page links on to the account deletion flow. */
  deleteAccountLink?: boolean;
}) {
  return (
    <SiteLayout>
      <SiteSection className="py-12 md:py-16">
        <nav aria-label={`${ar.title} / ${en.title}`} className="mb-8 flex flex-wrap gap-3">
          <a
            href={`#${id}-ar`}
            className="focus-ring inline-flex min-h-10 items-center rounded-full border border-[var(--site-line)] px-4 text-sm font-bold"
          >
            العربية
          </a>
          <a
            href={`#${id}-en`}
            className="focus-ring inline-flex min-h-10 items-center rounded-full border border-[var(--site-line)] px-4 text-sm font-bold"
          >
            English
          </a>
        </nav>
        <LegalLanguageSection
          id={`${id}-ar`}
          doc={ar}
          lang="ar"
          dir="rtl"
          deleteAccountLink={deleteAccountLink}
          deleteAccountLabel="حذف حسابي من الموقع"
        />
        <hr className="my-14 border-[var(--site-line)]" />
        <LegalLanguageSection
          id={`${id}-en`}
          doc={en}
          lang="en"
          dir="ltr"
          deleteAccountLink={deleteAccountLink}
          deleteAccountLabel="Delete my account on the website"
        />
      </SiteSection>
    </SiteLayout>
  );
}

function LegalLanguageSection({
  id,
  doc,
  lang,
  dir,
  deleteAccountLink,
  deleteAccountLabel,
}: {
  id: string;
  doc: LegalLanguageDoc;
  lang: "ar" | "en";
  dir: "rtl" | "ltr";
  deleteAccountLink: boolean;
  deleteAccountLabel: string;
}) {
  const Heading = lang === "ar" ? "h1" : "h2";
  return (
    <article id={id} lang={lang} dir={dir} className="max-w-3xl scroll-mt-24">
      <Heading className="site-h1">{doc.title}</Heading>
      <p className="site-body mt-4">{doc.lead}</p>
      <p className="site-small mt-3 font-bold">
        {doc.updatedLabel}: <span>{doc.updated}</span>
      </p>
      <div className="mt-8 space-y-5">
        {doc.sections.map((section) => (
          <section key={section.heading} className={`p-6 md:p-7 ${siteCard}`}>
            <h2 className="text-pro-18 font-extrabold md:text-pro-20">{section.heading}</h2>
            {section.paragraphs?.map((text) => (
              <p key={text} className="site-body mt-3">
                {text}
              </p>
            ))}
            {section.items?.length ? (
              <ul className="site-body mt-3 list-disc space-y-2 ps-5">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>
      {deleteAccountLink ? (
        <Link
          to="/account/delete"
          className="focus-ring mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-brand px-8 text-pro-16 font-extrabold text-brand-foreground"
        >
          {deleteAccountLabel}
        </Link>
      ) : null}
    </article>
  );
}
