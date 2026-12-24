import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, it } from "vitest";
import { canOfferScreenShare } from "../onlineSessionUi";

const require = createRequire(import.meta.url);
const mobileRoot = path.resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(path.join(mobileRoot, rel), "utf8");

type Item = { $: Record<string, string> };
type Manifest = {
  manifest: { $: Record<string, string>; application: (Item & { service?: Item[] })[] };
};
type ManifestMod = (config: object) => Promise<{ modResults: Manifest }>;

it("starts Firebase Analytics with ad consent off and analytics itself on", () => {
  const settings = JSON.parse(read("firebase.json"))["react-native"];
  const android = read("node_modules/@react-native-firebase/analytics/android/build.gradle");
  const ios = read("node_modules/@react-native-firebase/app/ios_config.sh");
  for (const key of [
    "analytics_default_allow_ad_storage",
    "analytics_default_allow_ad_user_data",
    "analytics_default_allow_ad_personalization_signals",
  ]) {
    expect(settings[key], key).toBe(false);
    // The library ignores a name it does not know without an error.
    expect(android).toContain(`isFlagEnabled('${key}', true)`);
    expect(ios).toContain(`getFirebaseJsonKeyValue "${key}"`);
  }
  expect(settings.analytics_default_allow_analytics_storage).not.toBe(false);
  expect(settings.analytics_auto_collection_enabled).not.toBe(false);
});

it("removes the libraries' foreground services that Famy never starts", async () => {
  // Turn screen sharing on for Android only together with its service and the Play Console declaration.
  expect(canOfferScreenShare("android", "provider")).toBe(false);
  const { plugins } = require(path.join(mobileRoot, "app.config.js"))({ config: {} });
  expect(plugins).toContain("./plugins/withoutUnusedServices.js");

  const typedServices = (library: string, namespace: string) =>
    (
      read(`node_modules/${library}/android/src/main/AndroidManifest.xml`).match(
        /<service[^>]*>/g,
      ) ?? []
    )
      .filter((tag) => tag.includes("android:foregroundServiceType"))
      .map((tag) => namespace + tag.match(/android:name="([^"]+)"/)?.[1]);
  const unused = [
    ...typedServices("@livekit/react-native-webrtc", "io.livekit.reactnative.webrtc"),
    ...typedServices("expo-location", "expo.modules.location"),
  ];
  expect(unused).toHaveLength(3);

  const plugin = require(path.join(mobileRoot, "plugins/withoutUnusedServices.js"));
  const config = plugin({ name: "Famy", slug: "famy" });
  const manifestMod = config.mods.android.manifest as ManifestMod;
  const own = { $: { "android:name": ".OwnService" } };
  const application = [{ $: { "android:name": ".MainApplication" }, service: [own] }];
  let modResults: Manifest = { manifest: { $: {}, application } };
  // Twice: prebuild may run again on an android folder that already has the lines.
  for (let run = 0; run < 2; run++) {
    ({ modResults } = await manifestMod({ ...config, modRequest: {}, modResults }));
  }
  expect(modResults.manifest.$["xmlns:tools"]).toBe("http://schemas.android.com/tools");
  expect(modResults.manifest.application[0].service).toEqual([
    own,
    ...unused.map((name) => ({ $: { "android:name": name, "tools:node": "remove" } })),
  ]);
});
