import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { AVATAR_STYLES, type AvatarStyle } from "@shared/avatar/avatarStyle";
import { Text } from "../Text";
import { radius, selectionControl, space } from "../theme";

/**
 * «النوع» at sign-up (required): male or female. Saved as `profiles.avatar_style`,
 * it picks the illustrated man or woman shown while the account has no photo.
 */
export function SignupGenderChoice({
  value,
  onChange,
  disabled,
}: {
  value: AvatarStyle | null;
  onChange: (value: AvatarStyle) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.sm }}>
      <Text size="sm" weight="bold" tone="muted">
        {t("signupGender.label")}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("signupGender.label")}
        style={{ flexDirection: "row", gap: space.sm }}
      >
        {AVATAR_STYLES.map((option) => {
          const active = value === option;
          return (
            <Pressable
              key={option}
              testID={`signup-gender-${option}`}
              accessibilityRole="radio"
              accessibilityLabel={t(`signupGender.${option}`)}
              accessibilityState={{ checked: active, disabled: !!disabled }}
              disabled={disabled}
              onPress={() => onChange(option)}
              style={[
                active ? selectionControl.selected : selectionControl.unselected,
                {
                  flex: 1,
                  minHeight: 48,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingVertical: space.md,
                  borderRadius: radius.lg,
                },
              ]}
            >
              <Text weight="bold" tone={active ? "brand" : "muted"}>
                {t(`signupGender.${option}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
