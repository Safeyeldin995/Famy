import { CANONICAL_SITE_HOST } from "@/lib/site/publicOrigin";

const ANDROID_PACKAGE = "com.famy.app";
const IOS_BUNDLE = "com.famy.app";
const WEB_HOST = CANONICAL_SITE_HOST;

const SHA256_FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * One fingerprint per signing key, separated by commas, spaces or new lines: Play re-signs the app it installs,
 * so its key differs from the key of an APK installed directly.
 */
function androidFingerprints(value: string | undefined): string[] {
  const entries = (value ?? "")
    .toUpperCase()
    .split(/[\s,]+/)
    .filter((entry) => entry !== "");
  const valid = entries.filter((entry) => SHA256_FINGERPRINT.test(entry));
  if (valid.length < entries.length) {
    console.warn(
      `[app-links] ANDROID_APP_LINK_SHA256: ignored ${entries.length - valid.length} of ${entries.length} values, not a SHA-256 fingerprint (32 pairs like AA:BB)`,
    );
  }
  return valid;
}

export function assetLinksDocument(env: NodeJS.ProcessEnv = process.env): string {
  const fingerprints = androidFingerprints(env.ANDROID_APP_LINK_SHA256);
  if (fingerprints.length === 0) {
    return JSON.stringify([]);
  }
  return JSON.stringify([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
}

export function appleAppSiteAssociation(env: NodeJS.ProcessEnv = process.env): string {
  const teamId = env.APPLE_APP_LINK_TEAM_ID?.trim();
  const details =
    teamId && teamId.length > 0
      ? [
          {
            appID: `${teamId}.${IOS_BUNDLE}`,
            paths: ["/booking/*", "/online/lessons/*", "/p/*", "/provider/*"],
          },
        ]
      : [];
  return JSON.stringify({
    applinks: {
      apps: [],
      details,
    },
  });
}

export function wellKnownResponse(body: string, contentType: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": contentType,
      "cache-control": "public, max-age=300",
    },
  });
}

export const appLinkWebHost = WEB_HOST;
