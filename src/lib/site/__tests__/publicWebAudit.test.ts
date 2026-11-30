import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_STATIC_SITEMAP_PATHS } from "../publicPaths";
import { SITE_ORIGIN } from "../seo";

const publicDir = resolve(import.meta.dirname, "../../../../public");
const sitemap = readFileSync(resolve(publicDir, "sitemap.xml"), "utf8");
const robots = readFileSync(resolve(publicDir, "robots.txt"), "utf8");

function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
}

describe("public website crawl files", () => {
  it("lists only allowlisted static pages in sitemap.xml", () => {
    const paths = [...new Set(sitemapLocs(sitemap))];
    expect(paths).toEqual([...PUBLIC_STATIC_SITEMAP_PATHS]);
    for (const path of paths) {
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}${path}</loc>`);
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}${path}?lang=en</loc>`);
      expect(sitemap).toContain(
        `<xhtml:link rel="alternate" hreflang="en" href="${SITE_ORIGIN}${path}?lang=en"/>`,
      );
    }
  });

  it("does not list gated /join in sitemap.xml", () => {
    expect(sitemap).not.toContain("/join");
  });

  it("allows each sitemap path in robots.txt", () => {
    for (const path of PUBLIC_STATIC_SITEMAP_PATHS) {
      const suffix = path === "/" ? "/$" : `${path}$`;
      expect(robots).toContain(`Allow: ${suffix}`);
      expect(robots).toContain(`Allow: ${path === "/" ? "/" : path}?lang=en$`);
    }
  });

  it("disallows app and admin paths in robots.txt", () => {
    for (const rule of ["Disallow: /app", "Disallow: /admin", "Disallow: /login"]) {
      expect(robots).toContain(rule);
    }
  });
});
