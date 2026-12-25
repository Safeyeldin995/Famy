import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { router, usePathname } from "expo-router";
import { useTranslation } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mapNotificationDeepLink, type PushWorkspace } from "@shared/push/mapNotificationDeepLink";
import { supabase } from "./supabase";
import { resolveWorkspace, useSession, type Workspace } from "./session";
import { useQueryClient } from "@tanstack/react-query";
import { bookingPushInvalidationKeys, invalidateQueryKeyList } from "./cacheInvalidation";
import { flushQueuedTap, WORKSPACE_RETRY_DELAYS_MS, type TapQueue } from "./pushTapQueue";
import { useTabsOnScreen } from "./pushHome";
import { stashPendingPushDeepLink } from "./pendingPushDeepLink";
import { navigatePushTarget } from "./pushNavigation";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";
import { captureMobileSentryException } from "./sentry";
import { pushDeviceState, type PushDeviceState } from "./pushDeviceState";
import {
  mobileOsPermission,
  shouldShowMobileCustomerExplanationPushModal,
  shouldShowMobileLaunchPushModal,
} from "@shared/push/mobilePromptPolicy";

const PROMPT_SEEN_KEY = "famy.mobilePush.promptSeen";
const ACTIVE_TOKEN_KEY = "famy.mobilePush.activeToken";
/** A new account already has a session on the password and profile screens: never ask over them. */
const HOME_PATHS = new Set(["/home", "/dashboard"]);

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

/** Real phones only: an emulator is refused in every build people get. */
function pushSupported(): boolean {
  if (Platform.OS === "web") return false;
  if (Device.isDevice) return true;
  if (process.env.EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR === "1") {
    // Emulator test builds only (mobile-apk.yml, backend ci-local): Maestro journeys 29 prove
    // one real push end to end. Expo inlines EXPO_PUBLIC_* at build time, so every other build
    // drops this branch; app.config.js refuses the variable outside ci-local builds and CI
    // checks the production bundle has no trace of this line.
    console.info("[famy-ci-local] push allowed on an emulator");
    return true;
  }
  return false;
}

/** Kept across sign-outs, as the question is asked once per phone. A language change reloads the app: a new start. */
let answeredInThisStart = false;

async function markQuestionAnswered() {
  answeredInThisStart = true;
  await AsyncStorage.setItem(PROMPT_SEEN_KEY, "1");
}

/**
 * True when another question may cover home: the notifications question is not open or still to
 * come, and was not answered since the app started. One question per start is enough.
 */
