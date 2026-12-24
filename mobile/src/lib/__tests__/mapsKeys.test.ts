import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const mobileRoot = path.resolve(__dirname, "../../..");
const ANDROID = "example-android-maps-key";
const IOS = "example-ios-maps-key";

type Manifest = {
  manifest: {
    application: { $: Record<string, string>; "meta-data"?: { $: Record<string, string> }[] }[];
  };
};

afterEach(() => vi.unstubAllEnvs());

/** mobile/plugins/withMapsKeys.js */
it("keeps client keys out of the app config and the build log, and writes them into the native files", async () => {
  vi.stubEnv("GOOGLE_MAPS_ANDROID_API_KEY", ANDROID);
  vi.stubEnv("GOOGLE_MAPS_IOS_API_KEY", IOS);
  delete require.cache[path.join(mobileRoot, "app.config.js")];
  const config = require(path.join(mobileRoot, "app.config.js"))({ config: {} });
  expect(JSON.stringify(config)).not.toContain(ANDROID);
  expect(JSON.stringify(config)).not.toContain(IOS);
  expect(config.extra.googleMapsConfigured).toEqual({ android: true, ios: true });
  expect(config.plugins).toContain("./plugins/withMapsKeys.js");

  const { mods } = require(path.join(mobileRoot, "plugins/withMapsKeys.js"))({
    name: "Famy",
    slug: "famy",
  });
  const application = [{ $: { "android:name": ".MainApplication" } }];
  const android = await mods.android.manifest({
    modRequest: {},
    modResults: { manifest: { application } } satisfies Manifest,
  });
  expect((android.modResults as Manifest).manifest.application[0]["meta-data"]).toEqual([
    { $: { "android:name": "com.google.android.geo.API_KEY", "android:value": ANDROID } },
  ]);
  // Expo hands the plugin one Info.plist object under both names.
  const infoPlist: Record<string, string> = {};
  await mods.ios.infoPlist({ ios: { infoPlist }, modRequest: {}, modResults: infoPlist });
  expect(infoPlist.GMSApiKey).toBe(IOS);
});
