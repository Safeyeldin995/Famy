import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import i18n, { loadLanguageResources } from "@/lib/i18n";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("locale chunks (#725)", () => {
  it("does not import the locale files statically from the shared i18n module", () => {
    const source = read("src/lib/i18n/index.ts");
    expect(source).not.toMatch(/^import \w+ from "\.\/locales\/(en|ar)"/m);
    expect(source).toContain('import("./locales/en")');
    expect(source).toContain('import("./locales/ar")');
  });

  it("registers both languages on the server before rendering", () => {
    // An explicit call: package.json has "sideEffects": false, so a bare import would be dropped.
    const server = read("src/server.ts");
    expect(server).toContain('import { registerAllLanguages } from "./lib/i18n/serverResources";');
    expect(server).toMatch(/^registerAllLanguages\(\);$/m);
  });

  it("loads the rendered language before hydrating in the browser", () => {
    const client = read("src/client.tsx");
    // hydrate() only runs once the rendered language's chunk has settled.
    expect(client).toMatch(/loadLanguageResources\(rendered\)[\s\S]*\.finally\(\(\) => \{\s*hydrate\(\);/);
  });

  it("serves real strings once loaded (test setup registers both)", async () => {
    await loadLanguageResources("ar");
    await loadLanguageResources("en");
    expect(i18n.hasResourceBundle("ar", "translation")).toBe(true);
    expect(i18n.getFixedT("en")("common.backHome")).not.toBe("common.backHome");
    expect(i18n.getFixedT("ar")("common.backHome")).not.toBe("common.backHome");
  });
});
