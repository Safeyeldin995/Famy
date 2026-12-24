export type MobilePushWorkspace = "customer" | "provider";

export type MobileOsPermission = "granted" | "denied" | "undetermined";

/**
 * What the phone's answer means for asking. On Android 13 and newer, notifications are off
 * until the first question, so expo-notifications reports "denied" for a person who was never
 * asked; only canAskAgain tells it apart from a refusal the app cannot ask about again.
 */
export function mobileOsPermission(os: {
  status: string;
  canAskAgain: boolean;
}): MobileOsPermission {
  if (os.status === "granted") return "granted";
  return os.status === "denied" && !os.canAskAgain ? "denied" : "undetermined";
}

/**
 * Signed-in customers and providers: explain + request once, on the first app
 * open after sign-in, while permission is undetermined. (Guests are never
 * asked; PushBridge only runs this with a session.) Customers used to be asked
 * only after their first booking, which left most of them unreachable.
 */
export function shouldShowMobileLaunchPushModal(
  _workspace: MobilePushWorkspace,
  permission: MobileOsPermission,
  promptSeen: boolean,
): boolean {
  if (permission !== "undetermined") return false;
  if (promptSeen) return false;
  return true;
}

/** Customer: also offered after the first booking (or from settings) if not seen yet. */
export function shouldShowMobileCustomerExplanationPushModal(
  permission: MobileOsPermission,
  promptSeen: boolean,
): boolean {
  if (permission !== "undetermined") return false;
  if (promptSeen) return false;
  return true;
}
