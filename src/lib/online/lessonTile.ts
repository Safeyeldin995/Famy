/** What a lesson tile shows for one camera; shared by the website and the app. */
export type CameraTileState = "off" | "loading" | "on";

export function cameraTileState(
  camera: { isMuted: boolean; track?: unknown } | null | undefined,
): CameraTileState {
  if (!camera || camera.isMuted) return "off";
  return camera.track ? "on" : "loading";
}

/**
 * The camera to show out of everything one person publishes as a camera, oldest first. While a
 * camera track is being replaced both are listed; the newest one that works wins.
 */
export function currentCamera<T extends { isMuted: boolean; track?: unknown }>(
  cameras: T[],
): T | null {
  const newestFirst = [...cameras].reverse();
  return newestFirst.find((c) => cameraTileState(c) === "on") ?? newestFirst[0] ?? null;
}

/**
 * The name to use when the booking's own name for the other person is not loaded. The room's
 * participant name is not used: the token carries a fixed English word there, not a name.
 */
export function otherPersonFallbackKey(
  identity: string,
): "provider2.unnamed" | "pro.common.customer" {
  return identity.startsWith("provider:") ? "provider2.unnamed" : "pro.common.customer";
}
