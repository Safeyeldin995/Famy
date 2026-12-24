const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() || undefined;
const iosMapsKey = process.env.GOOGLE_MAPS_IOS_API_KEY?.trim() || undefined;

const applePayMerchantId =
  process.env.APPLE_PAY_MERCHANT_ID?.trim() ||
  process.env.EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID?.trim() ||
  undefined;

const { resolveApkBackend, withCleartextForEmulator } = require("./emulatorBackend");

// Emulator test builds only (FAMY_APK_BACKEND=ci-local); null for every other build.
const emulatorBackend = resolveApkBackend(process.env);

const {
  APP_LINK_HOSTS,
  ANDROID_APP_LINK_PATH_PREFIXES,
} = require("./appLinkPrefixes");

const universalLinkData = APP_LINK_HOSTS.flatMap((host) =>
  ANDROID_APP_LINK_PATH_PREFIXES.map((pathPrefix) => ({
    scheme: "https",
    host,
    pathPrefix,
  })),
);

module.exports = ({ config }) => ({
  ...config,
  plugins: [
    ...(emulatorBackend ? withCleartextForEmulator(config.plugins ?? []) : (config.plugins ?? [])),
    // Writes the keys into the native manifest/plist only; never into JS.
    ["react-native-maps", { androidGoogleMapsApiKey: androidMapsKey, iosGoogleMapsApiKey: iosMapsKey }],
    ["./plugins/withPaymob.js", { applePayMerchantId }],
    "./plugins/withGwpAsanOff.js",
    "./plugins/withoutUnusedServices.js",
  ],
  extra: {
    ...config.extra,
    oauthProviders:
      process.env.EXPO_PUBLIC_OAUTH_PROVIDERS?.trim() || config.extra?.oauthProviders || "google",
    appleSignInReady:
      process.env.EXPO_PUBLIC_APPLE_SIGNIN_READY === "1" || config.extra?.appleSignInReady === true,
    emailAuthEnabled:
      process.env.EXPO_PUBLIC_EMAIL_AUTH_ENABLED === "1" || config.extra?.emailAuthEnabled === true,
    // Expo strips android/ios.config at runtime, so expose only whether a key exists.
    googleMapsConfigured: { android: !!androidMapsKey, ios: !!iosMapsKey },
    applePayMerchantId,
    ...(emulatorBackend ?? {}),
  },
  ios: {
    ...config.ios,
    associatedDomains: APP_LINK_HOSTS.map((host) => `applinks:${host}`),
    googleServicesFile: process.env.GOOGLE_SERVICES_PLIST ?? "./GoogleService-Info.plist",
  },
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: universalLinkData,
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
    blockedPermissions: [
      ...(config.android?.blockedPermissions ?? []),
      "android.permission.SYSTEM_ALERT_WINDOW",
      "com.google.android.gms.permission.AD_ID",
      // Privacy Sandbox ad-services permissions merged in by Firebase Analytics
      // (play-services-measurement). Famy collects no advertising ID (#676).
      "android.permission.ACCESS_ADSERVICES_AD_ID",
      "android.permission.ACCESS_ADSERVICES_ATTRIBUTION",
    ].filter((permission, index, all) => all.indexOf(permission) === index),
  },
});
