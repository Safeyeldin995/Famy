const {
  withAndroidManifest,
  AndroidConfig,
  createRunOncePlugin,
} = require("@expo/config-plugins");

/**
 * Android 14+ turns its heap sampler (GWP-ASan) on in about 1% of app starts. It can crash on Hermes' own
 * stack while holding its lock; Sentry's crash handler then waits for that lock and the app freezes on the splash.
 */
function withGwpAsanOff(config) {
  return withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application.$["android:gwpAsanMode"] = "never";
    return mod;
  });
}

module.exports = createRunOncePlugin(withGwpAsanOff, "with-gwp-asan-off", "1.0.0");
