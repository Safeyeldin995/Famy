import Svg, { Circle, Path } from "react-native-svg";
import { colors } from "@/ui/theme";

/** Official four-colour Google «G» (brand guidelines). */
export function GoogleMark({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityRole="image">
      <Path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <Path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <Path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <Path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </Svg>
  );
}

/** White «f» on official Facebook blue (brand asset). */
export function FacebookMark({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityRole="image">
      <Circle cx={12} cy={12} r={12} fill={colors.oauthFacebookBlue} />
      <Path
        fill={colors.brandForeground}
        d="M15.1 12.6l.4-2.7h-2.6V8.2c0-.8.4-1.5 1.6-1.5h1.2V4.4s-1.1-.2-2.2-.2c-2.2 0-3.7 1.3-3.7 3.8v1.9H7.4v2.7h2.4V19h3.1v-6.4z"
      />
    </Svg>
  );
}

/** Apple logo (Sign in with Apple). */
export function AppleMark({
  size = 20,
  color = colors.foreground,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityRole="image">
      <Path
        fill={color}
        d="M17.05 20.28c-.98.95-2.05 1.88-3.08 1.88-1.02 0-1.31-.63-2.42-.63-1.11 0-1.45.64-2.43.66-1 .02-1.76-.93-2.74-1.88C4.25 17.2 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.03-.02 2 .69 2.65.69.63 0 1.81-.85 3.06-.73.52.02 1.98.21 2.92 1.58-.08.05-1.74 1.02-1.72 2.98.03 2.36 2.06 3.15 2.09 3.17-.02.06-.32 1.11-1.05 2.18zM12.03 7.25c.57-.69 1.03-1.65.92-2.61-.89.04-1.96.59-2.6 1.33-.53.61-1 1.58-.88 2.51.93.07 1.88-.47 2.56-1.23z"
      />
    </Svg>
  );
}

/** Envelope icon for email sign-in. */
export function EmailMark({ size = 20, color = colors.ink }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityRole="image">
      <Path
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 6h16v12H4z"
      />
      <Path
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m4 7 8 6 8-6"
      />
    </Svg>
  );
}
