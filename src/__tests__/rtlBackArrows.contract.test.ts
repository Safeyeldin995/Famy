import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "../..");
const styles = readFileSync(join(repoRoot, "src/styles.css"), "utf8");

const BACK_ICON_SOURCES = [
  "src/pages/otp.tsx",
  "src/pages/auth.forgot.tsx",
  "src/components/famio/SetupScreen.tsx",
  "src/components/provider/CredentialsEditor.tsx",
  "src/components/famio/LocationPicker.tsx",
  "src/components/famio/CustomerPageHeader.tsx",
  "src/routes/index.tsx",
] as const;

describe("RTL back arrows (#1063)", () => {
  it("does not mirror back icons from translated aria-label selectors in styles.css", () => {
    expect(styles).not.toMatch(/aria-label="Back"/);
    expect(styles).not.toMatch(/aria-label="رجوع"/);
    expect(styles).not.toMatch(/\[data-rtl-flip="true"\]/);
  });

  it.each(BACK_ICON_SOURCES)(
    "%s marks the back icon with rtl-flip and not rotate-180 utilities",
    (rel) => {
      const source = readFileSync(join(repoRoot, rel), "utf8");
      expect(source, `${rel} should use rtl-flip on back navigation icons`).toMatch(/rtl-flip/);
      expect(
        source,
        `${rel} must not combine rtl-flip with Tailwind rotate on back icons`,
      ).not.toMatch(/rtl:rotate-180|ltr:rotate-180/);
      expect(source, `${rel} must not use data-rtl-flip on back controls`).not.toMatch(
        /data-rtl-flip/,
      );
    },
  );
});
