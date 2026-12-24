#!/usr/bin/env node
/**
 * When the app reloads itself (first open in Arabic, language switch), AsyncStorage closes its
 * SQLite database at once, even while a background read is using it. The read then throws
 * "attempt to re-open an already-closed object" and Android kills the app
 * (react-native-async-storage#498). Under stress the reloaded app also found the old file locked,
 * and the library then deletes everything it saved. There is one database object for the whole
 * process and the reloaded app needs it again, so this removes that close after install, here and
 * on EAS. Delete it once the installed version no longer closes the database in invalidate().
 * An unknown source stops the install.
 */
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const RELEASED = `  public void invalidate() {
    mShuttingDown = true;
    // ensure we close database when activity is destroyed
    mReactDatabaseSupplier.closeDatabase();
  }
`;
const FIXED = `  public void invalidate() {
    mShuttingDown = true;
  }
`;

export function patchStorageModule(text) {
  const patched = text.replace(RELEASED, FIXED);
  if (!patched.includes(FIXED) || /closeDatabase\(/i.test(patched)) {
    throw new Error(
      "AsyncStorageModule.java changed: check that nothing closes the database while a read is running (react-native-async-storage#498), then update or delete scripts/patch-async-storage-close.mjs.",
    );
  }
  return patched;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const module = fileURLToPath(
    new URL(
      "../node_modules/@react-native-async-storage/async-storage/android/src/main/java/com/reactnativecommunity/asyncstorage/AsyncStorageModule.java",
      import.meta.url,
    ),
  );
  const before = fs.readFileSync(module, "utf8");
  const after = patchStorageModule(before);
  if (after !== before) {
    fs.writeFileSync(module, after);
    console.log("[patch-async-storage] AsyncStorage no longer closes its database on reload.");
  }
}
