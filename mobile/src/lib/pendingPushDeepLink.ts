import AsyncStorage from "@react-native-async-storage/async-storage";

export const PENDING_PUSH_DEEP_LINK_KEY = "famy.mobilePush.pendingDeepLink";

export async function stashPendingPushDeepLink(
  deepLink: string,
  recipient: string | null,
): Promise<void> {
  if (!deepLink || deepLink === "/") return;
  await AsyncStorage.setItem(PENDING_PUSH_DEEP_LINK_KEY, JSON.stringify({ deepLink, recipient }));
}

/** A saved link belongs to one sign-in: on a shared phone the next account must not open it. */
export async function clearPendingPushDeepLink(): Promise<void> {
  await AsyncStorage.removeItem(PENDING_PUSH_DEEP_LINK_KEY);
}

/** Reads the saved link once. It opens only for the account the push was sent to, when known. */
export async function consumePendingPushDeepLink(userId: string | null): Promise<string | null> {
  const value = await AsyncStorage.getItem(PENDING_PUSH_DEEP_LINK_KEY);
  if (value) await AsyncStorage.removeItem(PENDING_PUSH_DEEP_LINK_KEY);
  // Saved by an app version that kept only the link.
  if (!value || value.startsWith("/")) return value;
  try {
    const saved = JSON.parse(value) as { deepLink?: unknown; recipient?: unknown };
    if (typeof saved.deepLink !== "string") return null;
    return saved.recipient && saved.recipient !== userId ? null : saved.deepLink;
  } catch {
    return null;
  }
}
