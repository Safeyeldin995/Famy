/**
 * Start-up must never wait forever (issue #672). Fonts that fail to load, or
 * take too long, fall back to the system font; the native splash has a last
 * resort timer in the root layout in case nothing else hides it.
 */
export const FONT_LOAD_TIMEOUT_MS = 6_000;
export const STORAGE_TIMEOUT_MS = 2_000;
export const NATIVE_SPLASH_LAST_RESORT_MS = 15_000;

export function isBootstrapReady(state: {
  i18nReady: boolean;
  fontsLoaded: boolean;
  fontError: unknown;
  fontsTimedOut: boolean;
}): boolean {
  const fontsSettled = state.fontsLoaded || state.fontError != null || state.fontsTimedOut;
  return state.i18nReady && fontsSettled;
}

/** Resolves with the fallback when the promise takes longer than `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}
