export type TapQueue<T = string> = { current: T | null };

/** Backoff delays for the workspace lookup after a failure; none left means wait for the next foreground. */
export const WORKSPACE_RETRY_DELAYS_MS = [5000, 15000, 30000] as const;

/**
 * Delivers a queued push tap once it can be routed: signed out (goes to login) or signed in with a
 * known workspace. Returns true when it delivered. Clears the queue before delivering, so it runs once.
 */
export function flushQueuedTap<W, T = string>(
  queue: TapQueue<T>,
  state: { signedIn: boolean; workspace: W | null },
  deliver: (tap: T) => void,
): boolean {
  const tap = queue.current;
  if (!tap) return false;
  if (state.signedIn && !state.workspace) return false;
  queue.current = null;
  deliver(tap);
  return true;
}
