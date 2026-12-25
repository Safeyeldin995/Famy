import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: phone, Text: "text" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "ar" } }) }));

import { AvatarLetter } from "../AvatarLetter";
import { Text } from "../Text";

/** How tall a line of the font is, for a font size of 1 (what iOS calls lineHeight). */
function fontLine(file: string): number {
  const font = readFileSync(path.resolve(__dirname, "../../../node_modules", file));
  const table = (tag: string) => {
    for (let i = 0; i < font.readUInt16BE(4); i++) {
      const at = 12 + i * 16;
      if (font.toString("latin1", at, at + 4) === tag) return font.readUInt32BE(at + 8);
    }
    throw new Error(`no ${tag} table`);
  };
  const hhea = table("hhea");
  const tall = font.readInt16BE(hhea + 4) - font.readInt16BE(hhea + 6);
  return tall / font.readUInt16BE(table("head") + 18);
}
const KUFI = "@expo-google-fonts/noto-kufi-arabic/700Bold/NotoKufiArabic_700Bold.ttf";

/** The style that reaches React Native's own Text. */
function drawn(size: number) {
  const { props } = AvatarLetter({ letter: "م", size });
  const styles = Text(props).props.style as { fontSize: number; lineHeight: number }[];
  return Object.assign({}, ...styles) as { fontSize: number; lineHeight: number };
}

beforeEach(() => void (phone.OS = "ios"));

it.each([24, 36, 44, 48, 64, 80, 96, 120])("iOS has room for the whole letter at %i", (size) => {
  const { fontSize, lineHeight } = drawn(size);
  expect(lineHeight).toBeGreaterThanOrEqual(fontSize * fontLine(KUFI));
  expect(lineHeight).toBeLessThanOrEqual(size);
});

it("leaves Android as it was", () => {
  phone.OS = "android";
  expect(drawn(80)).toMatchObject({ fontSize: 34, lineHeight: 24 });
});
