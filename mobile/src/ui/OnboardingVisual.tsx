import { StyleSheet, View } from "react-native";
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

function MockHeroPhone() {
  return (
    <View style={styles.phone}>
      <Bar width={64} style={{ alignSelf: "center", marginBottom: 12 }} />
      <View style={styles.phoneInner}>
        <MockProviderRow />
        <View style={styles.slotGrid}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={[styles.slot, i === 1 ? styles.slotSelected : null]} />
          ))}
        </View>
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
        <View style={styles.checkMark} />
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

const visuals = [MockHeroPhone, MockServiceStack, MockConfirmation] as const;

export function OnboardingVisual({ slide, size }: { slide: number; size: number }) {
  const Visual = visuals[slide] ?? visuals[0];
  return (
    <View accessible={false} style={[styles.frame, { width: size, height: size }]}>
      <Visual />
      {slide === 0 ? (
        <View pointerEvents="none" style={styles.shapes}>
          <View
            style={[styles.shape, styles.shapeA, { backgroundColor: serviceColors.babysitting }]}
          />
          <View style={[styles.shape, styles.shapeB, { backgroundColor: serviceColors.music }]} />
          <View
            style={[
              styles.shape,
              styles.shapeC,
              { backgroundColor: serviceColors["elderly-care"] },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 28,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
  shapes: {
    ...StyleSheet.absoluteFill,
    zIndex: -1,
  },
  shape: {
    position: "absolute",
    borderRadius: radius.lg,
    opacity: 0.9,
  },
  shapeA: { width: 72, height: 72, top: 12, start: 8 },
  shapeB: { width: 56, height: 56, bottom: 20, end: 12 },
  shapeC: { width: 48, height: 48, top: "38%", end: 24 },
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
  checkMark: {
    width: 14,
    height: 22,
    borderEndWidth: 3,
    borderBottomWidth: 3,
    borderColor: colors.ink,
    transform: [{ rotate: "45deg" }, { translateY: -2 }],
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
