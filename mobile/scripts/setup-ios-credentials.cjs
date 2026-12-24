#!/usr/bin/env node
/**
 * First-time iOS signing for EAS, run by .github/workflows/mobile-ios.yml (action "setup").
 *
 * `eas build --non-interactive` stops when no distribution certificate exists yet, and the
 * interactive command cannot run in CI. This uses the same EAS CLI classes as
 * `eas credentials:configure-build`, signed in with the App Store Connect API key, with every
 * "reuse / generate" question answered yes. It creates, and stores in EAS:
 *   1. the App ID com.famy.app with its capabilities (Apple sign-in, push, associated domains)
 *   2. the distribution certificate and the App Store provisioning profile
 *   3. the APNs key for Expo push (uploaded from the APNS_* secrets)
 * Running it again reuses what is already there. IOS_PROFILE=preview adds the ad hoc profile for
 * internal install; the iPhones must be registered first with `eas device:create`.
 *
 * It loads files inside eas-cli, so the version is pinned (EAS_CLI_VERSION in the workflow) and
 * iosCredentialsScript.test.ts covers the steps. The repository's Actions logs are public: only
 * the lines printed by `say` leave this script, and never a key, a serial number or a device id.
 */
const fs = require("node:fs");
const path = require("node:path");
const { redact } = require("./redact-log.cjs");

const REQUIRED_ENV = [
  "EXPO_TOKEN",
  "EXPO_ASC_API_KEY_PATH",
  "EXPO_ASC_KEY_ID",
  "EXPO_ASC_ISSUER_ID",
  "EXPO_APPLE_TEAM_ID",
  "EXPO_APPLE_TEAM_TYPE",
  "APNS_KEY_P8",
  "APNS_KEY_ID",
];

function missingEnv(env) {
  return REQUIRED_ENV.filter((name) => !env[name]?.trim());
}

/** Adds the APNs key unless this app already has one; an already uploaded key is reused. */
async function ensurePushKey({ ctx, app, env, AssignPushKey }) {
  if (await ctx.ios.getPushKeyForAppAsync(ctx.graphqlClient, app)) return "already set";
  const keyId = env.APNS_KEY_ID.trim();
  const uploaded = await ctx.ios.getPushKeysForAccountAsync(ctx.graphqlClient, app.account);
  const pushKey =
    uploaded.find((key) => key.keyIdentifier === keyId) ??
    (await ctx.ios.createPushKeyAsync(ctx.graphqlClient, app.account, {
      apnsKeyP8: env.APNS_KEY_P8,
      apnsKeyId: keyId,
      teamId: env.EXPO_APPLE_TEAM_ID.trim(),
    }));
  await new AssignPushKey(app).runAsync(ctx, pushKey);
  return "added";
}

/** The first ad hoc profile, for every registered iPhone, with the App Store certificate. */
async function setUpAdHoc({ ctx, app, target, SetUpAdhocProvisioningProfile }) {
  const appleTeam = await ctx.ios.createOrGetExistingAppleTeamAndUpdateNameIfChangedAsync(
    ctx.graphqlClient,
    app.account.id,
    { appleTeamIdentifier: ctx.appStore.authCtx.team.id, appleTeamName: undefined },
  );
  const distCert = await ctx.ios.getDistributionCertificateForAppAsync(
    ctx.graphqlClient,
    app,
    "APP_STORE",
    { appleTeam },
  );
  if (!distCert) throw new Error("Run the setup for the production profile first.");
  // These two flags make EAS CLI take all registered iPhones instead of asking.
  ctx.nonInteractive = true;
  ctx.refreshAdHocProvisioningProfile = true;
  await new SetUpAdhocProvisioningProfile({ app, target }).runWithDistributionCertificateAsync(ctx, distCert);
}

