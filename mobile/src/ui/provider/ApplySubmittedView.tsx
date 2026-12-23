import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import { I18nManager } from "react-native";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

/**
 * Shown after the application is sent. Nothing here is required for approval:
 * the rows under «يمكنك تحسين ملفك» are optional, and support is one tap away.
 * Sign out and account deletion stay in the header menu.
 */
export function ApplySubmittedView({
  changesRequested,
  reason,
  hoursMissing = false,
}: {
  changesRequested: boolean;
  reason?: string | null;
  /** No working hours saved (the default hours failed after submit). */
  hoursMissing?: boolean;
}) {
  const { t } = useTranslation();
  const Chevron = I18nManager.isRTL ? ChevronLeft : ChevronRight;
  const steps = [
    { key: "sent", label: t("providerApply.submitted.sent"), state: "done" as const },
    { key: "reviewing", label: t("providerApply.submitted.reviewing"), state: "now" as const },
    { key: "approved", label: t("providerApply.submitted.approved"), state: "next" as const },
  ];
  const optional = [
    { key: "about", item: "about", title: "about", hint: "aboutHint" },
    { key: "hours", item: "hours", title: "hours", hint: "hoursHint" },
  ] as const;

  return (
    <View style={{ gap: space.lg }} testID="apply-submitted">
      {changesRequested ? (
        <View
          testID="apply-changes"
          style={{
            backgroundColor: colors.warningTint,
            borderRadius: radius.md,
            padding: space.md,
            gap: space.sm,
          }}
        >
          <Text weight="heavy">{t("providerApply.submitted.changesTitle")}</Text>
          {reason ? <Text>{reason}</Text> : null}
          <Button
            testID="apply-edit"
            label={t("providerApply.submitted.changesAction")}
            onPress={() => router.push("/pro-apply?step=1")}
          />
        </View>
      ) : (
        <View style={{ alignItems: "center", gap: space.sm, paddingTop: space.xl }}>
          <View
            style={{
              width: 96,
              height: 96,
              borderRadius: 48,
              backgroundColor: colors.successTint,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Check size={44} color={colors.success} />
          </View>
          <Text
            size="title"
            weight="heavy"
            accessibilityRole="header"
            style={{ textAlign: "center" }}
          >
            {t("providerApply.submitted.title")}
          </Text>
          <Text tone="muted" style={{ textAlign: "center" }}>
            {t("providerApply.submitted.body")}
          </Text>
        </View>
      )}

      <View
        style={{
          backgroundColor: colors.surface,
          borderRadius: radius.lg,
          paddingHorizontal: space.md,
        }}
      >
        {steps.map((step, index) => (
          <View
            key={step.key}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.md,
              minHeight: 48,
              borderTopWidth: index === 0 ? 0 : 1,
              borderTopColor: colors.border,
            }}
          >
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor:
                  step.state === "done"
                    ? colors.success
                    : step.state === "now"
                      ? colors.brand
                      : colors.border,
              }}
            >
              {step.state === "done" ? (
                <Check size={13} color={colors.background} />
              ) : (
                <Text size="xs" weight="heavy" style={{ color: colors.background }}>
                  {index + 1}
                </Text>
              )}
            </View>
            <Text weight={step.state === "now" ? "heavy" : "regular"} style={{ flex: 1 }}>
              {step.label}
            </Text>
          </View>
        ))}
      </View>

      {hoursMissing ? (
        <View
          testID="apply-hours-missing"
          style={{
            backgroundColor: colors.warningTint,
            borderRadius: radius.md,
            padding: space.md,
            gap: space.sm,
          }}
        >
          <Text weight="heavy">{t("providerApply.submitted.hoursMissingTitle")}</Text>
          <Text>{t("providerApply.submitted.hoursMissingBody")}</Text>
          <Button
            testID="apply-hours-set"
            label={t("providerApply.submitted.hoursMissingAction")}
            onPress={() =>
              router.push({ pathname: "/pro-setup/[item]", params: { item: "hours" } })
            }
          />
        </View>
      ) : null}

      <View>
        <Text weight="bold">{t("providerApply.submitted.optionalTitle")}</Text>
        {optional.map((row) => (
          <Pressable
            key={row.key}
            testID={`apply-optional-${row.key}`}
            accessibilityRole="button"
            accessibilityLabel={t(`providerApply.submitted.${row.title}`)}
            onPress={() =>
              router.push({ pathname: "/pro-setup/[item]", params: { item: row.item } })
            }
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.md,
              minHeight: 56,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text>{t(`providerApply.submitted.${row.title}`)}</Text>
              <Text size="sm" tone="muted">
                {t(`providerApply.submitted.${row.hint}`)}
              </Text>
            </View>
            <Chevron size={18} color={colors.muted} />
          </Pressable>
        ))}
      </View>

      <Button
        testID="apply-support"
        variant="secondary"
        label={t("providerApply.submitted.support")}
        onPress={() => router.push("/pro-help")}
      />
    </View>
  );
}
