import { describe, expect, it } from "vitest";
import {
  LANDING_JS_BUDGET_BYTES,
  MARKETING_ROUTES,
  PUBLIC_DATA_ROUTES,
  checkLandingBundle,
  preloadsForRoute,
} from "../checks/check-landing-bundle.mjs";

type Manifest = { routes: Record<string, { preloads?: string[] }> };

const SHARED = ["/assets/index-AAAAAAAA.js", "/assets/client-BBBBBBBB.js"];

function manifest(overrides: Record<string, string[]> = {}, root: string[] = SHARED): Manifest {
  const routes: Manifest["routes"] = { __root__: { preloads: root } };
  for (const id of [...MARKETING_ROUTES, ...PUBLIC_DATA_ROUTES]) {
    routes[id] = { preloads: [`/assets/page-${id.replace(/\W/g, "")}-CCCCCCCC.js`] };
  }
  for (const [id, preloads] of Object.entries(overrides)) routes[id] = { preloads };
  return { routes };
}

const small = () => ({ size: 1000, text: "console.log(1)" });

describe("checkLandingBundle (#725)", () => {
  it("passes a lean build", () => {
    const result = checkLandingBundle(manifest(), small);
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.landing.chunks).toBe(3);
  });

  it("merges the root route's chunks into every page", () => {
    expect(preloadsForRoute(manifest(), "/")).toEqual([...SHARED, "/assets/page--CCCCCCCC.js"]);
  });

  it.each([
    ["admin", "/assets/AdminConfirmModal-DDDDDDDD.js"],
    ["admin route", "/assets/admin.settings-DDDDDDDD.js"],
    ["pro route", "/assets/pro.profile-DDDDDDDD.js"],
    ["provider onboarding", "/assets/changesHomeModel-DDDDDDDD.js"],
    ["firebase", "/assets/firebaseAuth.browser-DDDDDDDD.js"],
    ["otp", "/assets/OtpService-DDDDDDDD.js"],
    ["livekit", "/assets/livekit-client.esm-DDDDDDDD.js"],
    ["maps", "/assets/LocationPicker-DDDDDDDD.js"],
    ["english locale", "/assets/en-DDDDDDDD.js"],
  ])("fails when the root route preloads %s code", (_label, chunk) => {
    const result = checkLandingBundle(manifest({}, [...SHARED, chunk]), small);
    expect(result.ok).toBe(false);
    expect(result.problems.some((p) => p.startsWith("/:") && p.includes(chunk))).toBe(true);
    // Every public page shares the root chunks, so every public page is flagged.
    for (const id of [...MARKETING_ROUTES, ...PUBLIC_DATA_ROUTES]) {
      expect(result.problems.some((p) => p.startsWith(`${id}:`))).toBe(true);
    }
  });

  it("fails when the landing route itself preloads booking code, but allows it on data pages", () => {
    const booking = "/assets/booking._id-DDDDDDDD.js";
    const landing = checkLandingBundle(manifest({ "/": [booking] }), small);
    expect(landing.problems).toEqual([`/: preloads booking code chunk ${booking}`]);
    const online = checkLandingBundle(manifest({ "/online/": [booking] }), small);
    expect(online.ok).toBe(true);
  });

  it("does not mistake icon chunks such as book-open for booking code", () => {
    const result = checkLandingBundle(manifest({ "/": ["/assets/book-open-DDDDDDDD.js"] }), small);
    expect(result.ok).toBe(true);
  });

  it("fails when a preloaded chunk bundles the Firebase or LiveKit library", () => {
    const readChunk = (chunk: string) =>
      chunk.startsWith("/assets/index-")
        ? { size: 1000, text: 'fetch("https://identitytoolkit.googleapis.com/v1/accounts")' }
        : chunk.startsWith("/assets/client-")
          ? { size: 1000, text: "RoomEvent.Connected" }
          : small();
    const result = checkLandingBundle(manifest(), readChunk);
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("Firebase Auth library");
    expect(result.problems.join("\n")).toContain("LiveKit client library");
  });

  it("fails when the landing page goes over its JS budget", () => {
    const big = () => ({ size: Math.ceil(LANDING_JS_BUDGET_BYTES / 3) + 1, text: "" });
    const result = checkLandingBundle(manifest(), big);
    expect(result.ok).toBe(false);
    expect(result.problems.some((p) => p.includes("over the"))).toBe(true);
  });

  it("fails when a public route is missing from the manifest", () => {
    const m = manifest();
    delete m.routes["/about"];
    expect(checkLandingBundle(m, small).problems).toContain("/about: route is missing from the build manifest");
  });
});
