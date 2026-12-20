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

      it("is bilingual, Arabic first, with the confirmation link", () => {
        expect(existsSync(resolve(root, path))).toBe(true);
        const html = readFileSync(resolve(root, path), "utf8");
        expect(html).toContain("{{ .ConfirmationURL }}");
        const ar = html.indexOf('dir="rtl" lang="ar"');
        const en = html.indexOf('dir="ltr" lang="en"');
        expect(ar).toBeGreaterThan(-1);
        expect(en).toBeGreaterThan(ar);
        expect(html).toContain("#f10e72");
        expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      });
    });
  }

  it("the change-email template shows both addresses", () => {
    const html = readFileSync(resolve(root, "supabase/templates/change-email.html"), "utf8");
    expect(html).toContain("{{ .Email }}");
    expect(html).toContain("{{ .NewEmail }}");
  });
});
