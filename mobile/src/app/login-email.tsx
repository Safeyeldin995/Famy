import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button } from "@/ui/Button";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { Text } from "@/ui/Text";
import { space } from "@/ui/theme";

/** Email sign-in UI shell (checkout logic lands in issue 850). */
export default function LoginEmail() {
  const { t } = useTranslation();
  return (
    <KeyboardFormScreen
      footer={<Button label={t("oauth.backToLogin")} onPress={() => router.back()} />}
      contentContainerStyle={{ gap: space.lg, padding: space.xxl }}
    >
      <View style={{ gap: space.sm }}>
        <Text size="display" weight="bold">
          {t("oauth.continueWithEmail")}
        </Text>
        <Text tone="muted">{t("auth.welcomeBody")}</Text>
      </View>
      <Text tone="muted" size="sm">
        {t("oauth.failedBody")}
      </Text>
    </KeyboardFormScreen>
  );
}
