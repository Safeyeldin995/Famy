const { withAndroidManifest, AndroidConfig, createRunOncePlugin } = require("@expo/config-plugins");

/**
 * Android 14+ turns its heap sampler (GWP-ASan) on in about 1% of app starts. On x86_64 it crashed on Hermes' own
 * stack while holding its lock; Sentry's crash handler then waited for that lock and the app froze on the splash.
 * Seen on x86_64 emulators only. arm64 Hermes keeps frame pointers, so arm64 phones are probably not exposed.
 */
function withGwpAsanOff(config) {
  return withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application.$["android:gwpAsanMode"] = "never";
    return mod;
  });
}

module.exports = createRunOncePlugin(withGwpAsanOff, "with-gwp-asan-off", "1.0.0");
