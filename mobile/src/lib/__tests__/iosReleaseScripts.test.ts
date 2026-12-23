import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain Node script without types
import { missingFrameworks, requiredLibraries } from "../../../scripts/check-ipa-frameworks.mjs";
// @ts-expect-error plain Node script without types
import { patchPodspec } from "../../../scripts/patch-rnfb-auth-podspec.mjs";

const mobileRoot = join(import.meta.dirname, "../../..");
const { redact } = createRequire(import.meta.url)(join(mobileRoot, "scripts/redact-log.cjs"));

describe("RNFBAuth podspec patch (react-native-firebase#9438)", () => {
  const released =
    "  firebase_dependency(s, firebase_sdk_version, ['FirebaseAuth'], 'Firebase/Auth')\n";

  it("adds FirebaseCore once", () => {
    const fixed = patchPodspec(released);
    expect(fixed).toContain("['FirebaseAuth', 'FirebaseCore']");
    expect(patchPodspec(fixed)).toBe(fixed);
  });

  it("leaves a release that already has it alone, in any order", () => {
    const upstream = released.replace("['FirebaseAuth']", "['FirebaseCore', 'FirebaseAuth']");
    expect(patchPodspec(upstream)).toBe(upstream);
  });

  it("stops the install when the podspec is unknown", () => {
    expect(() => patchPodspec("spm_dependency(s, products: ['FirebaseAuth'])")).toThrow("9438");
  });

  it("is applied to the installed package", () => {
    const podspec = join(mobileRoot, "node_modules/@react-native-firebase/auth/RNFBAuth.podspec");
    expect(readFileSync(podspec, "utf8")).toMatch(/firebase_dependency\([^)]*'FirebaseCore'/);
  });
});

describe("public log redaction", () => {
  it.each([
    ["Adding admin.person+x@example.co.uk to the group", "admin.person"],
    ['Certificate with serial number "5A1B2C" is missing', "5A1B2C"],
    ["Serial Number: 4F9A0C11D2E3", "4F9A0C11D2E3"],
    ["Using distribution certificate with serial number 4F9A0C11D2E3", "4F9A0C11D2E3"],
    ["- 00008110-001A2B3C4D5E6F70 (iPhone)", "001A2B3C4D5E6F70"],
    ["- 0123456789abcdef0123456789abcdef01234567 (iPhone)", "0123456789abcdef"],
    ["request 00112233AABBCCDD failed", "00112233AABBCCDD"],
    ["Apple Team  ABCDE12345 (Some Person (Individual))", "Some Person"],
    ['not available to team "Some Person" (ABCDE12345), change it', "Some Person"],
    ["\u001b[1mSerial Number:\u001b[22m 4F9A0C11D2E3", "4F9A0C11D2E3"],
    ['iPhone named "Person\'s phone"', "Person"],
  ])("hides the private part of %j", (line, secret) => {
    expect(redact(line)).not.toContain(secret);
    expect(redact(line)).toContain("[hidden]");
  });

  it("keeps what explains the failure", () => {
    const line = 'Failed to register bundle identifier "com.famy.app": agree to the latest Program License Agreement';
    expect(redact(line)).toBe(line);
  });
});

describe("framework check before TestFlight (expo#53204)", () => {
  const LOAD = 0xc;
  const WEAK = 0x80000018;
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** A minimal 64-bit Mach-O file with only load commands. */
  function machO(loads: Array<[number, string]>) {
    const commands = loads.map(([kind, name]) => {
      const text = Buffer.from(`${name}\0`);
      const command = Buffer.alloc(Math.ceil((24 + text.length) / 8) * 8);
      command.writeUInt32LE(kind, 0);
      command.writeUInt32LE(command.length, 4);
      command.writeUInt32LE(24, 8);
      text.copy(command, 24);
      return command;
    });
    const header = Buffer.alloc(32);
    header.writeUInt32LE(0xfeedfacf, 0);
    header.writeUInt32LE(loads.length, 16);
    return Buffer.concat([header, ...commands]);
  }

  function app(frameworks: Record<string, Array<[number, string]>>, main: Array<[number, string]>) {
    dir = mkdtempSync(join(tmpdir(), "ipa-test-"));
    const root = join(dir, "Famy.app");
    mkdirSync(join(root, "Frameworks"), { recursive: true });
    writeFileSync(join(root, "Famy"), machO(main));
    for (const [name, loads] of Object.entries(frameworks)) {
      mkdirSync(join(root, "Frameworks", `${name}.framework`));
      writeFileSync(join(root, "Frameworks", `${name}.framework`, name), machO(loads));
    }
    return root;
  }
  const at = (name: string) => `@rpath/${name}.framework/${name}`;

  it("reads load commands and ignores other files", () => {
    expect(requiredLibraries(machO([[LOAD, at("React")], [WEAK, at("Maybe")]]))).toEqual([at("React")]);
    expect(requiredLibraries(Buffer.from("not a program file, just some longer text"))).toBeNull();
  });

  it("finds the framework that crashes the app on open", () => {
    const root = app({ React: [[LOAD, at("ReactNativeDependencies")]] }, [[LOAD, at("React")]]);
    expect(missingFrameworks(root).missing).toEqual([
      "ReactNativeDependencies.framework/ReactNativeDependencies (needed by React)",
    ]);
  });

  it("passes a complete app, with system, Swift and optional libraries outside it", () => {
    const root = app({ React: [[LOAD, at("ReactNativeDependencies")]], ReactNativeDependencies: [] }, [
      [LOAD, at("React")],
      [LOAD, "/usr/lib/libSystem.B.dylib"],
      [LOAD, "@rpath/libswift_Concurrency.dylib"],
      [WEAK, at("Maybe")],
    ]);
    expect(missingFrameworks(root)).toEqual({ checked: 3, missing: [] });
  });
});

describe("iOS workflow", () => {
  const yml = readFileSync(join(mobileRoot, "../.github/workflows/mobile-ios.yml"), "utf8");
  const steps = yml.split(/\n {6}- name: /);
  const step = (name: string) => steps.find((s) => s.startsWith(name)) ?? "";

  it("writes key files after dependencies are installed, and gives no secret to npm", () => {
    expect(yml.indexOf("name: Install dependencies")).toBeLessThan(yml.indexOf("/asc.p8\"\n"));
    expect(steps[0]).not.toContain("secrets.");
    expect(step("Install dependencies")).not.toContain("secrets.");
  });

  it("never prints EAS output directly", () => {
    const commands = yml.replace(/\\\n\s*/g, " ").match(/^.*\beas (?:env:set|build|build:list|submit) .*$/gm) ?? [];
    expect(commands).toHaveLength(4);
    for (const command of commands) expect(command).toMatch(/2>&1|2> "\$RUNNER_TEMP\/eas\.log"/);
  });

  it("submits one finished, checked build by id", () => {
    expect(yml).not.toContain("--latest");
    expect(yml.indexOf("check-ipa-frameworks.mjs")).toBeLessThan(yml.indexOf("eas submit "));
    expect(step("Check the latest build")).toContain('status !== "FINISHED"');
  });
});
