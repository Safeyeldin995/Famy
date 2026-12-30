import { Pressable } from "react-native";
import { useTranslation } from "react-i18next";
import { AppleMark } from "@/ui/auth/OAuthBrandMarks";
import { Text } from "@/ui/Text";
import { colors } from "@/ui/theme";
import type { StyleProp, ViewStyle } from "react-native";

type Props = {
  disabled: boolean;
  loading: boolean;
  onPress: () => void;
  oauthBtnStyle: StyleProp<ViewStyle>;
  oauthAppleStyle: StyleProp<ViewStyle>;
  oauthPressedStyle: StyleProp<ViewStyle>;
  oauthDisabledStyle: StyleProp<ViewStyle>;
};

export function OAuthAppleSignInButton({
  disabled,
  loading,
  onPress,
  oauthBtnStyle,
  oauthAppleStyle,
  oauthPressedStyle,
  oauthDisabledStyle,
}: Props) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID="auth-apple"
      accessibilityRole="button"
      accessibilityLabel={
        loading ? t("oauth.redirectingApple") : t("oauth.continueWithApple")
      }
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        oauthBtnStyle,
        oauthAppleStyle,
        pressed && oauthPressedStyle,
        disabled && oauthDisabledStyle,
      ]}
    >
      <AppleMark color={colors.paymentMarkForeground} />
      <Text weight="heavy" style={{ color: colors.paymentMarkForeground }}>
        {loading ? t("oauth.redirectingApple") : t("oauth.continueWithApple")}
      </Text>
    </Pressable>
  );
}
