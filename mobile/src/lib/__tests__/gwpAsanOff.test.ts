import { createRequire } from "node:module";
import path from "node:path";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);
const mobileRoot = path.resolve(__dirname, "../../..");

type Manifest = { manifest: { application: { $: Record<string, string> }[] } };
type ManifestMod = (config: object) => Promise<{ modResults: Manifest }>;

it("turns Android's heap sampler off on the application (it froze the app on the splash)", async () => {
  const { plugins } = require(path.join(mobileRoot, "app.config.js"))({ config: {} });
  expect(plugins).toContain("./plugins/withGwpAsanOff.js");

  const plugin = require(path.join(mobileRoot, "plugins/withGwpAsanOff.js"));
  const config = plugin({ name: "Famy", slug: "famy" });
  const manifestMod = config.mods.android.manifest as ManifestMod;
  const modResults: Manifest = {
    manifest: {
      application: [{ $: { "android:name": ".MainApplication", "android:label": "Famy" } }],
    },
  };
  const result = await manifestMod({ ...config, modRequest: {}, modResults });
  expect(result.modResults.manifest.application[0].$).toEqual({
    "android:name": ".MainApplication",
    "android:label": "Famy",
    "android:gwpAsanMode": "never",
  });
});
