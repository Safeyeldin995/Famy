import { beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
const app = vi.hoisted(() => ({ language: "ar" }));
vi.mock("react-native", () => ({
  Platform: phone,
  Text: "text",
  StyleSheet: { flatten: (s: unknown[]) => Object.assign({}, ...s.flat(Infinity as 1)) },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: app }) }));

import { StyleSheet } from "react-native";
import { Text } from "../Text";
import { fontSize, lineHeights } from "../theme";
import { kufiFont } from "./kufiFont";

type Props = Parameters<typeof Text>[0];
/** The size and line that reach React Native's own Text. */
function drawn(props: Props) {
  const style = StyleSheet.flatten(Text(props).props.style);
  return { fontSize: style.fontSize as number, lineHeight: style.lineHeight as number };
}
/**
 * iOS keeps the font's room below the baseline and takes a short line off the top,
 * so the tallest letter needs that room plus its own height.
 */
const fits = (props: Props, weight: "regular" | "bold") => {
  const font = kufiFont(weight);
  const top = Math.max(...["أ", "آ", "ؤ", "ك", "ل", "ظ"].map(font.top));
  const { fontSize: px, lineHeight } = drawn({ ...props, weight });
  expect(lineHeight).toBeGreaterThanOrEqual(px * (font.descent + top));
};
const sizes = Object.keys(fontSize) as (keyof typeof fontSize)[];

beforeEach(() => {
  phone.OS = "ios";
  app.language = "ar";
});

describe("Arabic on iPhone", () => {
  it.each(sizes)("shows the whole hamza of «أ» at %s", (size) => {
    fits({ size }, "regular");
    fits({ size }, "bold");
  });

  it("grows only the lines that were too short", () => {
    const grown = sizes.flatMap((size) => {
      const by = drawn({ size }).lineHeight - lineHeights[size];
      return by ? [[size, by]] : [];
    });
    expect(Object.fromEntries(grown)).toEqual({
      numeral: 7,
      display: 2,
      label: 1,
      caption: 2,
      nav: 2,
      xs: 2,
      sm: 2,
      xxl: 1,
      button: 1,
      title: 2,
      hero: 6,
      heroTitle: 2,
      heroTitleLine: 8,
    });
  });

  it("keeps a screen's own line only when it is tall enough", () => {
    expect(drawn({ size: "title", style: { lineHeight: 30 } }).lineHeight).toBe(32);
    expect(drawn({ size: "title", style: [{ lineHeight: 50 }] }).lineHeight).toBe(50);
    expect(drawn({ style: { lineHeight: undefined } }).lineHeight).toBe(23);
  });

  it("follows a screen's own font size", () => {
    fits({ size: "body", style: { fontSize: 40 } }, "bold");
  });
});

it.each([
  ["android", "ar"],
  ["android", "en"],
  ["ios", "en"],
  ["web", "ar"],
])("leaves %s in %s as it was", (os, language) => {
  phone.OS = os;
  app.language = language;
  for (const size of sizes) expect(drawn({ size }).lineHeight).toBe(lineHeights[size]);
  expect(drawn({ style: { lineHeight: 10 } }).lineHeight).toBe(10);
});