function loadEasCli(root) {
  const load = (rel) => require(path.join(root, "build", rel));
  return {
    AssignPushKey: load("credentials/ios/actions/AssignPushKey").AssignPushKey,
    CredentialsContext: load("credentials/context").CredentialsContext,
    SetUpBuildCredentials: load("credentials/ios/actions/SetUpBuildCredentials").SetUpBuildCredentials,
    SetUpAdhocProvisioningProfile: load("credentials/ios/actions/SetUpAdhocProvisioningProfile")
      .SetUpAdhocProvisioningProfile,
    UserQuery: load("graphql/queries/UserQuery").UserQuery,
    createGraphqlClient: load("commandUtils/context/contextUtils/createGraphqlClient").createGraphqlClient,
    getOwnerAccountForProjectIdAsync: load("project/projectUtils").getOwnerAccountForProjectIdAsync,
    getPrivateExpoConfigAsync: load("project/expoConfig").getPrivateExpoConfigAsync,
    resolveTargetsAsync: load("project/ios/target").resolveTargetsAsync,
    resolveVcsClient: load("vcs").resolveVcsClient,
  };
}

async function run({ eas, env, projectDir, say }) {
  const profileName = env.IOS_PROFILE || "production";
  const profile = JSON.parse(fs.readFileSync(path.join(projectDir, "eas.json"), "utf8")).build[
    profileName
  ];
  const buildEnv = { ...profile.env, ...profile.ios?.env };
  const graphqlClient = eas.createGraphqlClient({ accessToken: env.EXPO_TOKEN, sessionSecret: null });
  const vcsClient = eas.resolveVcsClient();
  const exp = await eas.getPrivateExpoConfigAsync(projectDir, { env: buildEnv });
  const projectId = exp.extra.eas.projectId;

  const ctx = new eas.CredentialsContext({
    projectDir,
    projectInfo: { exp, projectId },
    user: await eas.UserQuery.currentUserAsync(graphqlClient),
    graphqlClient,
    analytics: { logEvent() {} },
    env: buildEnv,
    nonInteractive: false,
    autoAcceptCredentialReuse: true,
    vcsClient,
  });
  await ctx.appStore.ensureAuthenticatedAsync();

  const targets = await eas.resolveTargetsAsync({
    exp,
    projectDir,
    xcodeBuildContext: { buildScheme: exp.name },
    env: buildEnv,
    vcsClient,
  });
  const account = await eas.getOwnerAccountForProjectIdAsync(graphqlClient, projectId);
  const app = { account, projectName: exp.slug };
  const { bundleIdentifier } = targets[0];

  if (profile.distribution === "internal") {
    await setUpAdHoc({
      ctx,
      app: { ...app, bundleIdentifier },
      target: targets[0],
      SetUpAdhocProvisioningProfile: eas.SetUpAdhocProvisioningProfile,
    });
    say(`Internal install profile is ready for ${bundleIdentifier}.`);
    return;
  }

  await new eas.SetUpBuildCredentials({ app, targets, distribution: "store" }).runAsync(ctx);
  say(`App ID, distribution certificate and App Store profile are ready for ${bundleIdentifier}.`);

  const pushKey = await ensurePushKey({
    ctx,
    app: { ...app, bundleIdentifier },
    env,
    AssignPushKey: eas.AssignPushKey,
  });
  say(`Expo push key: ${pushKey}.`);
}

async function main() {
  const write = process.stdout.write.bind(process.stdout);
  const say = (line) => write(`${line}\n`);
  const missing = missingEnv(process.env);
  if (missing.length > 0) {
    say(`::error::Missing: ${missing.join(", ")}. See docs/launch/ios-steps.md.`);
    process.exit(1);
  }
  // EAS CLI prints certificate details; keep them out of the public log.
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try {
    await run({
      eas: loadEasCli(process.env.EAS_CLI_ROOT),
      env: process.env,
      projectDir: process.cwd(),
      say,
    });
    process.exit(0);
  } catch (error) {
    say(`::error::iOS credentials were not set up: ${redact(error?.message ?? error).split("\n")[0].slice(0, 300)}`);
    process.exit(1);
  }
}

module.exports = { REQUIRED_ENV, ensurePushKey, loadEasCli, missingEnv, run };

if (require.main === module) void main();
