const { withAndroidManifest, AndroidConfig, createRunOncePlugin } = require("@expo/config-plugins");

/**
 * Foreground services that libraries add and Famy never starts on Android: screen sharing (teachers on iOS only,
 * see canOfferScreenShare) and background location. Google Play asks for a declaration for each such use.
 */
const UNUSED_SERVICES = [
  "io.livekit.reactnative.webrtc.MediaProjectionService",
  "expo.modules.location.services.LocationTaskService",
  "expo.modules.location.next.locationForegroundService.LocationForegroundService",
];

function withoutUnusedServices(config) {
  return withAndroidManifest(config, (mod) => {
    AndroidConfig.Manifest.ensureToolsAvailable(mod.modResults);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    const kept = (application.service ?? []).filter(
      (service) => !UNUSED_SERVICES.includes(service.$["android:name"]),
    );
    const removed = UNUSED_SERVICES.map((name) => ({
      $: { "android:name": name, "tools:node": "remove" },
    }));
    application.service = [...kept, ...removed];
    return mod;
  });
}

module.exports = createRunOncePlugin(withoutUnusedServices, "without-unused-services", "1.0.0");
