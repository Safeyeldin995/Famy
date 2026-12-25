import { readFileSync } from "node:fs";
import path from "node:path";

const FILES = {
  regular: "400Regular/NotoKufiArabic_400Regular.ttf",
  bold: "700Bold/NotoKufiArabic_700Bold.ttf",
} as const;

/** Measures of the real Arabic font file, for a font size of 1. */
export function kufiFont(weight: keyof typeof FILES) {
  const font = readFileSync(
    path.resolve(
      __dirname,
      "../../../node_modules/@expo-google-fonts/noto-kufi-arabic",
      FILES[weight],
    ),
  );
  const table = (tag: string) => {
    for (let i = 0; i < font.readUInt16BE(4); i++) {
      const at = 12 + i * 16;
      if (font.toString("latin1", at, at + 4) === tag) return font.readUInt32BE(at + 8);
    }
    throw new Error(`no ${tag} table`);
  };
  const em = font.readUInt16BE(table("head") + 18);
  const hhea = table("hhea");

  /** The glyph the font draws for a letter (cmap format 4). */
  const glyphOf = (code: number) => {
    const cmap = table("cmap");
    for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
      const map = cmap + font.readUInt32BE(cmap + 8 + i * 8);
      if (font.readUInt16BE(map) !== 4) continue;
      const span = font.readUInt16BE(map + 6);
      for (let end = map + 14; end < map + 14 + span; end += 2) {
        if (font.readUInt16BE(end) < code) continue;
        const start = end + span + 2;
        const first = font.readUInt16BE(start);
        if (first > code) break;
        const delta = font.readUInt16BE(start + span);
        const rangeAt = start + 2 * span;
        const range = font.readUInt16BE(rangeAt);
        const glyph = range ? font.readUInt16BE(rangeAt + range + 2 * (code - first)) : code;
        return (glyph + delta) & 0xffff;
      }
    }
    throw new Error(`no glyph for ${String.fromCodePoint(code)}`);
  };

  return {
    /** How far below the baseline the font reserves. */
    descent: -font.readInt16BE(hhea + 6) / em,
    /** How tall a whole line of the font is (what iOS calls lineHeight). */
    line: (font.readInt16BE(hhea + 4) - font.readInt16BE(hhea + 6)) / em,
    /** How far above the baseline the letter is drawn. */
    top(letter: string) {
      const glyph = glyphOf(letter.codePointAt(0)!);
      const loca = table("loca");
      const at = font.readInt16BE(table("head") + 50)
        ? font.readUInt32BE(loca + glyph * 4)
        : font.readUInt16BE(loca + glyph * 2) * 2;
      return font.readInt16BE(table("glyf") + at + 8) / em;
    },
  };
}
