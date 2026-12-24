import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reloadApp } from "@/lib/reloadApp";

const calls = vi.hoisted(() => [] as { name: string; args: unknown[] }[]);
const native = vi.hoisted(() => ({ present: true }));
vi.mock("expo", () => ({
  reloadAppAsync: async (...args: unknown[]) => void calls.push({ name: "reload", args }),
}));
vi.mock("react-native", () => ({
  TurboModuleRegistry: {
    get: (module: string) =>
      native.present && module === "RNCAsyncStorage"
        ? new Proxy({}, { get: (_, name: string) => record(name) })
        : null,
  },
}));
// The native call never answers here: the reload must not wait for it.
const record =
  (name: string) =>
  (...args: unknown[]) =>
    void calls.push({ name, args });

beforeEach(() => {
  calls.length = 0;
  native.present = true;
});
afterEach(() => vi.unstubAllEnvs());

it("only reloads, once, in a normal build", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  await reloadApp("layout direction");
  await reloadApp();
  expect(calls).toEqual([
    { name: "reload", args: ["layout direction"] },
    { name: "reload", args: [undefined] },
  ]);
  expect(log).not.toHaveBeenCalled();
});

it("starts storage reads before the first-open reload of the ci-local build, and never writes", async () => {
  vi.stubEnv("EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  await reloadApp("layout direction");
  expect(calls.pop()).toEqual({ name: "reload", args: ["layout direction"] });
  expect(new Set(calls.map((call) => call.name))).toEqual(new Set(["multiGet"]));
  // 600 groups of 999 keys, the size AsyncStorageModule.java asks SQLite for at a time.
  const keys = calls.map((call) => call.args[0] as string[]);
  expect(keys.reduce((sum, list) => sum + list.length / 999, 0)).toBe(600);
  expect(new Set(keys.flat())).toEqual(new Set(["-"]));
  // start-loop.sh counts this line.
  expect(log.mock.calls).toEqual([["[famy-ci-local] reload stress: 30 storage reads started"]]);
});

it("says so when there is nothing to read from, and still reloads", async () => {
  vi.stubEnv("EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS", "1");
  native.present = false;
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  await reloadApp("layout direction");
  expect(calls.map((call) => call.name)).toEqual(["reload"]);
  expect(log.mock.calls.flat().join()).toContain(" 0 storage reads started");
});

it("leaves the reload of a language button alone, as in the real build", async () => {
  vi.stubEnv("EXPO_PUBLIC_FAMY_CI_LOCAL_RELOAD_STRESS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  await reloadApp();
  expect(calls).toEqual([{ name: "reload", args: [undefined] }]);
  expect(log).not.toHaveBeenCalled();
});

it("is the only place that asks Expo for a reload", () => {
  const src = path.resolve(__dirname, "../..");
  const users = fs
    .readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
    .filter((file) => fs.readFileSync(path.join(src, file), "utf8").includes("reloadAppAsync"));
  expect(users).toEqual([path.join("lib", "reloadApp.ts")]);
});
