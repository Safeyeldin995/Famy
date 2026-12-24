const withMaps = require("react-native-maps/app.plugin.js").default;

/**
 * Writes the Maps keys into the native manifest/plist only. They are read here and not passed as
 * options in app.config.js, to keep client keys out of the app config and the build log.
 */
module.exports = function withMapsKeys(config) {
  return withMaps(config, {
    androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() || undefined,
    iosGoogleMapsApiKey: process.env.GOOGLE_MAPS_IOS_API_KEY?.trim() || undefined,
  });
};
