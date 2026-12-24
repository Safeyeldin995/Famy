import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buttonVariants } from "../../src/components/ui/button";
import { cn } from "../../src/lib/utils";
import { EMAIL_COLORS } from "../../src/lib/email/emailLayout";
import { colors } from "../../mobile/src/ui/theme";

/**
 * Brand pink is #e60d6d everywhere (Product Owner, 23 Dec 2026). The earlier #f10e72 stays
 * only in the logo, the app icon and the splash, and in design history.
 */
const root = resolve(__dirname, "../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
const OLD_PINK =
  /f10e72|rgba?\(\s*241\s*,\s*14\s*,\s*114\b|rgba?\(\s*241\s+14\s+114\b/gi;

/** Where the old pink may stay, with how many times where the file also holds live colours. */
const ALLOWED: Array<[pattern: RegExp, why: string, count?: number]> = [
  [/^brand\/famy-[a-z-]+\.svg$/, "logo and app icon files"],
  [/^mobile\/app\.json$/, "Android icon and splash backgrounds", 2],
  [/^mobile\/store\/assets\.md$/, "describes the icon and splash files"],
  [/^src\/assets\/splash\/manifest\.json$/, "splash"],
  [/^src\/lib\/splash\/famySplashState\.ts$/, "splash"],
  [/^tools\/generate-splash-assets\.mjs$/, "makes the splash files"],
  [/^docs\/(design|qa)\//, "design history"],
  [/^qa\/__tests__\/brand-pink\.test\.ts$/, "this guard"],
];

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const over = (top: string, alpha: number, bottom: string) =>
  `#${rgb(top)
    .map((v, i) => Math.round(v * alpha + rgb(bottom)[i] * (1 - alpha)).toString(16).padStart(2, "0"))
    .join("")}`;
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** The first value of a custom property in a stylesheet (the light theme comes first). */
const token = (css: string, name: string) =>
  css.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "i"))![1].toLowerCase();

describe("brand pink", () => {
  it("has no old pink left outside the logo, icon, splash and design history", () => {
    const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.(tsx?|mjs|cjs|js|css|html|svg|json|md|toml|ya?ml|sql|xml|sh)$/.test(f));
    const left: string[] = [];
    for (const file of files) {
      let text: string;
      try {
        text = read(file);
      } catch {
        continue; // deleted in the working tree
      }
      const found = text.match(OLD_PINK)?.length ?? 0;
      if (!found) continue;
      const rule = ALLOWED.find(([pattern]) => pattern.test(file));
      if (!rule || (rule[2] !== undefined && found !== rule[2])) left.push(`${file}: ${found}`);
    }
    expect(left).toEqual([]);
    const app = JSON.parse(read("mobile/app.json")).expo;
    const plugin = (name: string) =>
      app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === name)[1];
    expect(app.android.adaptiveIcon.backgroundColor).toBe("#F10E72");
    expect(plugin("expo-splash-screen").backgroundColor).toBe("#F10E72");
    expect(plugin("expo-notifications").color.toLowerCase()).toBe("#e60d6d");
  });

  it("is the same pink on the website, in the app and in emails", () => {
    const pinks = [
      token(read("src/styles.css"), "--brand"),
      token(read("src/styles.css"), "--site-pink"),
      token(read("src/components/site/siteMarketing.css"), "--site-pink"),
      EMAIL_COLORS.brand,
      colors.brand.toLowerCase(),
    ];
    expect(new Set(pinks)).toEqual(new Set(["#e60d6d"]));
  });

  const styles = read("src/styles.css");
  const pink = token(styles, "--brand");
  const text = token(styles, "--brand-text");
  const admin = styles.match(/data-admin-shell\]\) \{[^}]*--brand: (#[0-9a-f]{6})/)![1];
  const white = "#ffffff";
  const cases: Array<[what: string, foreground: string, background: string, least?: number]> = [
    // White on the fill, resting, hovered and pressed.
    ["button", white, pink],
    ["button, pressed or hovered", white, token(styles, "--site-pink-dark")],
    ["admin button", white, admin],
    ["admin button, hovered (90% over white)", white, over(admin, 0.9, white)],
    // Pink text on white and on every pale pink it sits on.
    ["pink text on white", text, white],
    ["pink text on the tint", text, token(styles, "--site-pink-tint")],
    ...[0.05, 0.08, 0.1, 0.15].map(
      (a): [string, string, string] => [`pink text on brand at ${a * 100}%`, text, over(pink, a, white)],
    ),
    // Large headline numbers on the plum band, and icons on the tint: 3:1.
    ["large pink on plum", pink, token(styles, "--site-plum"), 3],
    ["pink icon on the tint", pink, token(styles, "--site-pink-tint"), 3],
    // App.
    ["app button", colors.brandForeground, colors.brand],
    ["app button, pressed", colors.brandForeground, colors.brandPressed],
    ["app button, disabled", colors.muted, colors.disabledFill],
    ["app pink text", colors.brandText, colors.surface],
    ["app pink text on the soft fill", colors.brandText, colors.surface2],
    ["app pink text on the tint", colors.brandText, colors.brandTint],
    ["app white title at the light end of the band (large, bold)", colors.brandForeground, colors.brandGradientEnd, 3],
    // Emails.
    ["email button", EMAIL_COLORS.brandForeground, EMAIL_COLORS.brand],
    ["email status pill", EMAIL_COLORS.brandDark, EMAIL_COLORS.brandTint],
    ["email link on the card", EMAIL_COLORS.brandDark, EMAIL_COLORS.card],
    ["email link on the page", EMAIL_COLORS.brandDark, EMAIL_COLORS.page],
  ];
  it.each(cases)("%s is readable", (_what, foreground, background, least = 4.5) => {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(least);
  });

  it("no small pink link in an email uses the fill pink", () => {
    for (const file of ["confirm-signup", "reset-password", "magic-link", "change-email"]) {
      const html = read(`supabase/templates/${file}.html`);
      const links = [...html.matchAll(/<a [^>]*style="([^"]*)"/g)].map((m) => m[1]);
      expect(links.filter((style) => /(^|;)color:#(e60d6d|f10e72)/i.test(style))).toEqual([]);
    }
    for (const file of ["emailLayout.ts", "parentGuardianEmail.server.ts"]) {
      expect(read(`src/lib/email/${file}`)).not.toMatch(/`color:\$\{c\.brand\};/);
    }
  });

  it("pink page headers have no light glow behind their white text", () => {
    for (const file of ["CustomerPageHero", "ProviderPageHero"]) {
      expect(read(`src/components/famio/${file}.tsx`)).not.toMatch(/bg-white\/\d+ blur|text-white\/\d+/);
    }
  });

  it("no filled button or badge fades towards white on hover or press (white text would fail)", () => {
    // brand, primary, coral and accent are all the brand pink. Up to 15% it is a pale tint
    // under pink text, computed above; the admin's deeper pink passes at 90%, also above.
    const faded = execFileSync(
      "git",
      ["grep", "-nohE", "(hover|active):bg-(brand|primary|coral|accent)/[0-9]+", "--", "src", ":!src/components/admin", ":!*__tests__*"],
      { cwd: root, encoding: "utf8" },
    )
      .split("\n")
      .filter((found) => found && Number(found.split("/")[1]) > 15);
    expect(faded).toEqual([]);
  });

  it("the shared button turns darker on hover, also with its own pink fill and in the admin", () => {
    const dark = "hover:bg-[var(--site-pink-dark)]";
    const classes = cn(buttonVariants(), "w-full rounded-2xl bg-brand font-extrabold").split(" ");
    expect(classes).toContain("bg-brand");
    expect(classes).not.toContain("bg-primary");
    expect(classes.filter((c) => c.startsWith("hover:bg-"))).toEqual([dark]);
    expect(contrast(white, token(styles, "--site-pink-dark"))).toBeGreaterThan(contrast(white, admin));
  });

  it("small text in the app is not faded or pink on pink", () => {
    const bubble = read("mobile/src/ui/chat/MessageBubble.tsx");
    expect(bubble).toContain("styles.time");
    expect(bubble).not.toMatch(/opacity/);
    // The count next to a label sits on the selected tab's pale pink.
    const tabs = read("mobile/src/ui/provider/v5.tsx");
    expect(tabs).toContain("option.badgeCount");
    expect(tabs).not.toMatch(/<Text[^>]*color: colors\.brand\b/);
  });
});
