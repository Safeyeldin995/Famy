import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { shouldReloadForBootDirection } from "./bootDirection";
import { initI18n } from "./i18n";
import { reloadApp } from "./reloadApp";

/**
 * Loads the language at start-up; the root layout mounts the app when this resolves.
 * First launch on a phone in the other direction: reload once while the splash is still up,
 * so the first screen is laid out right (issue 671). Native only: the web build lays out from
 * CSS and never needs a reload.
 */
export async function bootLanguage(): Promise<void> {
  const { language, directionChanged } = await initI18n();
  if (
    Platform.OS !== "web" &&
    (await shouldReloadForBootDirection(directionChanged, language, AsyncStorage))
  ) {
    await reloadApp("layout direction");
  }
}
