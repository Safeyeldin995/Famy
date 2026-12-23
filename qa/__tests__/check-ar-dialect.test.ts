import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkArabicDialect, findDialectWords, findIdafaaPluralTypos } from "../checks/ar-dialect.mjs";

const REPO_ROOT = process.cwd();

describe("check-ar-dialect", () => {
  it("flags Egyptian dialect words, also behind a leading و", () => {
    expect(findDialectWords("مفيش حجوزات دلوقتي")).toEqual(["مفيش", "دلوقتي"]);
    expect(findDialectWords("ومش هتقدر")).toEqual(["ومش"]);
  });

  it("flags idafa plurals محفظو/مدرسو before a space", () => {
    expect(findIdafaaPluralTypos("محفظو قرآن ومدرسو لغات")).toEqual(["محفظو", "مدرسو"]);
    expect(findIdafaaPluralTypos("محفظون للقرآن ومدرسون للغات")).toEqual([]);
  });

  it("accepts clear Modern Standard Arabic", () => {
    expect(findDialectWords("لا توجد حجوزات بعد، احجز الآن")).toEqual([]);
    expect(findDialectWords("تصفح كضيف أو اختر لغة")).toEqual([]);
    expect(findDialectWords("بيانو وجيتار وعود وكمان")).toEqual([]);
  });

  it("reports the file and line of a dialect string", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ar-dialect-"));
    const file = path.join(dir, "ar.ts");
    fs.writeFileSync(file, 'export const ar = {\n  ok: "تم الحفظ",\n  bad: "جرب تاني",\n};\n');
    const result = checkArabicDialect({ sourcePaths: [file] });
    expect(result.ok).toBe(false);
    expect(result.findings).toEqual([
      expect.objectContaining({ where: "line 3", words: ["تاني"] }),
    ]);
  });

  it("passes on the repository Arabic copy", () => {
    const run = spawnSync(process.execPath, [path.join(REPO_ROOT, "qa/checks/check-ar-dialect.mjs")], {
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
  });
});
