import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  Baby,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock,
  HeartHandshake,
  Languages,
  Music,
  Star,
  TrendingUp,
} from "lucide-react-native";
import { colors, radius, serviceAccentColors, serviceColors, shadow } from "@/ui/theme";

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

const SERVICE_ROWS = [
  { key: "tutoring", Icon: BookOpen },
  { key: "babysitting", Icon: Baby },
  { key: "music", Icon: Music },
  { key: "elderly-care", Icon: HeartHandshake },
] as const;

/** Booking slide: a calendar, the services with their colours, and one chosen time. */
function MockServiceStack() {
  return (
    <View style={styles.stack}>
      <View style={[styles.headerIcon, { backgroundColor: colors.brandTint }]}>
        <CalendarCheck size={26} color={colors.brand} strokeWidth={2.2} />
      </View>
      {SERVICE_ROWS.map(({ key, Icon }, i) => (
        <View
          key={key}
          style={[
            styles.serviceRow,
            styles.serviceRowContent,
            { backgroundColor: serviceColors[key] },
            i === 1 ? styles.serviceRowSelected : null,
          ]}
        >
          <View style={styles.iconBadge}>
            <Icon size={18} color={serviceAccentColors[key]} strokeWidth={2.2} />
          </View>
          <View style={styles.timePill}>
            {i === 1 ? (
              <CheckCircle2 size={16} color={colors.brand} strokeWidth={2.4} />
            ) : (
              <Clock size={14} color={colors.ink} strokeWidth={2.2} />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Progress slide: a report card with stars, a progress track and done lessons. */
function MockConfirmation() {
  return (
    <View style={styles.confirm}>
      <View style={[styles.checkCircle, { backgroundColor: serviceColors.quran }]}>
        <TrendingUp size={32} color={colors.ink} strokeWidth={2.5} />
      </View>
      <View style={styles.confirmCard}>
        <View style={styles.reportRow}>
          <View style={[styles.iconBadge, { backgroundColor: serviceColors.tutoring }]}>
            <BookOpen size={18} color={serviceAccentColors.tutoring} strokeWidth={2.2} />
          </View>
          <View style={styles.stars}>
            {[0, 1, 2, 3, 4].map((n) => (
              <Star key={n} size={18} color={colors.ink} fill={colors.ink} />
            ))}
          </View>
        </View>
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, { backgroundColor: serviceAccentColors.quran }]}
          />
        </View>
        <View style={styles.reportRow}>
          {[0, 1, 2].map((n) => (
            <CheckCircle2 key={n} size={22} color={serviceAccentColors.quran} strokeWidth={2.2} />
          ))}
          <Languages size={22} color={colors.ink} strokeWidth={2} />
        </View>
      </View>
    </View>
  );
}

/** Welcome slide: soft pink arch with tinted service tiles (app v5, screen 1). */
const WELCOME_W = 350;
const WELCOME_H = 400;

function WelcomeTile({
  size,
  fill,
  rotate,
  radii,
  position,
  children,
}: {
  size: number;
  fill: string;
  rotate?: string;
  radii: object;
  position: { start?: number; end?: number; top: number };
  children: ReactNode;
}) {
  return (
    <View
      style={[
        styles.welcomeShape,
        shadow.card,
        { width: size, height: size, backgroundColor: fill },
        radii,
        position,
        rotate ? { transform: [{ rotate }] } : null,
      ]}
    >
      {children}
    </View>
  );
}

function WelcomeServiceShapes({ size }: { size: number }) {
  // Shapes are laid out on a fixed canvas; scale it down to fit so none are clipped.
  const scale = Math.min(1, size / WELCOME_H);
  return (
    <View style={[styles.welcomeFrame, { transform: [{ scale }] }]}>
      <LinearGradient colors={[colors.brandTint, colors.background]} style={styles.welcomeArch} />
      <WelcomeTile
        size={150}
        fill={serviceColors.babysitting}
        rotate="-6deg"
        radii={{ borderRadius: 44 }}
        position={{ end: 20, top: 40 }}
      >
        <Baby size={64} color={serviceAccentColors.babysitting} strokeWidth={2} />
      </WelcomeTile>
      <WelcomeTile
        size={128}
        fill={serviceColors.quran}
        radii={{ borderRadius: 64 }}
        position={{ start: 24, top: 70 }}
      >
        <BookOpen size={54} color={serviceAccentColors.quran} strokeWidth={2} />
      </WelcomeTile>
      <WelcomeTile
        size={140}
        fill={serviceColors["elderly-care"]}
        radii={{ borderRadius: 70, borderBottomEndRadius: 20 }}
        position={{ end: 56, top: 210 }}
      >
        <HeartHandshake size={58} color={serviceAccentColors["elderly-care"]} strokeWidth={2} />
      </WelcomeTile>
      <WelcomeTile
        size={110}
        fill={serviceColors.languages}
        rotate="8deg"
        radii={{ borderRadius: 32 }}
        position={{ start: 40, top: 226 }}
      >
        <Languages size={46} color={serviceAccentColors.languages} strokeWidth={2} />
      </WelcomeTile>
      <WelcomeTile
        size={72}
        fill={serviceColors.music}
        radii={{ borderRadius: 36 }}
        position={{ start: 158, top: 168 }}
      >
        <Music size={32} color={serviceAccentColors.music} strokeWidth={2} />
      </WelcomeTile>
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
  welcomeArch: {
    position: "absolute",
    // Android clips a gradient's rounded corners only with overflow hidden.
    overflow: "hidden",
    start: 10,
    end: 10,
    top: 20,
    bottom: 0,
    borderTopStartRadius: 200,
    borderTopEndRadius: 200,
    borderBottomStartRadius: 40,
    borderBottomEndRadius: 40,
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
  serviceRowContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  serviceRowSelected: { borderWidth: 2, borderColor: colors.brand },
  headerIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  timePill: {
    minWidth: 40,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  reportRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 },
  stars: { flexDirection: "row", gap: 2 },
  progressTrack: {
    height: 10,
    marginTop: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    overflow: "hidden",
  },
  progressFill: { width: "72%", height: 10, borderRadius: radius.pill },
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
