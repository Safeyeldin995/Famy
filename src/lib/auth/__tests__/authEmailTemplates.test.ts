import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../../../..");
const TEMPLATES = {
  confirmation: "confirm-signup.html",
  recovery: "reset-password.html",
  magic_link: "magic-link.html",
  email_change: "change-email.html",
} as const;

describe("auth email templates", () => {
  const toml = readFileSync(resolve(root, "supabase/config.toml"), "utf8");

  for (const [type, file] of Object.entries(TEMPLATES)) {
    describe(type, () => {
      const path = `supabase/templates/${file}`;

      it("is wired in config.toml", () => {
        expect(toml).toContain(`[auth.email.template.${type}]`);
        expect(toml).toContain(`content_path = "./${path}"`);
      });

      it("is bilingual, Arabic first, email-safe, with the confirmation link", () => {
        expect(existsSync(resolve(root, path))).toBe(true);
        const html = readFileSync(resolve(root, path), "utf8");
        expect(html).toContain("{{ .ConfirmationURL }}");
        const ar = html.indexOf('dir="rtl" lang="ar"');
        const en = html.indexOf('dir="ltr" lang="en"');
        expect(ar).toBeGreaterThan(-1);
        expect(en).toBeGreaterThan(ar);
        expect(html).toContain("#f10e72");
        // Only the live site (logo, footer link) and Google Fonts may be referenced.
        expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org|famyeg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)/);
        expect(html).toContain("https://famyeg.com/email/famy-wordmark.png");
        expect(html).toContain("fonts.googleapis.com/css2?family=Noto+Kufi+Arabic");
        expect(html).toContain("'Noto Kufi Arabic','Segoe UI',Tahoma,'Geeza Pro'");
        expect(html).toContain('alt="فامي"');
        expect(html).toContain('name="color-scheme"');
        expect(html).toContain("prefers-color-scheme:dark");
        expect(html).toContain("display:none");
        expect(html).not.toMatch(/<svg|data:image/i);
        // The confirmation URL must only appear inside an href, never as visible text.
        const visible = html.replace(/href="[^"]*"/g, 'href=""');
        expect(visible).not.toContain("{{ .ConfirmationURL }}");
        // The only stylesheet link is Google Fonts.
        for (const m of html.matchAll(/<link[^>]+href="([^"]+)"/g)) expect(m[1]).toMatch(/^https:\/\/fonts\.googleapis\.com\//);
      });
    });
  }

  it("the change-email template shows both addresses", () => {
    const html = readFileSync(resolve(root, "supabase/templates/change-email.html"), "utf8");
    expect(html).toContain("{{ .Email }}");
    expect(html).toContain("{{ .NewEmail }}");
  });
});
