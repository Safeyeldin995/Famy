import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../Button";
import { Text } from "../Text";
import { colors, radius, selectionControl, space } from "../theme";

/** One horizontal chip row: a «تصفية» chip that opens the sheet, then the quick options. */
export function FilterChipRow({
  activeCount,
  onOpen,
  serviceLabel,
  options,
  value,
  onChange,
}: {
  activeCount: number;
  onOpen: () => void;
  /** The selected service; shown as a chip that opens the sheet. */
  serviceLabel?: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const chip = {
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    justifyContent: "center" as const,
  };
  return (
    <ScrollView
      horizontal
      style={{ flexGrow: 0, minHeight: 44 }}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: space.sm, paddingEnd: space.xl }}
    >
      <Pressable
        testID="category-filter-open"
        accessibilityRole="button"
        accessibilityLabel={t("category.filters")}
        accessibilityState={{ selected: activeCount > 0 }}
        onPress={onOpen}
        style={[
          chip,
          { flexDirection: "row", alignItems: "center", gap: space.xs },
          activeCount > 0 ? selectionControl.selected : selectionControl.unselected,
        ]}
      >
        <SlidersHorizontal
          size={16}
          color={activeCount > 0 ? colors.brandText : colors.foreground}
          accessible={false}
        />
        <Text size="label" weight="bold" tone={activeCount > 0 ? "brand" : "default"}>
          {t("category.filters")}
          {activeCount > 0 ? ` (${activeCount})` : ""}
        </Text>
      </Pressable>
      {serviceLabel ? (
        <Pressable
          testID="category-filter-service-chip"
          accessibilityRole="button"
          accessibilityLabel={serviceLabel}
          accessibilityState={{ selected: true }}
          onPress={onOpen}
          style={[chip, selectionControl.selected]}
        >
          <Text size="label" weight="bold" tone="brand" numberOfLines={1}>
            {serviceLabel}
          </Text>
        </Pressable>
      ) : null}
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[chip, selected ? selectionControl.selected : selectionControl.unselected]}
          >
            <Text size="label" weight="bold" tone={selected ? "brand" : "default"}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Bottom sheet that holds every filter the chip row does not show. */
export function FilterSheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        style={styles.backdrop}
        onPress={onClose}
      />
      <View
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.xl) }]}
        accessibilityViewIsModal
        testID="category-filter-sheet"
      >
        <View style={styles.header}>
          <Text size="h2" weight="bold" style={{ flex: 1 }}>
            {t("category.filters")}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.close")}
            onPress={onClose}
            style={styles.close}
          >
            <X size={20} color={colors.foreground} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: space.lg, paddingBottom: space.md }}>
          {children}
        </ScrollView>
        <Button label={t("common.done")} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrimNeutral },
  sheet: {
    maxHeight: "85%",
    backgroundColor: colors.surface,
    borderTopStartRadius: radius.sheet,
    borderTopEndRadius: radius.sheet,
    padding: space.lg,
    gap: space.md,
  },
  header: { flexDirection: "row", alignItems: "center", gap: space.md },
  close: {
    height: 44,
    width: 44,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface2,
  },
});
