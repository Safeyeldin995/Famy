import wordmark from "@/assets/famy-wordmark.png";
import { CANONICAL_SITE_ORIGIN } from "./publicOrigin";

export const SITE_ORIGIN = CANONICAL_SITE_ORIGIN;

/** 1200×630 share image (public/og-image.jpg, cut from the landing illustration). */
export const SITE_SHARE_IMAGE = `${SITE_ORIGIN}/og-image.jpg`;

/** English is served on the same paths with `?lang=en`; Arabic is the default. */
export function localizedUrl(url: string, language: Language): string {
  if (language === "ar") return url;
  const next = new URL(url);
  next.searchParams.set("lang", "en");
  return next.href;
}

type Language = "ar" | "en";
type Copy = Record<Language, { title: string; description: string }>;

export function siteLanguage(
  matches: ReadonlyArray<{ routeId: string; loaderData?: unknown }>,
): Language {
  const rootData = matches.find((match) => match.routeId === "__root__")?.loaderData;
  return (rootData as { language?: string } | undefined)?.language === "ar" ? "ar" : "en";
}

type HeadOptions = {
  robots?: string;
};

export function siteHead(path: string, copy: Copy, language: Language, options?: HeadOptions) {
  const { title, description } = copy[language];
  const arUrl = new URL(path, SITE_ORIGIN).href;
  const url = localizedUrl(arUrl, language);
  const indexable = !options?.robots?.includes("noindex");

  return {
    meta: [
      { title },
      { name: "description", content: description },
      ...(options?.robots ? [{ name: "robots", content: options.robots }] : []),
      { property: "og:type", content: "website" },
      { property: "og:url", content: url },
      { property: "og:site_name", content: "Famy" },
      { property: "og:locale", content: language === "ar" ? "ar_EG" : "en_EG" },
      { property: "og:locale:alternate", content: language === "ar" ? "en_EG" : "ar_EG" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:image", content: SITE_SHARE_IMAGE },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: SITE_SHARE_IMAGE },
    ],
    links: [
      { rel: "canonical", href: url },
      // Each language version names the other, so search engines index both.
      ...(indexable
        ? [
            { rel: "alternate", hrefLang: "ar", href: arUrl },
            { rel: "alternate", hrefLang: "en", href: localizedUrl(arUrl, "en") },
            { rel: "alternate", hrefLang: "x-default", href: arUrl },
          ]
        : []),
    ],
  };
}

export function siteHeadPrivate(path: string, copy: Copy, language: Language) {
  return siteHead(path, copy, language, { robots: "noindex, nofollow" });
}

export const siteStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_ORIGIN}/#organization`,
      name: "Famy",
      url: SITE_ORIGIN,
      logo: new URL(wordmark, SITE_ORIGIN).href,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_ORIGIN}/#website`,
      name: "Famy",
      url: SITE_ORIGIN,
      publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    },
  ],
};
