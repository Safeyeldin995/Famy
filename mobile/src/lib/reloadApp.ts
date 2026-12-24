import { reloadAppAsync } from "expo";
import { TurboModuleRegistry, type TurboModule } from "react-native";

type NativeAsyncStorage = TurboModule & {
  multiGet: (keys: string[], callback: () => void) => void;
};

/**
 * Every reload the app asks for goes through here (a new layout direction needs one).
 * "layout direction" is the one behind the splash (bootLanguage.ts); a language button gives none.
 */
export async function reloadApp(reason?: "layout direction"): Promise<void> {
  if (process.env.EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS === "1" && reason) {
    // Emulator test builds only (mobile-apk.yml, backend ci-local): start-loop needs storage
    // reads that still run when the reload closes the AsyncStorage database under them. Expo
    // inlines EXPO_PUBLIC_* at build time, so every other build drops this branch; app.config.js
    // refuses the variable outside ci-local builds and CI checks the production bundle. Not for
    // the language buttons: the Maestro journeys must reload there like a real build.
    //
    // AsyncStorageModule.java runs one task at a time and asks SQLite for 999 keys at a time. It
    // crashes when the close comes after it took the database and before the query starts, that
    // is while it builds the text and the list for those keys. So: full groups of 999, and one
    // key repeated (it does not exist), because different keys add slow work outside that gap.
    // The JS wrapper would remove the repeats, hence the native module. The rest of the queue
    // is dropped at the close, so only the running call (20 groups) outlives the old app.
    const storage = TurboModuleRegistry.get<NativeAsyncStorage>("RNCAsyncStorage");
    const keys = new Array<string>(20 * 999).fill("-");
    const calls = storage ? 30 : 0;
    for (let i = 0; i < calls; i++) storage?.multiGet(keys, () => {});
    console.info(`[famy-ci-local] reload stress: ${calls} storage reads started`);
  }
  await reloadAppAsync(reason);
}
