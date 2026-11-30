/**
 * Whether push really works on this phone (issue #681). The settings
 * switches are server preferences; this is the device side: OS permission
 * plus a token registered with Famy.
 */
export type PushDeviceState = "on" | "off" | "blocked" | "unsupported";

export function pushDeviceState(input: {
  supported: boolean;
  status: string;
  canAskAgain: boolean;
  hasToken: boolean;
}): PushDeviceState {
  if (!input.supported) return "unsupported";
  if (input.status === "granted") return input.hasToken ? "on" : "off";
  // iOS after one refusal, Android 13+ after two: only system settings can turn it on.
  if (input.status === "denied" && !input.canAskAgain) return "blocked";
  return "off";
}

/** What the «شغل الإشعارات» button does for each state. */
export function pushEnableAction(state: PushDeviceState): "request" | "openSettings" | null {
  if (state === "off") return "request";
  if (state === "blocked") return "openSettings";
  return null;
}
