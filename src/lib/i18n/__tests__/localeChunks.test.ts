import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import i18n, { loadLanguageResources } from "@/lib/i18n";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("locale chunks (#725)", () => {
  it("ships Arabic with the app and loads English as its own chunk", () => {
    const source = read("src/lib/i18n/index.ts");
    expect(source).toMatch(/^import ar from "\.\/locales\/ar";$/m);
    expect(source).not.toMatch(/^import en from "\.\/locales\/en"/m);
    expect(source).toContain('import("./locales/en")');
  });

  it("registers both languages on the server before rendering", () => {
    // An explicit call: package.json has "sideEffects": false, so a bare import would be dropped.
    const server = read("src/server.ts");
    expect(server).toContain('import { registerAllLanguages } from "./lib/i18n/serverResources";');
    expect(server).toMatch(/^registerAllLanguages\(\);$/m);
  });

  it("hydrates Arabic pages at once and English pages after their chunk loads", () => {
    const client = read("src/client.tsx");
    expect(client).toMatch(/if \(rendered === "ar"\) \{\s*hydrate\(\);/);
    expect(client).toMatch(/loadLanguageResources\(rendered\)[\s\S]*\.finally\(hydrate\)/);
  });

  it("serves real strings in both languages", async () => {
    await loadLanguageResources("ar");
    await loadLanguageResources("en");
    expect(i18n.getFixedT("en")("common.backHome")).not.toBe("common.backHome");
    expect(i18n.getFixedT("ar")("common.backHome")).not.toBe("common.backHome");
  });
});
