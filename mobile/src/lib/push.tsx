import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mapNotificationDeepLink, type PushWorkspace } from "@shared/push/mapNotificationDeepLink";
import { supabase } from "./supabase";
import { resolveWorkspace, useSession, type Workspace } from "./session";
import { useQueryClient } from "@tanstack/react-query";
import { bookingPushInvalidationKeys, invalidateQueryKeyList } from "./cacheInvalidation";
import { flushQueuedTap, WORKSPACE_RETRY_DELAYS_MS } from "./pushTapQueue";
import { stashPendingPushDeepLink } from "./pendingPushDeepLink";
import { navigatePushTarget } from "./pushNavigation";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";
import { captureMobileSentryException } from "./sentry";
import { pushDeviceState, type PushDeviceState } from "./pushDeviceState";
import {
  shouldShowMobileCustomerExplanationPushModal,
  shouldShowMobileLaunchPushModal,
  type MobileOsPermission,
} from "@shared/push/mobilePromptPolicy";

const PROMPT_SEEN_KEY = "famy.mobilePush.promptSeen";
const ACTIVE_TOKEN_KEY = "famy.mobilePush.activeToken";

let openExplanationPrompt: (() => void) | null = null;

/** After the first booking (or from settings), show the explanation modal once. */
export function openCustomerPushExplanationPrompt(): void {
  openExplanationPrompt?.();
}

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

let androidChannelReady = false;

async function ensureAndroidChannel() {
  if (androidChannelReady || Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", {
    name: "Famy",
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: colors.brand,
  });
  androidChannelReady = true;
}

function expoProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId;
}

async function fetchExpoPushToken(): Promise<string | null> {
  const projectId = expoProjectId();
  if (!projectId) return null;
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  return token.data ?? null;
}

async function registerTokenWithBackend(token: string) {
  const platform = Platform.OS === "ios" ? "ios" : "android";
  const { error } = await supabase.rpc("register_device_push_token", {
    p_token: token,
    p_platform: platform,
  });
  if (error) throw error;
  await AsyncStorage.setItem(ACTIVE_TOKEN_KEY, token);
}

/**
 * Register when permission is granted; re-register when the Expo token changes.
 * Runs on sign-in and every time the app comes back to the foreground, so a
 * token that the server revoked (or a permission turned on in system
 * settings) is picked up without the user doing anything. Failures are
 * reported to Sentry instead of disappearing silently.
 */
export async function syncPushRegistration(): Promise<void> {
  if (!Device.isDevice || Platform.OS === "web") return;
  try {
    await ensureAndroidChannel();
    const { status: existing } = await Notifications.getPermissionsAsync();
    if (existing !== "granted") return;
    const token = await fetchExpoPushToken();
    if (!token) {
      captureMobileSentryException(new Error("push_token_unavailable"), { stage: "expo_token" });
      return;
    }
    // Always upsert: the server may have revoked this token (DeviceNotRegistered,
    // sign-out on another account) even though the device still has it.
    await registerTokenWithBackend(token);
  } catch (error) {
    captureMobileSentryException(error, { stage: "push_registration" });
  }
}

export async function revokeActivePushToken(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(ACTIVE_TOKEN_KEY);
    if (token) {
      await supabase.rpc("revoke_device_push_token", { p_token: token });
      await AsyncStorage.removeItem(ACTIVE_TOKEN_KEY);
    }
  } catch {
    // Best-effort before sign-out; never block logout.
  }
}

export async function signOutWithPushRevoke(): Promise<{ error: Error | null }> {
  await revokeActivePushToken();
  const { error } = await supabase.auth.signOut();
  return { error: error ?? null };
}

function deepLinkFromResponse(
  response: Notifications.NotificationResponse | null | undefined,
): string | null {
  const data = response?.notification.request.content.data as { deepLink?: unknown } | undefined;
  return typeof data?.deepLink === "string" ? data.deepLink : null;
}

function toPushWorkspace(workspace: Workspace): PushWorkspace {
  return workspace === "provider" ? "provider" : "customer";
}

function handlePushDeepLink(
  deepLink: string | null,
  workspace: Workspace | null,
  signedIn: boolean,
) {
  if (!deepLink) return;
  if (!signedIn) {
    void stashPendingPushDeepLink(deepLink);
    router.push("/login");
    return;
  }
  // Signed in but the role lookup has not succeeded yet (offline): the caller queues the tap.
  if (!workspace) return;
  navigatePushTarget(mapNotificationDeepLink(deepLink, toPushWorkspace(workspace)));
}

function pushSupported(): boolean {
  return Device.isDevice && Platform.OS !== "web";
}

/** The real push state of this phone: OS permission and a token Famy knows (issue #681). */
export async function readPushDeviceState(): Promise<PushDeviceState> {
  if (!pushSupported()) return "unsupported";
  const permission = await Notifications.getPermissionsAsync();
  const hasToken = !!(await AsyncStorage.getItem(ACTIVE_TOKEN_KEY));
  return pushDeviceState({
    supported: true,
    status: permission.status,
    canAskAgain: permission.canAskAgain,
    hasToken,
  });
}

/**
 * Settings action for customers and providers. Asks the OS again when it
 * still can; never reports "on" before the token is registered with Famy.
 * Returns "blocked" when only the system settings can turn push on.
 */
export async function enablePushNotifications(): Promise<PushDeviceState> {
  if (!pushSupported()) return "unsupported";
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.status !== "granted") {
    if (current.status === "denied" && !current.canAskAgain) return "blocked";
    const requested = await Notifications.requestPermissionsAsync();
    if (requested.status !== "granted") return requested.canAskAgain ? "off" : "blocked";
  }
  const token = await fetchExpoPushToken();
  if (!token) throw new Error("push_token_unavailable");
  await registerTokenWithBackend(token);
  await AsyncStorage.setItem(PROMPT_SEEN_KEY, "1");
  return "on";
}

