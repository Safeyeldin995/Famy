import { StyleSheet, View } from "react-native";
import {
  Baby,
  BookOpen,
  HeartHandshake,
  Languages,
  Music,
  TrendingUp,
} from "lucide-react-native";
import { colors, radius, serviceColors } from "@/ui/theme";

function Bar({ width, style }: { width: number | `${number}%`; style?: object }) {
  return (
    <View
      accessible={false}
      style={[
        styles.bar,
        typeof width === "number" ? { width } : { width, maxWidth: "100%" },
        style,
      ]}
    />
  );
}

function MockProviderRow() {
  return (
    <View style={styles.mockRow}>
      <View style={styles.avatarStub} />
      <View style={styles.mockCol}>
        <Bar width="70%" />
        <Bar width="45%" style={{ opacity: 0.7 }} />
      </View>
    </View>
  );
}

function MockServiceStack() {
  const fills = [
    serviceColors.tutoring,
    serviceColors.quran,
    serviceColors.music,
    serviceColors.babysitting,
    serviceColors["elderly-care"],
  ];
  return (
    <View style={styles.stack}>
      <Bar width={80} style={{ alignSelf: "center", marginBottom: 12 }} />
      {fills.map((fill, i) => (
        <View key={i} style={[styles.serviceRow, { backgroundColor: fill }]}>
          <Bar width={96} style={styles.serviceRowBar} />
        </View>
      ))}
    </View>
  );
}

function MockConfirmation() {
  return (
    <View style={styles.confirm}>
      <View style={[styles.checkCircle, { backgroundColor: serviceColors.quran }]}>
        <TrendingUp size={32} color={colors.ink} strokeWidth={2.5} />
      </View>
      <View style={styles.confirmCard}>
        <Bar width="80%" />
        <Bar width="100%" style={{ marginTop: 8 }} />
        <Bar width="65%" style={{ marginTop: 8 }} />
        <View style={styles.confirmCta} />
      </View>
    </View>
  );
}

/** Welcome slide — decorative service tiles with icons (design spec screen 1). */
const WELCOME_W = 360;
const WELCOME_H = 390;

function WelcomeServiceShapes({ size }: { size: number }) {
  // Shapes are laid out on a fixed canvas; scale it down to fit so none are clipped.
  const scale = Math.min(1, size / WELCOME_H);
  return (
    <View style={[styles.welcomeFrame, { transform: [{ scale }] }]}>
      <View
        style={[
          styles.welcomeShape,
          {
            width: 200,
            height: 200,
            borderTopEndRadius: 28,
            borderTopStartRadius: 100,
            borderBottomEndRadius: 100,
            borderBottomStartRadius: 100,
            end: 0,
            top: 0,
            backgroundColor: serviceColors.babysitting,
          },
        ]}
      >
        <Baby size={64} color={colors.ink} strokeWidth={2} />
      </View>
      <View
        style={[
          styles.welcomeShape,
          {
            width: 150,
            height: 150,
            borderRadius: radius.lg,
            start: 0,
            top: 30,
            backgroundColor: serviceColors.quran,
          },
        ]}
      >
        <BookOpen size={52} color={colors.ink} strokeWidth={2} />
      </View>
      <View
        style={[
          styles.welcomeShape,
          {
            width: 120,
            height: 120,
            borderRadius: 60,
            start: 30,
            top: 200,
            backgroundColor: serviceColors.languages,
          },
        ]}
      >
        <Languages size={44} color={colors.ink} strokeWidth={2} />
      </View>
      <View
        style={[
          styles.welcomeShape,
          {
            width: 160,
            height: 160,
            borderRadius: 28,
            borderTopEndRadius: 80,
            borderBottomEndRadius: 80,
            borderBottomStartRadius: 80,
            end: 40,
            top: 220,
            backgroundColor: serviceColors["elderly-care"],
          },
        ]}
      >
        <HeartHandshake size={56} color={colors.ink} strokeWidth={2} />
      </View>
      <View
        style={[
          styles.welcomeShape,
          {
            width: 76,
            height: 76,
            borderRadius: 38,
            start: 170,
            top: 150,
            backgroundColor: serviceColors.music,
          },
        ]}
      >
        <Music size={32} color={colors.ink} strokeWidth={2} />
      </View>
    </View>
  );
}

const visuals = [WelcomeServiceShapes, MockServiceStack, MockConfirmation] as const;
type VisualComponent = (props: { size: number }) => React.JSX.Element;

export function OnboardingVisual({ slide, size }: { slide: number; size: number }) {
  const Visual = (visuals[slide] ?? visuals[0]) as VisualComponent;
  return (
    <View accessible={false} style={[styles.frame, { width: size, height: size }]}>
      <Visual size={size} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  welcomeFrame: {
    width: WELCOME_W,
    height: WELCOME_H,
    position: "relative",
  },
  welcomeShape: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  bar: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.mockBar,
  },
  phone: {
    width: "88%",
    borderRadius: radius.lg + 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 12,
  },
  phoneInner: { gap: 12 },
  mockRow: { flexDirection: "row", gap: 12, alignItems: "center" },
  avatarStub: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.mockMuted,
  },
  mockCol: { flex: 1, gap: 8 },
  slotGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  slot: {
    width: "30%",
    flexGrow: 1,
    height: 28,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotSelected: {
    borderWidth: 1.5,
    borderColor: colors.brand,
    backgroundColor: colors.brandTint,
  },
  stack: {
    width: "85%",
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
  },
  serviceRow: {
    height: 44,
    borderRadius: radius.md,
    justifyContent: "center",
    paddingHorizontal: 12,
    marginTop: 8,
  },
  serviceRowBar: { opacity: 0.55, height: 8 },
  confirm: { alignItems: "center", gap: 16, width: "85%" },
  checkCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmCard: {
    width: "100%",
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
  },
  confirmCta: {
    marginTop: 12,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTint,
  },
});