export async function pushQuestionOutOfTheWay(): Promise<boolean> {
  if (!pushSupported()) return true;
  const permission = mobileOsPermission(await Notifications.getPermissionsAsync());
  const seen = (await AsyncStorage.getItem(PROMPT_SEEN_KEY)) === "1";
  // Read last: the answer may come while the phone is being asked.
  return !answeredInThisStart && !shouldShowMobileLaunchPushModal("customer", permission, seen);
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
  if (!pushSupported()) return;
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

/** `recipient` is the account the push was sent to; pushes sent before it existed have none. */
type PushTap = { deepLink: string; recipient: string | null };

function tapFromResponse(response: Notifications.NotificationResponse): PushTap | null {
  const data = response.notification.request.content.data as
    { deepLink?: unknown; recipient?: unknown } | undefined;
  if (typeof data?.deepLink !== "string") return null;
  return {
    deepLink: data.deepLink,
    recipient: typeof data.recipient === "string" ? data.recipient : null,
  };
}

function toPushWorkspace(workspace: Workspace): PushWorkspace {
  return workspace === "provider" ? "provider" : "customer";
}

function handlePushTap(
  { deepLink, recipient }: PushTap,
  workspace: Workspace | null,
  userId: string | null,
) {
  if (!userId) {
    void stashPendingPushDeepLink(deepLink, recipient);
    router.push("/login");
    return;
  }
  // Sent to another account that used this phone: the app opens, its page does not.
  if (recipient && recipient !== userId) return;
  // Signed in but the role lookup has not succeeded yet (offline): the caller queues the tap.
  if (!workspace) return;
  navigatePushTarget(mapNotificationDeepLink(deepLink, toPushWorkspace(workspace)));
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
    // Asked here, so the launch explanation must not ask a second time.
    await markQuestionAnswered();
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
  const homePath = HOME_PATHS.has(usePathname());
  const atHome = useTabsOnScreen() && homePath;
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const handledColdStart = useRef(false);
  const queuedTap: TapQueue<PushTap> = useRef<PushTap | null>(null);
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0);
  const retryIndex = useRef(0);
  // Latest values for listeners, so a queued tap never reads stale closure state.
  const sessionRef = useRef(session);
  const workspaceRef = useRef(workspace);
  const readyRef = useRef(ready);
  sessionRef.current = session;
  workspaceRef.current = workspace;
  readyRef.current = ready;

  const flushTap = useCallback(() => {
    // The saved session is still loading: "no session" does not mean signed out yet.
    if (!readyRef.current) return;
    flushQueuedTap(
      queuedTap,
      { signedIn: !!sessionRef.current, workspace: workspaceRef.current },
      (tap) => handlePushTap(tap, workspaceRef.current, sessionRef.current?.user.id ?? null),
    );
  }, []);

  useEffect(() => {
    retryIndex.current = 0;
    setPromptOpen(false);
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
    if (ready) flushTap();
  }, [ready, workspace, flushTap]);

  useEffect(() => {
    openExplanationPrompt = () => {
      void (async () => {
        if (!pushSupported() || !session) return;
        const permission = mobileOsPermission(await Notifications.getPermissionsAsync());
        const seen = (await AsyncStorage.getItem(PROMPT_SEEN_KEY)) === "1";
        if (!shouldShowMobileCustomerExplanationPushModal(permission, seen)) return;
        setPromptOpen(true);
      })();
    };
    return () => {
      openExplanationPrompt = null;
    };
  }, [session]);

  // Registers when the permission is already there; does nothing otherwise.
  useEffect(() => {
    if (ready && session && workspace) void syncPushRegistration();
  }, [ready, session, workspace]);

  // The launch question: read fresh each time home comes on screen, never held for later.
  useEffect(() => {
    if (!atHome || !session?.user.id || !workspace || !pushSupported()) return;
    let cancelled = false;
    void (async () => {
      try {
        const permission = mobileOsPermission(await Notifications.getPermissionsAsync());
        const seen = (await AsyncStorage.getItem(PROMPT_SEEN_KEY)) === "1";
        const ws = workspace === "provider" ? "provider" : "customer";
        if (!cancelled && shouldShowMobileLaunchPushModal(ws, permission, seen)) {
          setPromptOpen(true);
        }
      } catch (error) {
        // Permission failures must not break the app shell.
        captureMobileSentryException(error, { stage: "push_prompt" });
      }
    })();
    return () => {
      cancelled = true;
      // A link or a tapped push left home: not answered, so not seen; home asks again.
      setPromptOpen(false);
    };
  }, [atHome, session?.user.id, workspace]);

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

    const takeTap = (response: Notifications.NotificationResponse) => {
      queuedTap.current = tapFromResponse(response);
      // The phone keeps the last tap while the process lives, and Android Back then reopening
      // the app mounts this again: without clearing, the old page would open a second time.
      Notifications.clearLastNotificationResponse();
      flushTap();
    };
    const sub = Notifications.addNotificationResponseReceivedListener(takeTap);

    if (!handledColdStart.current && ready) {
      handledColdStart.current = true;
      void Notifications.getLastNotificationResponseAsync().then((response) => {
        if (response) takeTap(response);
      });
    }

    return () => {
      refreshSub.remove();
      sub.remove();
    };
  }, [ready, session, workspace, qc, flushTap]);

  const onEnable = async () => {
    setPromptOpen(false);
    await markQuestionAnswered();
    try {
      // expo-notifications: Android 13+ needs a channel before the system question.
      await ensureAndroidChannel();
      const { status } = await Notifications.requestPermissionsAsync();
      if (status === "granted") await syncPushRegistration();
    } catch (error) {
      captureMobileSentryException(error, { stage: "push_prompt" });
    }
  };

  const onDismiss = async () => {
    setPromptOpen(false);
    await markQuestionAnswered();
  };

  if (!promptOpen) return null;

  const bodyKey = workspace === "provider" ? "mobilePush.bodyProvider" : "mobilePush.bodyCustomer";

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text weight="heavy" size="lg">
            {t("mobilePush.title")}
          </Text>
          <Text tone="muted">{t(bodyKey)}</Text>
          <View style={styles.actions}>
            <Button
              testID="push-prompt-enable"
              label={t("mobilePush.enable")}
              onPress={() => void onEnable()}
            />
            <Pressable
              testID="push-prompt-not-now"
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
