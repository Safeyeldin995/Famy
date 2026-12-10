import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const landingSource = readFileSync(resolve("src/routes/index.tsx"), "utf8");
const landingVisualsSource = readFileSync(
  resolve("src/components/site/LandingVisuals.tsx"),
  "utf8",
);
const layoutSource = readFileSync(resolve("src/components/site/SiteLayout.tsx"), "utf8");

describe("public landing page", () => {
  it("does not import onboarding photo assets", () => {
    expect(landingSource).not.toMatch(/@\/assets\/onboarding\//);
    expect(landingSource).not.toMatch(/<img\b/);
    expect(landingVisualsSource).not.toMatch(/<img\b/);
  });

  it("uses the approved hero headline copy", () => {
    expect(ar.site.hero.title).toBe("رعاية وتعليم لأسرتك، مع أشخاص نراجع هويتهم");
    expect(en.site.hero.title).toBe(
      "Care and learning for your family, from people we verify",
    );
    expect(landingSource).toContain("site.hero.title");
  });

  it("shows store badges in the app band only once a store link exists, else coming-soon copy", () => {
    expect(landingSource).toContain("site.download.storesSoon");
    expect(landingSource).toContain("hasStoreLinks(");
    // Only stores with a published link: never «قريبا» badge widgets.
    expect(landingSource).toContain("<StoreBadges availableOnly />");
    expect(layoutSource).not.toContain("StoreBadges");
    expect(landingSource).toMatch(/site\.hero\.startBooking/);
  });

  it("does not load marketing fonts from Google Fonts", () => {
    const marketingCss = readFileSync(
      resolve("src/components/site/siteMarketing.css"),
      "utf8",
    );
    expect(marketingCss).not.toContain("fonts.googleapis.com");
    expect(marketingCss).not.toMatch(/^@import/m);
  });

  it("uses self-hosted Noto Kufi Arabic on the marketing site", () => {
    const marketingCss = readFileSync(
      resolve("src/components/site/siteMarketing.css"),
      "utf8",
    );
    expect(marketingCss).toContain('"Noto Kufi Arabic"');
    const stylesCss = readFileSync(resolve("src/styles.css"), "utf8");
    expect(stylesCss).toContain("noto-kufi-arabic-400-arabic.woff2");
    expect(stylesCss).toContain("noto-kufi-arabic-700-arabic.woff2");
    expect(stylesCss).not.toContain("ibm-plex-sans-arabic");
  });
});