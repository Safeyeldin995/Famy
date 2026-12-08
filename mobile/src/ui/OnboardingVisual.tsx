import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Baby, BookOpen, Globe, HeartHandshake, Music4 } from "lucide-react-native";
import { colors, serviceAccents, serviceColors, shadow, space } from "@/ui/theme";

const SHAPES = [
  {
    Icon: Baby,
    fill: serviceColors.babysitting,
    accent: serviceAccents.babysitting,
    style: {
      width: 150,
      height: 150,
      top: 40,
      end: 20,
      borderRadius: 44,
      transform: [{ rotate: "-6deg" }],
    },
    iconSize: 64,
  },
  {
    Icon: BookOpen,
    fill: serviceColors.quran,
    accent: serviceAccents.quran,
    style: { width: 128, height: 128, top: 70, start: 24, borderRadius: 64 },
    iconSize: 54,
  },
  {
    Icon: HeartHandshake,
    fill: serviceColors["elderly-care"],
    accent: serviceAccents["elderly-care"],
    style: { width: 140, height: 140, top: 210, end: 56, borderRadius: 70 },
    iconSize: 58,
  },
  {
    Icon: Globe,
    fill: serviceColors.languages,
    accent: serviceAccents.languages,
    style: {
      width: 110,
      height: 110,
      top: 226,
      start: 40,
      borderRadius: 32,
      transform: [{ rotate: "8deg" }],
    },
    iconSize: 46,
  },
  {
    Icon: Music4,
    fill: serviceColors.music,
    accent: serviceAccents.music,
    style: { width: 72, height: 72, top: 168, start: 158, borderRadius: 36 },
    iconSize: 32,
  },
] as const;

export function OnboardingVisual({ slide: _slide, size }: { slide: number; size: number }) {
  return (
    <View accessible={false} style={[styles.frame, { width: size, height: Math.min(size, 400) }]}>
      <LinearGradient
        colors={[colors.brandTint, colors.surface]}
        style={styles.backdrop}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
      />
      <View style={styles.stage}>
        {SHAPES.map(({ Icon, fill, accent, style, iconSize }, i) => (
          <View key={i} style={[styles.shape, shadow.card, { backgroundColor: fill }, style]}>
            <Icon size={iconSize} color={accent} strokeWidth={2} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: space.xl,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    borderRadius: 200,
    marginHorizontal: space.sm,
    top: space.xl,
  },
  stage: {
    width: "100%",
    maxWidth: 350,
    height: 400,
    position: "relative",
  },
  shape: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
});