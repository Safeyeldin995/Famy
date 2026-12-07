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

describe("public landing page", () => {
  it("does not import onboarding photo assets", () => {
    expect(landingSource).not.toMatch(/@\/assets\/onboarding\//);
    expect(landingSource).not.toMatch(/<img\b/);
    expect(landingVisualsSource).not.toMatch(/<img\b/);
  });

  it("uses the approved hero headline copy", () => {
    expect(ar.site.hero.title).toBe("أشخاص تثق بهم، في بيتك أو أونلاين");
    expect(en.site.hero.title).toBe("People you trust, at home or online");
  });

  it("uses short one-line service card CTAs on the landing grid", () => {
    expect(ar.site.services.cardOnlineCta).toBe("احجز أونلاين");
    expect(ar.site.services.cardAppCta).toBe("حمل التطبيق");
    expect(landingSource).toContain("site.services.cardOnlineCta");
    expect(landingSource).toContain("site.services.cardAppCta");
  });
});
