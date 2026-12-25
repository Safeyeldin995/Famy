import { Platform, StyleSheet, Text as RNText, type TextProps, type TextStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { maxFontSizeMultiplierForText } from "./a11y";
import { colors, fonts, fontSize, lineHeights, minIosArabicLine, scaledFontSize } from "./theme";

type Weight = "regular" | "bold" | "heavy";
type Tone = "default" | "muted" | "brand" | "inverse" | "danger" | "success" | "link";

const toneColor: Record<Tone, string> = {
  default: colors.foreground,
  muted: colors.muted,
  brand: colors.brandText,
  inverse: colors.brandForeground,
  danger: colors.dangerAction,
  success: colors.success,
  link: colors.brandText,
};

/** On iPhone, room for the whole Arabic letter, whatever size or line the screen asks for. */
function wholeLine(style: TextProps["style"], language: string): TextProps["style"] {
  if (Platform.OS !== "ios" || language === "en") return style;
  const { fontSize: px = 0, lineHeight = 0 } = StyleSheet.flatten(style) ?? {};
  return [style, { lineHeight: Math.max(lineHeight, minIosArabicLine(px)) }];
}

/** Noto Kufi Arabic (ar) and Manrope (en) using the Dec 2026 mobile type scale. */
export function Text({
  size = "body",
  weight = "regular",
  tone = "default",
  style,
  ...rest
}: TextProps & { size?: keyof typeof fontSize; weight?: Weight; tone?: Tone }) {
  const { i18n } = useTranslation();
  const family = (i18n.language === "en" ? fonts.en : fonts.ar)[weight];
  const px = scaledFontSize(fontSize[size], i18n.language);
  const base: TextStyle = {
    fontFamily: family,
    fontSize: px,
    lineHeight: lineHeights[size],
    color: toneColor[tone],
    textAlign: "auto",
    // Links are told apart by colour, never an underline (one rule for every text link).
    textDecorationLine: "none",
  };
  return (
    <RNText
      {...rest}
      allowFontScaling
      maxFontSizeMultiplier={maxFontSizeMultiplierForText({ size, weight })}
      style={wholeLine([base, style], i18n.language)}
    />
  );
}
