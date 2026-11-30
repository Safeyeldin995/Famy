import { Platform, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
  type NotificationPreferences,
} from "@/lib/provider/profileQueries";
import { Page, QueryState } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { proCard } from "@/ui/provider/cards";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { useToast } from "@/ui/Toast";
import { PushDeviceStatus } from "@/ui/PushDeviceStatus";

type ToggleKey = Extract<
  keyof NotificationPreferences,
  `${string}_push` | `${string}_email` | "campaign_in_app"
>;

function ToggleRow({
  label,
  sub,
  on,
  onToggle,
  disabled,
}: {
  label: string;
  sub?: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onToggle}
      style={{
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: space.md,
        paddingVertical: space.sm,
      }}
    >
      <View style={{ flex: 1, gap: space.xs }}>
        <Text weight="bold">{label}</Text>
        {sub ? (
          <Text tone="muted" size="sm">
            {sub}
          </Text>
        ) : null}
      </View>
      <Text tone={on ? "brand" : "muted"} size="sm" weight="bold">
        {t(on ? "providerNotificationPolish.on" : "providerNotificationPolish.off")}
      </Text>
      <View
        style={{
          width: 48,
          height: 28,
          borderRadius: 14,
          backgroundColor: on ? colors.brand : colors.border,
          justifyContent: "center",
          paddingHorizontal: space.xs,
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: colors.surface,
            alignSelf: on ? "flex-end" : "flex-start",
          }}
        />
      </View>
    </Pressable>
  );
}

export default function ProNotificationPreferencesScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const prefsQ = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const prefs = prefsQ.data;

  const toggle = (key: ToggleKey) => {
    if (!prefs) return;
    update.mutate({ [key]: !prefs[key] } as Partial<NotificationPreferences>, {
      onSuccess: () => toast.show(t("mobile.settingsSaved")),
    });
  };

  const categories: { key: ToggleKey; label: string; sub: string }[] = [
    {
      key: "booking_push",
      label: t("notifPrefs.bookingUpdates"),
      sub: t("notifPrefs.bookingUpdatesSub"),
    },
    { key: "chat_push", label: t("notifPrefs.chatMessages"), sub: t("notifPrefs.chatMessagesSub") },
    { key: "reminder_push", label: t("notifPrefs.reminders"), sub: t("notifPrefs.remindersSub") },
    { key: "support_push", label: t("notifPrefs.support"), sub: t("notifPrefs.supportSub") },
    { key: "campaign_push", label: t("notifPrefs.marketing"), sub: t("notifPrefs.marketingSub") },
  ];
  const emailCategories: { key: ToggleKey; label: string; sub: string }[] = [
    { key: "booking_email", label: t("notifPrefs.emailBooking"), sub: t("notifPrefs.emailBookingSub") },
    { key: "reminder_email", label: t("notifPrefs.emailReminders"), sub: t("notifPrefs.emailRemindersSub") },
    { key: "provider_email", label: t("notifPrefs.emailAccount"), sub: t("notifPrefs.emailAccountSub") },
  ];

  return (
    <Page
      title={t("notifPrefs.title")}
      header={<ProviderHeader title={t("notifPrefs.title")} />}
      queries={[prefsQ]}
      contentStyle={{ paddingTop: space.sm }}
    >
      {/* Device side first (issue 681): the switches below are useless while push is off here. */}
      {Platform.OS !== "web" ? (
        <View style={proCard.card}>
          <PushDeviceStatus />
        </View>
      ) : null}
      <QueryState query={prefsQ}>
        <View style={proCard.card}>
          {categories.map((row) => (
            <ToggleRow
              key={row.key}
              label={row.label}
              sub={row.sub}
              on={!!prefs?.[row.key]}
              disabled={update.isPending}
              onToggle={() => toggle(row.key)}
            />
          ))}
          <ToggleRow
            label={t("mobilePro.campaignInApp")}
            on={!!prefs?.campaign_in_app}
            disabled={update.isPending}
            onToggle={() => toggle("campaign_in_app")}
          />
        </View>
        <Text size="sm" weight="bold" tone="muted">
          {t("notifPrefs.emailSection")}
        </Text>
        <View style={proCard.card}>
          {emailCategories.map((row) => (
            <ToggleRow
              key={row.key}
              label={row.label}
              sub={row.sub}
              on={!!prefs?.[row.key]}
              disabled={update.isPending}
              onToggle={() => toggle(row.key)}
            />
          ))}
        </View>
        <Text size="xs" tone="muted">
          {t("notifPrefs.emailNote")}
        </Text>
      </QueryState>
    </Page>
  );
}
