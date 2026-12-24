import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Redirect } from "expo-router";
import { customerLandingPath, resolveWorkspace, useSession, type Workspace } from "@/lib/session";
import { colors } from "@/ui/theme";
import { isNetworkError } from "@/lib/networkError";
import { consumePendingPushDeepLink } from "@/lib/pendingPushDeepLink";
import {
  resolvePostLoginNavigation,
  type PostLoginHref,
} from "@shared/push/resolvePostLoginNavigation";
import { signOutOrClearLocal } from "@/lib/signOutSafe";
import { isOnboarded } from "@/lib/onboarding";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";

/** Entry: send signed-out users to login and signed-in users to their workspace. */
export default function Index() {
  const { t } = useTranslation();
  const { session, ready } = useSession();
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadOffline, setLoadOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [customerPath, setCustomerPath] = useState<"/home" | "/setup" | "/oauth-setup" | null>(
    null,
  );
  const [pushTarget, setPushTarget] = useState<PostLoginHref | null>(null);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    isOnboarded().then((value) => {
      if (!cancelled) setOnboarded(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setLoadFailed(false);
    (async () => {
      const r = await resolveWorkspace(session.user.id);
      const path =
        r.workspace === "customer" ? await customerLandingPath(session.user.id) : "/home";
      if (cancelled) return;
      // A sign-in that could not read the role ends here: open the push link it left. An
      // unfinished or admin account goes to its own screen, and the link is dropped.
      const link = await consumePendingPushDeepLink(session.user.id).catch(() => null);
      if (link && path === "/home" && r.workspace !== "admin") {
        setPushTarget(resolvePostLoginNavigation(link, r.workspace, path));
      }
      setCustomerPath(path);
      setWorkspace(r.workspace);
    })().catch((error) => {
      // Offline or server error: stay here with a retry. Never route to login for it.
      if (cancelled) return;
      setLoadOffline(isNetworkError(error));
      setLoadFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [session, attempt]);

  if (session && !workspace && loadFailed) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          padding: 24,
          backgroundColor: colors.background,
        }}
      >
        <Text tone="danger" style={{ textAlign: "center" }}>
          {t(loadOffline ? "auth.otpOffline" : "common.somethingWentWrong")}
        </Text>
        <Button
          label={t("common.retry")}
          variant="secondary"
          onPress={() => {
            setLoadFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
        <Button
          label={t("profile.logout")}
          variant="secondary"
          onPress={() => {
            void signOutOrClearLocal();
          }}
        />
      </View>
    );
  }

  if (!ready || onboarded === null || (session && !workspace)) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.background,
        }}
      >
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }
  if (!session) return <Redirect href={onboarded ? "/login" : "/onboarding"} />;
  if (pushTarget) return <Redirect href={pushTarget as never} />;
  if (workspace === "customer") return <Redirect href={customerPath ?? "/home"} />;
  if (workspace === "provider") return <Redirect href="/dashboard" />;
  return <Redirect href="/workspace-on-web" />;
}
