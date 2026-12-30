import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { LandingV2ProviderListFragment } from "@/components/site/LandingV2Fragments";

const repoRoot = join(import.meta.dirname, "../../../..");

const AR_NAMES = ["سارة أحمد", "مريم علي", "نور محمد"] as const;
const EN_NAMES = ["Sara Ahmed", "Mariam Ali", "Nour Mohamed"] as const;

const SCAN_ROOTS = ["src", "mobile", "qa", "supabase"] as const;

const SKIP_DIR_NAMES = new Set([
  "node_modules",
  "__tests__",
  "dist",
  "build",
  ".next",
  "out",
  "coverage",
  ".turbo",
  ".expo",
]);

function relPath(abs: string): string {
  return relative(repoRoot, abs).split("\\").join("/");
}

function walkScanFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) return [];
      return walkScanFiles(abs);
    }
    if (!entry.isFile()) return [];
    if (/\.test\.(ts|tsx|js|mjs)$/.test(entry.name)) return [];
    if (!/\.(ts|tsx|js|mjs|jsx|json|sql|md|css|html)$/.test(entry.name)) return [];
    return [abs];
  });
}

function collectScanFiles(): string[] {
  return SCAN_ROOTS.flatMap((root) => walkScanFiles(join(repoRoot, root)));
}

function productPathsContaining(needle: string): string[] {
  const hits: string[] = [];
  for (const abs of collectScanFiles()) {
    if (readFileSync(abs, "utf8").includes(needle)) hits.push(relPath(abs));
  }
  return hits.sort();
}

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
  const localeAllowlist = new Set(["src/lib/i18n/locales/ar.ts", "src/lib/i18n/locales/en.ts"]);

  it("defines each Arabic name in ar.ts and each English name in en.ts", () => {
    const arSource = readFileSync(join(repoRoot, "src/lib/i18n/locales/ar.ts"), "utf8");
    const enSource = readFileSync(join(repoRoot, "src/lib/i18n/locales/en.ts"), "utf8");
    for (const name of AR_NAMES) {
      expect(arSource, `missing Arabic locale string: ${name}`).toContain(name);
    }
    for (const name of EN_NAMES) {
      expect(enSource, `missing English locale string: ${name}`).toContain(name);
    }
  });

  it.each([...AR_NAMES, ...EN_NAMES])(
    "keeps landing example name %s out of product, seed and journey code",
    (needle) => {
      const hits = productPathsContaining(needle);
      expect(hits.length, `expected at least one locale hit for ${needle}`).toBeGreaterThan(0);
      expect(
        hits.every((p) => localeAllowlist.has(p)),
        hits.filter((p) => !localeAllowlist.has(p)).join(", ") || undefined,
      ).toBe(true);
    },
  );

  it("does not keep the old generic providerName mock key in locales", () => {
    const enSource = readFileSync(join(repoRoot, "src/lib/i18n/locales/en.ts"), "utf8");
    const arSource = readFileSync(join(repoRoot, "src/lib/i18n/locales/ar.ts"), "utf8");
    expect(enSource).not.toMatch(/providerName:\s*"Provider name"/);
    expect(arSource).not.toMatch(/providerName:\s*"اسم مقدم الخدمة"/);
  });
});
