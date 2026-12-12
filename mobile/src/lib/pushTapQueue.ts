export type TapQueue = { current: string | null };

/** Backoff delays for the workspace lookup after a failure; none left means wait for the next foreground. */
export const WORKSPACE_RETRY_DELAYS_MS = [5000, 15000, 30000] as const;

/**
 * Delivers a queued push tap once it can be routed: signed out (goes to login) or signed in with a
 * known workspace. Returns true when it delivered. Clears the queue before delivering, so it runs once.
 */
export function flushQueuedTap<W>(
  queue: TapQueue,
  state: { signedIn: boolean; workspace: W | null },
  deliver: (link: string) => void,
): boolean {
  const link = queue.current;
  if (!link) return false;
  if (state.signedIn && !state.workspace) return false;
  queue.current = null;
  deliver(link);
  return true;
}
