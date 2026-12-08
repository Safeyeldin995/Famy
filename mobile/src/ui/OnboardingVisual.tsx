import { StyleSheet, View } from "react-native";
import { Baby, BookOpen, Globe, HeartHandshake, Music4 } from "lucide-react-native";
import { colors, serviceColors } from "@/ui/theme";

const SHAPES = [
  {
    Icon: Baby,
    color: serviceColors.babysitting,
    style: {
      width: 200,
      height: 200,
      top: 0,
      end: 0,
      borderTopStartRadius: 100,
      borderTopEndRadius: 100,
      borderBottomStartRadius: 28,
      borderBottomEndRadius: 100,
    },
    iconSize: 64,
  },
  {
    Icon: BookOpen,
    color: serviceColors.quran,
    style: { width: 150, height: 150, top: 30, start: 0, borderRadius: 28 },
    iconSize: 52,
  },
  {
    Icon: Globe,
    color: serviceColors.languages,
    style: { width: 120, height: 120, top: 200, start: 30, borderRadius: 60 },
    iconSize: 44,
  },
  {
    Icon: HeartHandshake,
    color: serviceColors["elderly-care"],
    style: {
      width: 160,
      height: 160,
      top: 220,
      end: 40,
      borderTopStartRadius: 28,
      borderTopEndRadius: 80,
      borderBottomStartRadius: 80,
      borderBottomEndRadius: 80,
    },
    iconSize: 56,
  },
  {
    Icon: Music4,
    color: serviceColors.music,
    style: { width: 76, height: 76, top: 150, start: 170, borderRadius: 38 },
    iconSize: 32,
  },
] as const;

/** App-v2 welcome art: service-colour blobs with icons (slide 0). Later slides reuse the composition. */
export function OnboardingVisual({ slide: _slide, size }: { slide: number; size: number }) {
  return (
    <View accessible={false} style={[styles.frame, { width: size, height: Math.min(size, 380) }]}>
      <View style={styles.stage}>
        {SHAPES.map(({ Icon, color, style, iconSize }, i) => (
          <View key={i} style={[styles.shape, { backgroundColor: color }, style]}>
            <Icon size={iconSize} color={colors.ink} strokeWidth={2} />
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
  },
  stage: {
    width: "100%",
    maxWidth: 350,
    height: 380,
    position: "relative",
  },
  shape: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
});
