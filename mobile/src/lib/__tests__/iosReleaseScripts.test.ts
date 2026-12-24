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
    ["- 00008110-001A2B3C4D5E6F70 (iPhone iPhone 15) (Mona phone) (created at: 2026)", "Mona"],
    ["token eyJhbGciOiJFUzI1NiJ9.eyJpc3MiOiJhYmMifQ.c2lnbmF0dXJl-_x rejected", "eyJ"],
    ["issuer 57246542-96fe-1a63-e053-0824d011072a not found", "57246542"],
    ["GET /users?filter=mona.ali%40example.com failed", "mona.ali"],
    [String.raw`{user: mona.ali\u0040example.com}`, "mona.ali"],
    ["Tester 'Mona Ali' was not added", "Mona"],
    ["Device 'Mona's phone' is not ready", "Mona"],
    ["ABCDE12345 (Mona Ali (Individual))", "Mona"],
  ])("hides the private part of %j", (line, secret) => {
    expect(redact(line)).not.toContain(secret);
    expect(redact(line)).toContain("[hidden]");
  });

  it("keeps the other lines, and an ordinary apostrophe", () => {
    const line = "You don't have access, it isn't allowed";
    expect(redact(`${line}\n- 00008110-001A2B3C4D5E6F70 (Mona)`)).toBe(`${line}\n[hidden]`);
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

describe("framework check: how iOS finds a library", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const file = (loads: Array<[number, string]>) => {
    const parts = loads.map(([kind, name]) => {
      const command = Buffer.alloc(Math.ceil((25 + name.length) / 8) * 8);
      command.writeUInt32LE(kind, 0);
      command.writeUInt32LE(command.length, 4);
      command.writeUInt32LE(24, 8);
      command.write(name, 24);
      return command;
    });
    const header = Buffer.alloc(32);
    header.writeUInt32LE(0xfeedfacf, 0);
    header.writeUInt32LE(loads.length, 16);
    return Buffer.concat([header, ...parts]);
  };
  /** Files inside Famy.app, by path. */
  const check = (files: Record<string, Array<[number, string]>>) => {
    dir = mkdtempSync(join(tmpdir(), "ipa-test-"));
    const root = join(dir, "Famy.app");
    for (const [rel, loads] of Object.entries({ Famy: [], ...files })) {
      mkdirSync(join(root, rel, ".."), { recursive: true });
      writeFileSync(join(root, rel), file(loads));
    }
    return missingFrameworks(root).missing;
  };
  const LOAD = 0xc;

  it("fails without a Swift library that iOS does not provide", () => {
    const span: [number, string] = [LOAD, "@rpath/libswiftCompatibilitySpan.dylib"];
    expect(check({ Famy: [span] })).toEqual(["libswiftCompatibilitySpan.dylib (needed by Famy)"]);
    expect(check({ Famy: [span], "Frameworks/libswiftCompatibilitySpan.dylib": [] })).toEqual([]);
    expect(check({ Famy: [[LOAD, "@rpath/libswiftFoundation.dylib"]] })).toEqual([]);
  });

  it("checks upward loads", () => {
    expect(check({ Famy: [[0x80000023, "@rpath/Up.framework/Up"]] })).toHaveLength(1);
  });

  it("resolves @loader_path from the file that loads", () => {
    const loads: Array<[number, string]> = [[LOAD, "@loader_path/../B.framework/B"]];
    expect(check({ "Frameworks/A.framework/A": loads })).toHaveLength(1);
    expect(check({ "Frameworks/A.framework/A": loads, "Frameworks/B.framework/B": [] })).toEqual([]);
  });

  it("reads loose .dylib files too", () => {
    const loads: Array<[number, string]> = [[LOAD, "@rpath/Gone.framework/Gone"]];
    expect(check({ "Frameworks/libloose.dylib": loads })).toEqual([
      "Gone.framework/Gone (needed by libloose.dylib)",
    ]);
  });

  it("accepts a framework inside a framework, and checks what that one needs", () => {
    const outer: Array<[number, string]> = [[LOAD, "@rpath/In.framework/In"]];
    const inner = "Frameworks/Out.framework/Frameworks/In.framework/In";
    expect(check({ "Frameworks/Out.framework/Out": outer, [inner]: [] })).toEqual([]);
    expect(
      check({ "Frameworks/Out.framework/Out": outer, [inner]: [[LOAD, "@rpath/No.framework/No"]] }),
    ).toEqual(["No.framework/No (needed by In)"]);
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
