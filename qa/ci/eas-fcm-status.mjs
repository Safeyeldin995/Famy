#!/usr/bin/env node
/**
 * Is an FCM V1 service account attached to com.famy.app in EAS? Without one Expo accepts every
 * Android push and then drops it (receipt InvalidCredentials).
 *
 * Read only. Uses the same EAS query as `eas credentials`, and asks only for whether the key
 * exists and which Firebase project it belongs to: never the key, its id or its email. The
 * repository is public, so nothing else may be printed.
 *
 * Env: EXPO_TOKEN (required), GOOGLE_SERVICES_JSON_CONTENT (optional: the Android
 * google-services.json, to check that the key belongs to the same Firebase project).
 * Exit: 0 ready, 1 not ready, 2 could not check.
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const PACKAGE = "com.famy.app";
const QUERY = `query FamyFcmKey($appId: String!, $package: String!) {
  app {
    byId(appId: $appId) {
      id
      pushSecurityEnabled
      androidAppCredentials(filter: { applicationIdentifier: $package, legacyOnly: false }) {
        id
        googleServiceAccountKeyForFcmV1 { id projectIdentifier }
      }
    }
  }
}`;

const yesNo = (value) => (value ? "yes" : "no");

/**
 * @param {{ pushSecurityEnabled: boolean, androidAppCredentials: { googleServiceAccountKeyForFcmV1: null | { projectIdentifier: string } }[] }} app
 * @param {null | { project_info?: { project_id?: string }, client?: { client_info?: { android_client_info?: { package_name?: string } } }[] }} googleServices
 * @returns {{ ready: boolean, lines: string[] }}
 */
export function fcmStatus(app, googleServices) {
  const key = app.androidAppCredentials
    .map((credentials) => credentials.googleServiceAccountKeyForFcmV1)
    .find(Boolean);
  const lines = [`FCM V1 key attached to ${PACKAGE} in EAS: ${yesNo(key)}`];
  let ready = Boolean(key);
  if (key) lines.push(`Firebase project of the key: ${key.projectIdentifier}`);
  if (googleServices) {
    const project = googleServices.project_info?.project_id;
    const listed = (googleServices.client ?? []).some(
      (c) => c.client_info?.android_client_info?.package_name === PACKAGE,
    );
    lines.push(`Firebase project of google-services.json: ${project}`);
    lines.push(`google-services.json lists ${PACKAGE}: ${yesNo(listed)}`);
    if (!listed) ready = false;
    if (key) {
      const same = key.projectIdentifier === project;
      lines.push(`Key and google-services.json are the same Firebase project: ${yesNo(same)}`);
      if (!same) ready = false;
    }
  }
  lines.push(
    app.pushSecurityEnabled
      ? "Expo enhanced push security: on (the push worker needs EXPO_ACCESS_TOKEN)"
      : "Expo enhanced push security: off",
  );
  return { ready, lines };
}

async function main() {
  const token = process.env.EXPO_TOKEN;
  if (!token) throw new Error("EXPO_TOKEN is not set");
  const appJson = JSON.parse(
    fs.readFileSync(new URL("../../mobile/app.json", import.meta.url), "utf8"),
  );
  const res = await fetch("https://api.expo.dev/graphql", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      query: QUERY,
      variables: { appId: appJson.expo.extra.eas.projectId, package: PACKAGE },
    }),
  });
  const body = await res.json().catch(() => null);
  const app = body?.data?.app?.byId;
  if (!app) {
    // The error code only: the message can quote the request.
    const code = body?.errors?.[0]?.extensions?.errorCode ?? "no answer";
    throw new Error(`Expo refused the query (HTTP ${res.status}, ${code})`);
  }
  const raw = process.env.GOOGLE_SERVICES_JSON_CONTENT;
  let googleServices = null;
  if (raw) {
    try {
      googleServices = JSON.parse(raw);
    } catch {
      // Node quotes the text it could not parse, and this text is a secret.
      throw new Error("the GOOGLE_SERVICES_JSON secret is not valid JSON");
    }
  }
  const { ready, lines } = fcmStatus(app, googleServices);
  console.log(lines.join("\n"));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    fs.appendFileSync(
      summary,
      `### Android push key: ${ready ? "ready" : "NOT ready"}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n` +
        (ready ? "" : "\nSteps to add it: docs/launch/push-proof.md\n"),
    );
  }
  if (!ready) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`::error::Could not check the FCM key: ${error.message}`);
    process.exit(2);
  });
}