export function PushBridge() {
  const { session, ready } = useSession();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [promptOpen, setPromptOpen] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const handledColdStart = useRef(false);
  const queuedTap = useRef<string | null>(null);
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0);
  const retryIndex = useRef(0);
  // Latest values for listeners, so a queued tap never reads stale closure state.
  const sessionRef = useRef(session);
  const workspaceRef = useRef(workspace);
  sessionRef.current = session;
  workspaceRef.current = workspace;

  const flushTap = useCallback(() => {
    flushQueuedTap(
      queuedTap,
      { signedIn: !!sessionRef.current, workspace: workspaceRef.current },
      (link) => handlePushDeepLink(link, workspaceRef.current, !!sessionRef.current),
    );
  }, []);

  useEffect(() => {
    retryIndex.current = 0;
    if (!session?.user.id) {
      queuedTap.current = null;
      setWorkspace(null);
      return;
    }
    // A different signed-in user starts from an unknown workspace.
    setWorkspace(null);
    setWorkspaceAttempt((n) => n + 1);
  }, [session?.user.id]);

  useEffect(() => {
    if (!session?.user.id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    resolveWorkspace(session.user.id)
      .then((r) => {
        if (!cancelled) setWorkspace(r.workspace);
      })
      .catch(() => {
        // Offline: back off 5s, 15s, 30s, then wait for the next foreground.
        if (cancelled) return;
        const delay = WORKSPACE_RETRY_DELAYS_MS[retryIndex.current++];
        if (delay !== undefined) timer = setTimeout(() => setWorkspaceAttempt((n) => n + 1), delay);
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [session?.user.id, workspaceAttempt]);

  useEffect(() => {
    if (!session?.user.id || workspace || Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      retryIndex.current = 0;
      setWorkspaceAttempt((n) => n + 1);
    });
    return () => sub.remove();
  }, [session?.user.id, workspace]);

  useEffect(() => {
    if (workspace) flushTap();
  }, [workspace, flushTap]);

  useEffect(() => {
    openExplanationPrompt = () => {
      void (async () => {
        if (!Device.isDevice || Platform.OS === "web" || !session) return;
        const { status: existing } = await Notifications.getPermissionsAsync();
        const permission = existing as MobileOsPermission;
        const seen = (await AsyncStorage.getItem(PROMPT_SEEN_KEY)) === "1";
        if (!shouldShowMobileCustomerExplanationPushModal(permission, seen)) return;
        setPromptOpen(true);
      })();
    };
    return () => {
      openExplanationPrompt = null;
    };
  }, [session]);

  const runPromptFlow = useCallback(async () => {
    if (!Device.isDevice || Platform.OS === "web" || !session || !workspace) return;
    try {
      const { status: existing } = await Notifications.getPermissionsAsync();
      const permission = existing as MobileOsPermission;
      if (permission === "granted") {
        await syncPushRegistration();
        return;
      }
      const seen = (await AsyncStorage.getItem(PROMPT_SEEN_KEY)) === "1";
      const ws = workspace === "provider" ? "provider" : "customer";
      if (shouldShowMobileLaunchPushModal(ws, permission, seen)) setPromptOpen(true);
    } catch (error) {
      // Permission or token failures must not break the app shell.
      captureMobileSentryException(error, { stage: "push_prompt" });
    }
  }, [session, workspace]);

  useEffect(() => {
    if (!ready || !session || !workspace) return;
    void runPromptFlow();
  }, [ready, session, workspace, runPromptFlow]);

  useEffect(() => {
    if (!session || Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncPushRegistration();
    });
    return () => sub.remove();
  }, [session]);

  useEffect(() => {
    if (Platform.OS === "web") return;

    const refreshSub = Notifications.addNotificationReceivedListener(() => {
      if (!session) return;
      void invalidateQueryKeyList(qc, bookingPushInvalidationKeys());
    });

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      queuedTap.current = deepLinkFromResponse(response);
      flushTap();
    });

    if (!handledColdStart.current && ready) {
      handledColdStart.current = true;
      void Notifications.getLastNotificationResponseAsync().then((response) => {
        if (response) {
          queuedTap.current = deepLinkFromResponse(response);
          flushTap();
        }
      });
    }

    return () => {
      refreshSub.remove();
      sub.remove();
    };
  }, [ready, session, workspace, qc, flushTap]);

  const onEnable = async () => {
    setPromptOpen(false);
    await AsyncStorage.setItem(PROMPT_SEEN_KEY, "1");
    const { status } = await Notifications.requestPermissionsAsync();
    if (status === "granted") await syncPushRegistration();
  };

  const onDismiss = async () => {
    setPromptOpen(false);
    await AsyncStorage.setItem(PROMPT_SEEN_KEY, "1");
  };

  if (!promptOpen) return null;

  const bodyKey = workspace === "provider" ? "mobilePush.bodyProvider" : "mobilePush.bodyCustomer";

  return (
    <Modal transparent animationType="fade" visible={promptOpen} onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text weight="heavy" size="lg">
            {t("mobilePush.title")}
          </Text>
          <Text tone="muted">{t(bodyKey)}</Text>
          <View style={styles.actions}>
            <Button label={t("mobilePush.enable")} onPress={() => void onEnable()} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("mobilePush.notNow")}
              onPress={() => void onDismiss()}
              style={styles.notNow}
            >
              <Text tone="muted">{t("mobilePush.notNow")}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: space.xl,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.xl,
    gap: space.md,
  },
  actions: { gap: space.sm, marginTop: space.sm },
  notNow: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
