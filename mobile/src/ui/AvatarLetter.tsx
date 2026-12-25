import { Platform } from "react-native";
import { Text } from "./Text";
import { colors } from "./theme";

/** The first letter of a name, for an avatar circle of `size` with no picture. */
export function AvatarLetter({ letter, size }: { letter: string; size: number }) {
  return (
    <Text
      weight="heavy"
      style={{
        color: colors.ink,
        fontSize: Math.round(size * 0.42),
        // iOS cuts text at its line height, and the default one is for small text: a letter
        // needs 1.9 times its size in this font, so the whole circle. Android cuts nothing.
        ...(Platform.OS === "ios" ? { lineHeight: size } : null),
      }}
    >
      {letter}
    </Text>
  );
}
