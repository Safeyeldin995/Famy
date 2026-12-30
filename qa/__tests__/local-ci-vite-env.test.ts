import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildLocalCiEnv, LOCAL_CI_CI_VITE_ENV_FILE, parseEnvText } from "../local-ci/env.mjs";

describe("local-ci vite env for customer email auth", () => {
  it("buildLocalCiEnv enables email auth for E2E", () => {
    const env = buildLocalCiEnv({
      apiUrl: "http://127.0.0.1:54321",
      publishable: "anon",
      serviceRole: "service",
      dbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    });
    expect(env.VITE_EMAIL_AUTH_ENABLED).toBe("1");
    expect(env.LIVEKIT_URL).toBe("wss://local-ci.test");
    expect(env.LIVEKIT_API_KEY).toBeTruthy();
    expect(env.LIVEKIT_API_SECRET).toBeTruthy();
  });

  it("ci-local-vite.env is committed and sets VITE_EMAIL_AUTH_ENABLED", () => {
    const file = path.resolve(LOCAL_CI_CI_VITE_ENV_FILE);
    const values = parseEnvText(readFileSync(file, "utf8"));
    expect(values.VITE_EMAIL_AUTH_ENABLED).toBe("1");
  });
});