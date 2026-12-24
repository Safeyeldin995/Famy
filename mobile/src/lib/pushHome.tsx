import { useEffect, useSyncExternalStore } from "react";

/**
 * Whether a workspace home is really on screen. The path alone is not enough: a provider who has
 * not applied yet passes through /dashboard while ProviderGate loads.
 */
let mounted = 0;
const listeners = new Set<() => void>();

function change(by: number) {
  mounted += by;
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Rendered by each tab layout behind its gates, so it exists only once the person is let in. */
export function PushHome(): null {
  useEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
  return null;
}

export function useTabsOnScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mounted > 0,
    () => false,
  );
}
