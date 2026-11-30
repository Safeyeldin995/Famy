import { describe, expect, it } from "vitest";
import { SITE_ORIGIN, siteHead, siteLanguage, siteStructuredData } from "../seo";

const copy = {
  ar: { title: "فامي | اختبار", description: "وصف الصفحة" },
  en: { title: "Famy | Test", description: "Page description" },
};

describe("public site SEO", () => {
  it("uses the root SSR language, not global i18n state", () => {
    expect(siteLanguage([{ routeId: "__root__", loaderData: { language: "ar" } }])).toBe("ar");
    expect(siteLanguage([{ routeId: "__root__", loaderData: { language: "en" } }])).toBe("en");
  });

  it("sets a canonical and matching Arabic Open Graph and Twitter metadata", () => {
    const head = siteHead("/about", copy, "ar");
    expect(head.links).toContainEqual({ rel: "canonical", href: `${SITE_ORIGIN}/about` });
    expect(head.meta).toContainEqual({ property: "og:url", content: `${SITE_ORIGIN}/about` });
    expect(head.meta).toContainEqual({ property: "og:locale", content: "ar_EG" });
    expect(head.meta).toContainEqual({ name: "twitter:title", content: copy.ar.title });
  });

  it("makes English indexable at ?lang=en with hreflang alternates and a large share image (#730)", () => {
    const en = siteHead("/about", copy, "en");
    expect(en.links).toContainEqual({ rel: "canonical", href: `${SITE_ORIGIN}/about?lang=en` });
    for (const head of [en, siteHead("/about", copy, "ar")]) {
      expect(head.links).toContainEqual({ rel: "alternate", hrefLang: "ar", href: `${SITE_ORIGIN}/about` });
      expect(head.links).toContainEqual({
        rel: "alternate",
        hrefLang: "en",
        href: `${SITE_ORIGIN}/about?lang=en`,
      });
      expect(head.links).toContainEqual({
        rel: "alternate",
        hrefLang: "x-default",
        href: `${SITE_ORIGIN}/about`,
      });
      expect(head.meta).toContainEqual({ property: "og:image", content: `${SITE_ORIGIN}/og-image.jpg` });
      expect(head.meta).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
    }
  });

  it("does not advertise language alternates for noindex pages", () => {
    const head = siteHead("/online/login", copy, "ar", { robots: "noindex, nofollow" });
    expect(head.links.filter((link) => link.rel === "alternate")).toEqual([]);
  });

  it("structured data contains only the real organization and website", () => {
    expect(siteStructuredData["@graph"].map((item) => item["@type"])).toEqual([
      "Organization",
      "WebSite",
    ]);
    expect(siteStructuredData["@graph"][0]).toMatchObject({ name: "Famy", url: SITE_ORIGIN });
    expect(JSON.stringify(siteStructuredData)).not.toMatch(/aggregateRating|telephone|address/);
  });
});
