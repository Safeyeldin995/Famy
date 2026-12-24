import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/** mobile/scripts/setup-ios-credentials.cjs with a fake EAS CLI: no network, no Apple account. */
const mobileRoot = join(import.meta.dirname, "../../..");
const script = createRequire(import.meta.url)(join(mobileRoot, "scripts/setup-ios-credentials.cjs"));

const env = {
  EXPO_TOKEN: "t",
  EXPO_ASC_API_KEY_PATH: "/tmp/key.p8",
  EXPO_ASC_KEY_ID: "k",
  EXPO_ASC_ISSUER_ID: "i",
  EXPO_APPLE_TEAM_ID: "TEAMID0000",
  EXPO_APPLE_TEAM_TYPE: "INDIVIDUAL",
  APNS_KEY_P8: "p8",
  APNS_KEY_ID: "PUSHKEY000",
};

function fakeEas({ pushKey = null as unknown, certificate = { id: "cert" } as unknown } = {}) {
  const calls: Array<[string, unknown?]> = [];
  const ios = {
    getPushKeyForAppAsync: async () => pushKey,
    getPushKeysForAccountAsync: async () => [],
    createPushKeyAsync: async (_c: unknown, _a: unknown, key: unknown) => {
      calls.push(["createPushKey", key]);
      return { id: "push-1" };
    },
    createOrGetExistingAppleTeamAndUpdateNameIfChangedAsync: async () => ({ id: "team" }),
    getDistributionCertificateForAppAsync: async () => certificate,
  };
  class CredentialsContext {
    ios = ios;
    appStore = { ensureAuthenticatedAsync: vi.fn(), authCtx: { team: { id: env.EXPO_APPLE_TEAM_ID } } };
    constructor(options: Record<string, unknown>) {
      Object.assign(this, options);
      calls.push(["context", options.env]);
    }
  }
  const action = (name: string, method = "runAsync") =>
    class {
      constructor(private options: unknown) {}
      async [method](_ctx: unknown, arg?: unknown) {
        calls.push([name, arg ?? this.options]);
      }
    };
  return {
    calls,
    eas: {
      AssignPushKey: action("assignPushKey"),
      CredentialsContext,
      SetUpAdhocProvisioningProfile: action("adHoc", "runWithDistributionCertificateAsync"),
      SetUpBuildCredentials: action("buildCredentials"),
      UserQuery: { currentUserAsync: async () => ({ id: "u" }) },
      createGraphqlClient: () => ({}),
      getOwnerAccountForProjectIdAsync: async () => ({ id: "a", name: "safeyeldin" }),
      getPrivateExpoConfigAsync: async () => ({
        name: "Famy",
        slug: "famy",
        extra: { eas: { projectId: "p" } },
      }),
      resolveTargetsAsync: async () => [{ targetName: "Famy", bundleIdentifier: "com.famy.app" }],
      resolveVcsClient: () => ({}),
    },
  };
}

const run = (fake: ReturnType<typeof fakeEas>, extra = {}) => {
  const lines: string[] = [];
  return script
    .run({ eas: fake.eas, env: { ...env, ...extra }, projectDir: mobileRoot, say: (l: string) => lines.push(l) })
    .then(() => lines);
};

describe("first-time iOS credentials", () => {
  it("names every missing secret", () => {
    expect(script.missingEnv({ ...env, APNS_KEY_ID: " ", EXPO_TOKEN: undefined })).toEqual([
      "EXPO_TOKEN",
      "APNS_KEY_ID",
    ]);
  });

  it("sets up store signing with the iOS env, then adds the push key", async () => {
    const fake = fakeEas();
    const lines = await run(fake);
    expect(fake.calls.map(([name]) => name)).toEqual([
      "context",
      "buildCredentials",
      "createPushKey",
      "assignPushKey",
    ]);
    expect(fake.calls[0][1]).toMatchObject({ EXPO_PUBLIC_APPLE_SIGNIN_READY: "1" });
    expect(fake.calls[1][1]).toMatchObject({ distribution: "store" });
    expect(fake.calls[2][1]).toEqual({ apnsKeyP8: "p8", apnsKeyId: "PUSHKEY000", teamId: "TEAMID0000" });
    expect(lines.join("\n")).not.toMatch(/PUSHKEY000|TEAMID0000|p8/);
  });

  it("keeps a push key that is already set", async () => {
    const fake = fakeEas({ pushKey: { id: "old" } });
    await run(fake);
    expect(fake.calls.map(([name]) => name)).toEqual(["context", "buildCredentials"]);
  });

  it("internal install reuses the store certificate, and needs it first", async () => {
    const fake = fakeEas();
    await run(fake, { IOS_PROFILE: "preview" });
    expect(fake.calls[1]).toEqual(["adHoc", { id: "cert" }]);
    await expect(run(fakeEas({ certificate: null }), { IOS_PROFILE: "preview" })).rejects.toThrow(
      "production profile first",
    );
  });
});
