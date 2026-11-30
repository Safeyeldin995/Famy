/**
 * React Native fixes the layout direction when the process starts, so a
 * fresh install on a phone set to English starts left-to-right even though
 * the app opens in Arabic. The first launch has to reload once (issue #671).
 *
 * The flag records the direction we reloaded for. If the reload did not
 * apply it (the platform refused), the next start sees the same flag and
 * carries on instead of reloading forever.
 */
export const BOOT_DIRECTION_RELOAD_KEY = "famy.bootDirectionReload";

export type BootDirectionStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

export async function shouldReloadForBootDirection(
  directionChanged: boolean,
  language: string,
  storage: BootDirectionStorage,
): Promise<boolean> {
  try {
    if (!directionChanged) {
      // Direction is right: forget any earlier attempt so a later language
      // change can reload again.
      await storage.removeItem(BOOT_DIRECTION_RELOAD_KEY);
      return false;
    }
    const attempted = await storage.getItem(BOOT_DIRECTION_RELOAD_KEY);
    if (attempted === language) return false;
    await storage.setItem(BOOT_DIRECTION_RELOAD_KEY, language);
    return true;
  } catch {
    // Without storage we cannot guard against a loop, so never reload.
    return false;
  }
}
