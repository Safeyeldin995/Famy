import { beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({
  Platform: phone,
  Text: "text",
  StyleSheet: { flatten: (s: unknown[]) => Object.assign({}, ...s.flat(Infinity as 1)) },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "ar" } }) }));

import { AvatarLetter } from "../AvatarLetter";
import { Text } from "../Text";
import { kufiFont } from "./kufiFont";

/** The style that reaches React Native's own Text. */
function drawn(size: number) {
  const { props } = AvatarLetter({ letter: "م", size });
  const styles = [Text(props).props.style].flat(Infinity) as {
    fontSize: number;
    lineHeight: number;
  }[];
  return Object.assign({}, ...styles) as { fontSize: number; lineHeight: number };
}

beforeEach(() => void (phone.OS = "ios"));

it.each([24, 36, 44, 48, 64, 80, 96, 120])("iOS has room for the whole letter at %i", (size) => {
  const { fontSize, lineHeight } = drawn(size);
  expect(lineHeight).toBeGreaterThanOrEqual(fontSize * kufiFont("bold").line);
  expect(lineHeight).toBeLessThanOrEqual(size);
});

it("leaves Android as it was", () => {
  phone.OS = "android";
  expect(drawn(80)).toMatchObject({ fontSize: 34, lineHeight: 24 });
});
