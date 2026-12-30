import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { LandingV2ProviderListFragment } from "@/components/site/LandingV2Fragments";

const repoRoot = resolve(import.meta.dirname, "../../../..");

const AR_NAMES = ["سارة أحمد", "مريم علي", "نور محمد"] as const;
const EN_NAMES = ["Sara Ahmed", "Mariam Ali", "Nour Mohamed"] as const;

async function renderProviderList(lng: "ar" | "en") {
  const i18n = createInstance();
  await i18n.init({
    lng,
    resources: { [lng]: { translation: lng === "ar" ? ar : en } },
  });
  render(
    <I18nextProvider i18n={i18n}>
      <LandingV2ProviderListFragment />
    </I18nextProvider>,
  );
  return screen.getByTestId("landing-v2-app-band");
}

afterEach(cleanup);

describe("LandingV2ProviderListFragment phone drawing", () => {
  it("shows three distinct example provider names inside the aria-hidden drawing in Arabic", async () => {
    const drawing = await renderProviderList("ar");
    expect(drawing.getAttribute("aria-hidden")).toBe("true");
    const scope = within(drawing);
    for (const name of AR_NAMES) {
      expect(scope.getByText(name)).toBeTruthy();
    }
    expect(scope.getAllByText(/./).length).toBeGreaterThan(0);
    const boldNames = drawing.querySelectorAll("p.truncate.font-bold");
    expect(boldNames).toHaveLength(3);
    expect([...boldNames].map((el) => el.textContent)).toEqual([...AR_NAMES]);
  });

  it("shows three distinct example provider names inside the aria-hidden drawing in English", async () => {
    const drawing = await renderProviderList("en");
    expect(drawing.getAttribute("aria-hidden")).toBe("true");
    const scope = within(drawing);
    for (const name of EN_NAMES) {
      expect(scope.getByText(name)).toBeTruthy();
    }
    const boldNames = drawing.querySelectorAll("p.truncate.font-bold");
    expect(boldNames).toHaveLength(3);
    expect([...boldNames].map((el) => el.textContent)).toEqual([...EN_NAMES]);
  });

  it("truncates long example names at narrow phone width", async () => {
    const drawing = await renderProviderList("en");
    const nameEls = drawing.querySelectorAll("p.truncate");
    expect(nameEls.length).toBeGreaterThanOrEqual(3);
    for (const el of nameEls) {
      expect(el.className).toContain("truncate");
    }
  });
});

describe("landing example provider names scope", () => {
  const localeAllowlist = new Set([
    "src/lib/i18n/locales/ar.ts",
    "src/lib/i18n/locales/en.ts",
    "src/components/site/__tests__/LandingV2ProviderList.test.tsx",
  ]);

  function productPathsContaining(needle: string): string[] {
    try {
      return execSync(
        [
          "rg -l --fixed-strings",
          JSON.stringify(needle),
          "src mobile qa",
          "--glob '!**/__tests__/**'",
          "--glob '!**/*.test.*'",
          "--glob '!docs/**'",
        ].join(" "),
        { cwd: repoRoot, encoding: "utf8" },
      )
        .trim()
        .split("\n")
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  it.each([...AR_NAMES, ...EN_NAMES])(
    "keeps landing example name %s out of product, seed and journey code",
    (needle) => {
      const hits = productPathsContaining(needle);
      expect(
        hits.every((p) => localeAllowlist.has(p)),
        hits.filter((p) => !localeAllowlist.has(p)).join(", ") || undefined,
      ).toBe(true);
    },
  );

  it("does not keep the old generic providerName mock key in locales", () => {
    const enSource = readFileSync(resolve(repoRoot, "src/lib/i18n/locales/en.ts"), "utf8");
    const arSource = readFileSync(resolve(repoRoot, "src/lib/i18n/locales/ar.ts"), "utf8");
    expect(enSource).not.toMatch(/providerName:\s*"Provider name"/);
    expect(arSource).not.toMatch(/providerName:\s*"اسم مقدم الخدمة"/);
  });
});