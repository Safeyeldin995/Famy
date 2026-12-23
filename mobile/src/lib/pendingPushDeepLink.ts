import AsyncStorage from "@react-native-async-storage/async-storage";

export const PENDING_PUSH_DEEP_LINK_KEY = "famy.mobilePush.pendingDeepLink";

export async function stashPendingPushDeepLink(deepLink: string): Promise<void> {
  if (!deepLink || deepLink === "/") return;
  await AsyncStorage.setItem(PENDING_PUSH_DEEP_LINK_KEY, deepLink);
}

/** A saved link belongs to one sign-in: on a shared phone the next account must not open it. */
export async function clearPendingPushDeepLink(): Promise<void> {
  await AsyncStorage.removeItem(PENDING_PUSH_DEEP_LINK_KEY);
}

export async function consumePendingPushDeepLink(): Promise<string | null> {
  const value = await AsyncStorage.getItem(PENDING_PUSH_DEEP_LINK_KEY);
  if (value) await AsyncStorage.removeItem(PENDING_PUSH_DEEP_LINK_KEY);
  return value;
}
