import { Stack, Redirect } from "expo-router";
import { ActivityIndicator, View, type TextStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { useSession, useWorkspaceStackGate } from "@/lib/session";
import { colors } from "@/ui/theme";
import { stackHeaderTitleStyle } from "@/ui/navigationTypography";
export default function CustomerStack() {
  const { session, ready } = useSession();
  // One account, one role: admins and the other role's accounts leave this stack.
  const workspaceGate = useWorkspaceStackGate("customer");
  const { t, i18n } = useTranslation();
  if (!ready || !workspaceGate.ready)
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  if (!session) return <Redirect href="/login" />;
  if (workspaceGate.redirect) return <Redirect href={workspaceGate.redirect} />;
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.brand,
        headerStyle: { backgroundColor: colors.surface },
        headerShadowVisible: false,
        headerTitleAlign: "center",
        headerTitleStyle: stackHeaderTitleStyle(i18n.language, "heavy") as TextStyle,
        headerBackTitle: t("common.back"),
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { CustomerErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
