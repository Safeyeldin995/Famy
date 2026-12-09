import { JOIN_PREJOIN_MINUTES, sessionJoinWindow } from "@shared/livekit/sessionAccess";

/**
 * Mic and camera buttons always name the current state the same way (issue 749): «الميك شغال» /
 * «الميك مقفول», «الكاميرا شغالة» / «الكاميرا مقفولة». The icon and tint say the same.
 */
export function micButtonLabelKey(
  micEnabled: boolean,
): "onlineSession.micOn" | "onlineSession.micOff" {
  return micEnabled ? "onlineSession.micOn" : "onlineSession.micOff";
}

export function cameraButtonLabelKey(
  camEnabled: boolean,
): "onlineSession.cameraOn" | "onlineSession.cameraOff" {
  return camEnabled ? "onlineSession.cameraOn" : "onlineSession.cameraOff";
}

/**
 * Screen share needs an Android foreground service that the app does not configure,
 * so it is offered to teachers on iOS only.
 */
export function canOfferScreenShare(
  platform: string,
  party: "customer" | "provider" | undefined,
): boolean {
  return party === "provider" && platform === "ios";
}

/** Whether the join window is open at `now`; false for invalid dates. */
export function isJoinWindowOpen(startAt: string, endAt: string, now: Date): boolean {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  return sessionJoinWindow(start, end, now).open;
}

/** True while the lesson is booked and paid but the room has not opened yet. */
export function isBeforeJoinWindow(startAt: string, endAt: string, now: Date): boolean {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  const w = sessionJoinWindow(start, end, now);
  return !w.open && now < w.opensAt;
}

/** Minutes before the start that joining opens (same rule the server checks). */
export const JOIN_OPENS_BEFORE_MINUTES = JOIN_PREJOIN_MINUTES;

/** How often the join button re-checks the window while a booking screen stays open. */
export const JOIN_WINDOW_TICK_MS = 30_000;

/** Parses a JSON body, or returns null for an HTML error page or an empty body. */
export async function readJsonBody<T>(response: {
  json: () => Promise<unknown>;
}): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}
