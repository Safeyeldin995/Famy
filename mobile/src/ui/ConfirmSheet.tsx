import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

/**
 * One small confirm sheet for one-tap actions that change real data
 * (booking steps, deleting a payout method, vacation mode, overwriting hours).
 * The confirm label names the action («امسح», «أيوه، وصلت»), never a bare «تأكيد».
 */
export function ConfirmSheet({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  onDismiss,
  loading,
  danger,
}: {
  visible: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Tapping outside or the system back button. Defaults to `onCancel`. */
  onDismiss?: () => void;
  loading?: boolean;
  danger?: boolean;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={loading ? undefined : (onDismiss ?? onCancel)}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={cancelLabel}
        style={styles.backdrop}
        onPress={loading ? undefined : (onDismiss ?? onCancel)}
      />
      <View style={styles.sheet} accessibilityViewIsModal>
        <Text size="lg" weight="heavy" tone={danger ? "danger" : "default"}>
          {title}
        </Text>
        {body ? (
          <Text tone="muted" size="sm">
            {body}
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button
            variant="secondary"
            label={cancelLabel}
            disabled={loading}
            onPress={onCancel}
            style={{ flex: 1 }}
          />
          <Button label={confirmLabel} loading={loading} onPress={onConfirm} style={{ flex: 1 }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopStartRadius: radius.sheet,
    borderTopEndRadius: radius.sheet,
    padding: space.lg,
    paddingBottom: space.xl,
    gap: space.md,
  },
});
