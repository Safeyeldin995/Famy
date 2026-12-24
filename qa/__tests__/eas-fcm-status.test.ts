import { describe, expect, it } from "vitest";
import { fcmStatus } from "../ci/eas-fcm-status.mjs";

const app = (project: string | null, pushSecurityEnabled = false) => ({
  pushSecurityEnabled,
  androidAppCredentials: [
    {
      googleServiceAccountKeyForFcmV1: project
        ? { projectIdentifier: project, clientEmail: "sa@example.test", id: "key-id" }
        : null,
    },
  ],
});
const services = (project: string, name = "com.famy.app") => ({
  project_info: { project_id: project },
  client: [{ client_info: { android_client_info: { package_name: name } } }],
});

describe("FCM key status", () => {
  it("is ready only with a key from the app's own Firebase project", () => {
    expect(fcmStatus(app("p1"), services("p1")).ready).toBe(true);
    expect(fcmStatus(app("p1"), null).ready).toBe(true);
    expect(fcmStatus(app("p2"), services("p1")).ready).toBe(false);
    expect(fcmStatus(app("p1"), services("p1", "com.other")).ready).toBe(false);
  });

  it("is not ready without a key, or without Android credentials at all", () => {
    expect(fcmStatus(app(null), services("p1")).ready).toBe(false);
    const none = fcmStatus({ pushSecurityEnabled: false, androidAppCredentials: [] }, null);
    expect(none.ready).toBe(false);
    expect(none.lines[0]).toBe("FCM V1 key attached to com.famy.app in EAS: no");
  });

  it("prints no key id and no service account email", () => {
    const text = fcmStatus(app("p1", true), services("p1")).lines.join("\n");
    expect(text).not.toMatch(/key-id|@/);
    expect(text).toContain("EXPO_ACCESS_TOKEN");
  });
});
