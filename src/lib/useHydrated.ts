import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

/**
 * False on the server and during hydration, true once React owns the page.
 * Use it to keep controls that only work after hydration (their click handlers
 * do not exist yet) from accepting input that would be silently lost.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
}
