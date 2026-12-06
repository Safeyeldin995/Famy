/**
 * Arabic UI copy is clear, simple Modern Standard Arabic («فصحى مبسطة مفهومة»).
 * Flags unambiguous Egyptian-dialect words in the shared locale, the iOS
 * permission strings, the Arabic store listing and the email templates.
 * The word list is deliberately narrow: only words with no common MSA reading.
 */
import { readFileSync } from "node:fs";

export const DIALECT_WORDS = new Set([
  "دلوقتي",
  "دلوقت",
  "عايز",
  "عايزة",
  "عايزين",
  "عاوز",
  "بتاع",
  "بتاعة",
  "بتاعت",
  "بتاعك",
  "بتاعه",
  "بتاعها",
  "بتاعتك",
  "مش",
  "مفيش",
  "مافيش",
  "إزاي",
  "ازاي",
  "كده",
  "كدا",
  "لسه",
  "علشان",
  "عشان",
  "إيه",
  "ايه",
  "إمتى",
  "امتى",
  "اللي",
  "اللى",
  "ده",
  "دي",
  "دى",
  "دول",
  "أيوه",
  "ايوه",
  "تاني",
  "تانية",
  "تانيين",
  "مقدرناش",
  "ماقدرناش",
  "معرفناش",
  "شوية",
  "أوي",
  "اوي",
  "النهارده",
  "امبارح",
  "بكرة",
  "بكره",
  "هنبلغك",
  "هيوصلك",
  "هنبعتلك",
  "دوس",
  "ابعت",
  "ابعتلي",
  "ابعتلنا",
  "شوف",
  "خلي",
  "خليه",
  "خليها",
  "جوه",
  "برة",
  "برا",
  "ليك",
  "ليكي",
  "معاك",
  "معاكي",
  "إنت",
  "انتي",
  "إنتي",
  "احنا",
  "إحنا",
  "هتلاقي",
  "بعدين",
  "خلاص",
  "يلا",
  "زي",
  "إمبارح",
  "اتبعت",
  "اتلغى",
  "اتحفظ",
  "اتأكد",
  "اتسجل",
  "اتقبل",
  "اترفض",
  "اتدفع",
  "اتخصم",
  "اتضاف",
  "اتشال",
  "مستني",
  "مستنية",
  "مستنيين",
]);

const WORD_RE = /[ء-ي]+/g;

/** إضافة plurals without «لل» read like typos — prefer «محفظون للقرآن» not «محفظو قرآن». */
const IDAFAA_PLURAL_RE = /(محفظو|مدرسو)\s/g;

export function findIdafaaPluralTypos(text) {
  return [...String(text).matchAll(IDAFAA_PLURAL_RE)].map((match) => match[1]);
}

/** Dialect words found in one Arabic string (a leading «و» or «ف» is ignored). */
export function findDialectWords(text) {
  const hits = [];
  for (const raw of String(text).match(WORD_RE) ?? []) {
    const bare = raw.replace(/^[وف](?=[ء-ي]{2,})/, "");
    if (DIALECT_WORDS.has(raw) || DIALECT_WORDS.has(bare)) hits.push(raw);
  }
  return hits;
}

function quotedStrings(source) {
  const out = [];
  const re = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
  const lines = source.split("\n");
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const match of line.matchAll(re)) {
      if (/[؀-ۿ]/.test(match[2])) out.push({ line: index + 1, text: match[2] });
    }
  });
  return out;
}

function jsonStrings(value, path = "") {
  if (typeof value === "string") return [{ path, text: value }];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      jsonStrings(child, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

/** Checks the given files and returns { ok, findings, message }. */
export function checkArabicDialect({ sourcePaths = [], jsonPaths = [], markdownPaths = [] }) {
  const findings = [];
  for (const file of sourcePaths) {
    for (const { line, text } of quotedStrings(readFileSync(file, "utf8"))) {
      const words = [...findDialectWords(text), ...findIdafaaPluralTypos(text)];
      if (words.length) findings.push({ file, where: `line ${line}`, words, text });
    }
  }
  for (const file of jsonPaths) {
    for (const { path, text } of jsonStrings(JSON.parse(readFileSync(file, "utf8")))) {
      const words = [...findDialectWords(text), ...findIdafaaPluralTypos(text)];
      if (words.length) findings.push({ file, where: path, words, text });
    }
  }
  for (const file of markdownPaths) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((text, index) => {
        const words = [...findDialectWords(text), ...findIdafaaPluralTypos(text)];
        if (words.length) findings.push({ file, where: `line ${index + 1}`, words, text });
      });
  }
  return findings.length
    ? {
        ok: false,
        findings,
        message: `Arabic UI copy must be clear Modern Standard Arabic: ${findings.length} string(s) use Egyptian dialect`,
      }
    : { ok: true, findings, message: "Arabic UI copy: no Egyptian dialect words found" };
}
