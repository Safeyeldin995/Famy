import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import * as Linking from "expo-linking";
import { useTranslation } from "react-i18next";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { resolvePostMobileOAuthRoute } from "@/lib/auth/oauth";
import {
  claimPostOAuthNavigation,
  completeOAuthSessionFromUrl,
  waitForMobileOAuthBrowserSignIn,
} from "@/lib/auth/oauthCallbackSession";
import { takeIncomingAuthUrl } from "@/lib/auth/incomingAuthUrl";
import { OAuthCallbackError } from "@/lib/auth/oauthCallbackUrl";
import {
  leaveSignIn,
  openStartIfSignedIn,
  replaceAfterLoginNavigation,
} from "@/lib/afterLoginNavigation";
import { customerLandingPath, resolveWorkspace } from "@/lib/session";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";

const NOT_PENDING_KEY = "oauth.notPendingBody";

/** Handles OAuth and email-confirmation links (universal link or famy://auth/callback). */
export default function AuthCallbackScreen() {
  const { t } = useTranslation();
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let fallback: ReturnType<typeof setTimeout> | null = null;
    const fail = (key = "oauth.failedBody") => {
      if (!cancelled) setFailedKey(key);
    };
    const go = (path: Parameters<typeof router.replace>[0]) => {
      if (!cancelled) leaveSignIn(path);
    };
    (async () => {
      // A link that arrived while the app was open is newer than the cold-start link.
      const url =
        takeIncomingAuthUrl() ??
        (await Linking.getInitialURL()) ??
        (await new Promise<string | null>((resolve) => {
          const sub = Linking.addEventListener("url", (e) => {
            sub.remove();
            resolve(e.url);
          });
          setTimeout(() => {
            sub.remove();
            resolve(null);
          }, 500);
        }));
      if (cancelled) return;
      // Implicit flow: tokens in the fragment go to setSession, and only while a
      // sign-in started on this phone is pending (oauthCallbackSession.ts).
      const outcome = await completeOAuthSessionFromUrl(url);
      // oauth.ts may still be storing the session from the same redirect.
      if (outcome === "no_tokens") await waitForMobileOAuthBrowserSignIn();
      if (cancelled) return;
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        fail();
        return;
      }
      // login.tsx may be moving on for the same sign-in: only one screen navigates.
      if (!claimPostOAuthNavigation(data.session.access_token)) {
        // If it already moved before this screen opened, step back to it.
        fallback = setTimeout(() => {
          if (cancelled) return;
          if (router.canGoBack()) router.back();
          else router.replace("/");
        }, 4000);
        return;
      }
      const route = await resolvePostMobileOAuthRoute();
      if (cancelled) return;
      if (route.kind === "setup") {
        go("/oauth-setup");
        return;
      }
      if (route.kind === "web_admin") {
        go("/workspace-on-web");
        return;
      }
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) {
        go(route.path as "/home");
        return;
      }
      const { workspace } = await resolveWorkspace(user.id);
      if (cancelled) return;
      // Same as login.tsx: admin accounts work on the web.
      if (workspace === "admin") {
        go("/workspace-on-web");
        return;
      }
      const defaultPath =
        workspace === "provider" ? "/dashboard" : await customerLandingPath(user.id);
      if (cancelled) return;
      await replaceAfterLoginNavigation(workspace, defaultPath);
    })().catch(async (e: unknown) => {
      if (e instanceof OAuthCallbackError) {
        fail(e.messageKey);
        return;
      }
      if (cancelled || (await openStartIfSignedIn().catch(() => false))) return;
      fail("oauth.failedBody");
    });
    return () => {
      cancelled = true;
      if (fallback) clearTimeout(fallback);
    };
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      {failedKey ? (
        <View style={styles.center} testID="oauth-callback-failed">
          <Text size="lg" weight="heavy">
            {t("oauth.failedTitle")}
          </Text>
          <Text tone="muted">{t(failedKey)}</Text>
          {failedKey === NOT_PENDING_KEY ? (
            // Nobody was signed in by this link: the start screen decides (home or login).
            <Button
              testID="oauth-callback-continue"
              label={t("auth.continue")}
              onPress={() => router.replace("/")}
            />
          ) : (
            <Button label={t("oauth.backToLogin")} onPress={() => router.replace("/login")} />
          )}
        </View>
      ) : (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brand} />
          <Text tone="muted">{t("oauth.signingIn")}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xxl },
});