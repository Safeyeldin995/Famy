export type MobilePushWorkspace = "customer" | "provider";

export type MobileOsPermission = "granted" | "denied" | "undetermined";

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
