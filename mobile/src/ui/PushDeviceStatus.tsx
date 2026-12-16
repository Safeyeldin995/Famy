import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, View } from "react-native";
import { useTranslation } from "react-i18next";
import { BellOff, BellRing } from "lucide-react-native";
import { enablePushNotifications, readPushDeviceState } from "@/lib/push";
import { pushEnableAction, type PushDeviceState } from "@/lib/pushDeviceState";
import { captureMobileSentryException } from "@/lib/sentry";
import { Button } from "./Button";
import { Text } from "./Text";
import { colors, space } from "./theme";

const MESSAGE_KEY: Record<PushDeviceState, string> = {
  on: "mobilePush.deviceOn",
  off: "mobilePush.deviceOff",
  blocked: "mobilePush.deviceBlocked",
  unsupported: "mobilePush.deviceUnsupported",
};

/**
 * The device side of push for customers and providers (issue 681): shows
 * whether this phone really gets notifications, and turns them on again
 * after «مش دلوقتي» or an OS refusal (system settings when the OS won't ask).
 */
export function PushDeviceStatus({
  onStateChange,
}: {
  onStateChange?: (state: PushDeviceState | null) => void;
} = {}) {
  const { t } = useTranslation();
  const [state, setState] = useState<PushDeviceState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    onStateChange?.(state);
  }, [state, onStateChange]);

  const refresh = useCallback(async () => {
    try {
      setState(await readPushDeviceState());
    } catch (error) {
      captureMobileSentryException(error, { stage: "push_device_state" });
      setState("off");
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Coming back from the system settings may have changed the permission.
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const onPress = async () => {
    if (!state) return;
    const action = pushEnableAction(state);
    setFailed(false);
    if (action === "openSettings") {
      void Linking.openSettings().catch(() => setFailed(true));
      return;
    }
    if (action !== "request") return;
    setBusy(true);
    try {
      const next = await enablePushNotifications();
      setState(next);
      if (next === "off") setFailed(true);
    } catch (error) {
      captureMobileSentryException(error, { stage: "push_enable" });
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  const action = pushEnableAction(state);
  const on = state === "on";
  const Icon = on ? BellRing : BellOff;
  return (
    <View testID="push-device-status" style={{ gap: space.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <Icon size={20} color={on ? colors.success : colors.muted} />
        <Text weight="bold" style={{ flex: 1 }} tone={on ? "success" : "default"}>
          {t(MESSAGE_KEY[state])}
        </Text>
      </View>
      {action ? (
        <Button
          variant={action === "request" ? "primary" : "secondary"}
          label={t(action === "request" ? "mobilePush.turnOn" : "mobilePush.openSettings")}
          loading={busy}
          onPress={() => void onPress()}
        />
      ) : null}
      {failed ? (
        <Text size="sm" tone="danger">
          {t("mobilePush.turnOnFailed")}
        </Text>
      ) : null}
    </View>
  );
}
