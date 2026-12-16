import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
  type NotificationPreferences,
} from "@/lib/provider/profileQueries";
import { Page, QueryState, ActionError } from "@/ui/Page";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { customerStyle } from "@/ui/customer/Primitives";
import { Text } from "@/ui/Text";
import { SwitchTrack } from "@/ui/Switch";
import { colors, space } from "@/ui/theme";
import { PushDeviceStatus } from "@/ui/PushDeviceStatus";
import { useToast } from "@/ui/Toast";

export default function CustomerNotificationPreferences() {
  const { t } = useTranslation();
  const toast = useToast();
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  // Push toggles are account-level preferences, so web never locks them.
  // On native, dim them only when this device cannot get push at all.
  const [pushUnsupported, setPushUnsupported] = useState(false);
  const pushBlocked = Platform.OS !== "web" && pushUnsupported;
  const categories: [keyof NotificationPreferences, string][] = [
    ["booking_push", "bookingUpdates"],
    ["chat_push", "chatMessages"],
    ["reminder_push", "reminders"],
    ["support_push", "support"],
    ["campaign_push", "marketing"],
  ];
  const emailCategories: [keyof NotificationPreferences, string][] = [
    ["booking_email", "emailBooking"],
    ["reminder_email", "emailReminders"],
  ];
  return (
    <Page
      title={t("notifPrefs.title")}
      header={<CustomerPageHeader title={t("notifPrefs.title")} backTo="/profile" />}
      queries={[prefs]}
    >
      <Text size="sm" weight="bold" tone="muted">
        {t("notifPrefs.pushSection")}
      </Text>
      <View style={customerStyle.card}>
        {Platform.OS === "web" ? (
          <Text size="xs" tone="muted">
            {t("notifPrefs.pushUnsupported")}
          </Text>
        ) : (
          <PushDeviceStatus onStateChange={(s) => setPushUnsupported(s === "unsupported")} />
        )}
      </View>
      <Text size="sm" weight="bold" tone="muted">
        {t("notifPrefs.categories")}
      </Text>
      <QueryState query={prefs}>
        <View style={[customerStyle.card, { padding: 0, gap: 0 }]}>
          {categories.map(([key, label], index) => (
            <View
              key={key}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.md,
                paddingHorizontal: space.lg,
                paddingVertical: space.lg,
                borderTopWidth: index ? 1 : 0,
                borderTopColor: colors.border,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text weight="bold">{t(`notifPrefs.${label}`)}</Text>
                <Text size="xs" tone="muted">
                  {t(`notifPrefs.${label}Sub`)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel={t(`notifPrefs.${label}`)}
                accessibilityState={{
                  checked: !!prefs.data?.[key],
                  disabled: update.isPending || !prefs.data || pushBlocked,
                }}
                disabled={update.isPending || !prefs.data || pushBlocked}
                onPress={() =>
                  update.mutate(
                    { [key]: !prefs.data?.[key] },
                    { onSuccess: () => toast.show(t("mobile.settingsSaved")) },
                  )
                }
                style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm }}
              >
                <Text size="xs" weight="bold" tone={prefs.data?.[key] ? "brand" : "muted"}>
                  {t(
                    prefs.data?.[key]
                      ? "providerNotificationPolish.on"
                      : "providerNotificationPolish.off",
                  )}
                </Text>
                <SwitchTrack on={!!prefs.data?.[key]} disabled={pushBlocked} />
              </Pressable>
            </View>
          ))}
        </View>
      </QueryState>
      <Text size="sm" weight="bold" tone="muted">
        {t("notifPrefs.emailSection")}
      </Text>
      <QueryState query={prefs}>
        <View style={[customerStyle.card, { padding: 0, gap: 0 }]}>
          {emailCategories.map(([key, label], index) => (
            <View
              key={key}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.md,
                paddingHorizontal: space.lg,
                paddingVertical: space.lg,
                borderTopWidth: index ? 1 : 0,
                borderTopColor: colors.border,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text weight="bold">{t(`notifPrefs.${label}`)}</Text>
                <Text size="xs" tone="muted">
                  {t(`notifPrefs.${label}Sub`)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel={t(`notifPrefs.${label}`)}
                accessibilityState={{
                  checked: !!prefs.data?.[key],
                  disabled: update.isPending || !prefs.data,
                }}
                disabled={update.isPending || !prefs.data}
                onPress={() =>
                  update.mutate(
                    { [key]: !prefs.data?.[key] },
                    { onSuccess: () => toast.show(t("mobile.settingsSaved")) },
                  )
                }
                style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm }}
              >
                <Text size="xs" weight="bold" tone={prefs.data?.[key] ? "brand" : "muted"}>
                  {t(
                    prefs.data?.[key]
                      ? "providerNotificationPolish.on"
                      : "providerNotificationPolish.off",
                  )}
                </Text>
                <SwitchTrack on={!!prefs.data?.[key]} />
              </Pressable>
            </View>
          ))}
        </View>
      </QueryState>
      <Text size="xs" tone="muted">
        {t("notifPrefs.emailNote")}
      </Text>
      <Text size="xs" tone="muted">
        {t("providerNotificationPolish.footer")}
      </Text>
      <ActionError error={update.error} />
    </Page>
  );
}
