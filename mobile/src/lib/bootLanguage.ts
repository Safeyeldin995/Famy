import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { shouldReloadForBootDirection } from "./bootDirection";
import { STORAGE_TIMEOUT_MS, withTimeout } from "./bootstrapReady";
import { initI18n } from "./i18n";
import { reloadApp } from "./reloadApp";

/** A reload takes well under a second; after this long none is coming. */
const RELOAD_FALLBACK_MS = 4_000;

/**
 * Loads the language at start-up; the root layout mounts the app when this resolves.
 * First launch on a phone in the other direction: reload once while the splash is still up,
 * so the first screen is laid out right (issue 671). Native only: the web build lays out from
 * CSS and never needs a reload.
 */
export async function bootLanguage(): Promise<void> {
  const { language, directionChanged } = await initI18n();
  if (Platform.OS === "web") return;
  // A stuck storage must not hold the splash (issue 672). No reload then: the direction is
  // already saved natively, so the next start is right.
  const reload = await withTimeout(
    shouldReloadForBootDirection(directionChanged, language, AsyncStorage),
    STORAGE_TIMEOUT_MS,
    false,
  );
  if (reload) {
    await reloadApp("layout direction");
    // This resolves at once, while the reload still tears this app down: mounting now would start
    // the whole app inside it. It also resolves when no reload can start, so carry on in the end.
    await new Promise((resolve) => setTimeout(resolve, RELOAD_FALLBACK_MS));
  }
}
