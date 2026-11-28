import { Linking, Platform, Pressable, View } from "react-native";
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
import { Button } from "@/ui/Button";
import { colors, space } from "@/ui/theme";
import { useState } from "react";
import { enableCustomerPushNotifications } from "@/lib/push";
import { useToast } from "@/ui/Toast";

export default function CustomerNotificationPreferences() {
  const { t } = useTranslation();
  const toast = useToast();
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const [failed, setFailed] = useState(false);
  const [enabling, setEnabling] = useState(false);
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
          <View style={{ gap: space.sm }}>
            <Button
              variant="secondary"
              label={t(enabling ? "notifPrefs.enabling" : "notifPrefs.enable")}
              loading={enabling}
              onPress={async () => {
                setEnabling(true);
                setFailed(false);
                try {
                  await enableCustomerPushNotifications();
                } catch {
                  setFailed(true);
                } finally {
                  setEnabling(false);
                }
              }}
            />
            <Button
              variant="ghost"
              label={t("notifPrefs.title")}
              onPress={() => void Linking.openSettings().catch(() => setFailed(true))}
            />
          </View>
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
                <View
                  style={{
                    width: 48,
                    height: 28,
                    borderRadius: 14,
                    padding: space.xs,
                    backgroundColor: prefs.data?.[key] ? colors.brand : colors.surface2,
                  }}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: colors.surface,
                      alignSelf: prefs.data?.[key] ? "flex-end" : "flex-start",
                    }}
                  />
                </View>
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
                <View
                  style={{
                    width: 48,
                    height: 28,
                    borderRadius: 14,
                    padding: space.xs,
                    backgroundColor: prefs.data?.[key] ? colors.brand : colors.surface2,
                  }}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: colors.surface,
                      alignSelf: prefs.data?.[key] ? "flex-end" : "flex-start",
                    }}
                  />
                </View>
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
      <ActionError error={update.error || failed} />
    </Page>
  );
}
