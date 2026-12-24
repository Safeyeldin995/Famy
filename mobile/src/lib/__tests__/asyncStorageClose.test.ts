import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain Node script without types
import { patchStorageModule } from "../../../scripts/patch-async-storage-close.mjs";

const mobileRoot = join(import.meta.dirname, "../../..");
const installed = readFileSync(
  join(
    mobileRoot,
    "node_modules/@react-native-async-storage/async-storage/android/src/main/java/com/reactnativecommunity/asyncstorage/AsyncStorageModule.java",
  ),
  "utf8",
);

const released = `  @Override
  public void invalidate() {
    mShuttingDown = true;
    // ensure we close database when activity is destroyed
    mReactDatabaseSupplier.closeDatabase();
  }
`;
const fixed = `  @Override
  public void invalidate() {
    mShuttingDown = true;
  }
`;

describe("AsyncStorage keeps its database open when the app reloads", () => {
  it("removes the close from the released source, once", () => {
    expect(patchStorageModule(released)).toBe(fixed);
    expect(patchStorageModule(fixed)).toBe(fixed);
  });

  it("stops the install when the source is unknown", () => {
    const renamed = released.replace("mReactDatabaseSupplier", "mSupplier");
    expect(() => patchStorageModule(renamed)).toThrow("patch-async-storage-close.mjs");
    expect(() => patchStorageModule("")).toThrow("patch-async-storage-close.mjs");
  });

  it("stops the install when the database is also closed somewhere else", () => {
    const second = "  void reset() { mReactDatabaseSupplier.clearAndCloseDatabase(); }\n";
    expect(() => patchStorageModule(released + second)).toThrow("patch-async-storage-close.mjs");
    expect(() => patchStorageModule(fixed + second)).toThrow("patch-async-storage-close.mjs");
  });

  it("is applied to the installed package", () => {
    expect(installed).toContain(fixed);
    expect(installed).not.toMatch(/closeDatabase\(/i);
  });
});
