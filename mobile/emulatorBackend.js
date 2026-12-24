/**
 * Emulator test builds only: point the APK at the throwaway Supabase stack and
 * web server that the "Mobile Maestro" workflow starts on the same GitHub
 * runner. The Android emulator reaches the runner's loopback at 10.0.2.2.
 *
 * Default builds (store, preview for people) are untouched: without
 * FAMY_APK_BACKEND=ci-local this returns null and app.json decides.
 */
const CI_LOCAL = "ci-local";
const EMULATOR_HOST = "10.0.2.2";
const SUPABASE_PORT = 54321;
const WEB_PORT = 8099;

/**
 * App behaviour only an emulator test build may have. Each is inlined at build time.
 * - OAUTH_NONCE_LOG prints the OAuth sign-in nonce to logcat for Maestro (mobile/src/lib/auth/oauth.ts).
 * - PUSH_ON_EMULATOR registers an emulator for push (mobile/src/lib/push.tsx).
 * - RELOAD_STRESS keeps AsyncStorage reading during the first-open reload (mobile/src/lib/reloadApp.ts).
 */
const CI_LOCAL_ONLY_FLAGS = [
  "EXPO_PUBLIC_FAMY_CI_LOCAL_OAUTH_NONCE_LOG",
  "EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR",
  "EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS",
];

/**
 * @param {Record<string, string | undefined>} env
 * @returns {null | { supabaseUrl: string, supabasePublishableKey: string, webOrigin: string }}
 */
function resolveApkBackend(env) {
  const backend = env.FAMY_APK_BACKEND?.trim();
  for (const flag of CI_LOCAL_ONLY_FLAGS) {
    if (env[flag] && backend !== CI_LOCAL) {
      throw new Error(`[app.config] ${flag} is only allowed with FAMY_APK_BACKEND=${CI_LOCAL}.`);
    }
  }
  if (!backend || backend === "production") return null;
  if (backend !== CI_LOCAL) {
    throw new Error(`[app.config] Unknown FAMY_APK_BACKEND "${backend}" (use production or ${CI_LOCAL}).`);
  }
  const key = env.FAMY_APK_SUPABASE_KEY?.trim();
  if (!key) {
    throw new Error("[app.config] FAMY_APK_BACKEND=ci-local needs FAMY_APK_SUPABASE_KEY (the local stack's anon key).");
  }
  return {
    supabaseUrl: `http://${EMULATOR_HOST}:${SUPABASE_PORT}`,
    supabasePublishableKey: key,
    webOrigin: `http://${EMULATOR_HOST}:${WEB_PORT}`,
  };
}

/**
 * The local stack is plain http, which Android blocks by default.
 * Only called for ci-local builds.
 * @param {unknown[]} plugins
 */
function withCleartextForEmulator(plugins) {
  return plugins.map((entry) => {
    if (!Array.isArray(entry) || entry[0] !== "expo-build-properties") return entry;
    const options = entry[1] ?? {};
    return [
      "expo-build-properties",
      { ...options, android: { ...(options.android ?? {}), usesCleartextTraffic: true } },
    ];
  });
}

module.exports = { resolveApkBackend, withCleartextForEmulator, CI_LOCAL };
