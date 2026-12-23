/**
 * Fails when the first load of a public marketing page pulls code it never uses (#725).
 *
 * Reads the TanStack Start manifest of a finished `npm run build`
 * (.vercel/output/functions/__server.func/_tanstack-start-manifest_*.mjs). The manifest lists
 * the chunks the server emits as <link rel="modulepreload"> for each route: the root route's
 * chunks (every page) plus the matched route's chunks.
 *
 * Public pages must not preload admin, /pro, booking, Firebase/OTP, LiveKit or map code, or the
 * English locale (the inactive locale loads on demand), and the landing page keeps a raw JS budget.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const DEFAULT_OUTPUT_DIR = join(repoRoot, ".vercel/output");

/** Pure marketing pages: nothing beyond the shared shell and their own content. */
export const MARKETING_ROUTES = ["/", "/about", "/help", "/contact", "/privacy", "/terms", "/data-deletion"];
/** Public pages that legitimately show tutors or bookings, but never admin, pro, OTP or video code. */
export const PUBLIC_DATA_ROUTES = ["/online/", "/provider/$id"];

/** Chunk file names (the build names a chunk after its main module). */
export const FORBIDDEN_CHUNK_NAMES = [
  { name: "admin code", re: /(^|\/)admin|Admin[A-Z]/ },
  { name: "provider (/pro) code", re: /(^|\/)pro[.-]/ },
  { name: "provider onboarding code", re: /tutorDemand|changesHomeModel|pendingHomeModel|setupItems|(^|\/)credentials/ },
  { name: "Firebase", re: /firebase/i },
  { name: "OTP", re: /otp/i },
  { name: "LiveKit", re: /livekit/i },
  { name: "maps", re: /leaflet|mapbox|maplibre|LocationPicker/i },
  { name: "inactive English locale", re: /(^|\/)en-[A-Za-z0-9_-]{6,}\.js$/ },
];
/** Chunks only the marketing pages must avoid (data pages may show bookings). */
export const MARKETING_ONLY_FORBIDDEN_CHUNK_NAMES = [
  { name: "booking code", re: /(^|\/)(booking|bookings|book)(\.|-[A-Za-z0-9_-]{8}\.js$)|BookingChatPanel|BookingRequestActions/ },
];
/** Text that only appears inside the Firebase and LiveKit libraries. */
export const FORBIDDEN_CHUNK_TEXT = [
  { name: "Firebase Auth library", text: "identitytoolkit.googleapis.com" },
  { name: "LiveKit client library", text: "RoomEvent" },
];

/** Raw (uncompressed) JS budget for the first load of `/`. */
export const LANDING_JS_BUDGET_BYTES = 1_300_000;

/**
 * @param {{ routes: Record<string, { preloads?: string[] }> }} manifest
 * @param {string} routeId
 */
export function preloadsForRoute(manifest, routeId) {
  const root = manifest.routes.__root__?.preloads ?? [];
  const own = manifest.routes[routeId]?.preloads ?? [];
  return [...new Set([...root, ...own])];
}

/**
 * @param {{ routes: Record<string, { preloads?: string[] }> }} manifest
 * @param {(chunk: string) => { size: number; text: string } | null} readChunk
 * @param {{ landingBudgetBytes?: number }} [options]
 * @returns {{ ok: boolean; problems: string[]; landing: { chunks: number; bytes: number } }}
 */
export function checkLandingBundle(manifest, readChunk, options = {}) {
  const budget = options.landingBudgetBytes ?? LANDING_JS_BUDGET_BYTES;
  /** @type {string[]} */
  const problems = [];
  const routes = [...MARKETING_ROUTES, ...PUBLIC_DATA_ROUTES];
  const textHits = new Set();

  for (const routeId of routes) {
    if (!manifest.routes[routeId]) {
      problems.push(`${routeId}: route is missing from the build manifest`);
      continue;
    }
    const marketing = MARKETING_ROUTES.includes(routeId);
    const rules = marketing
      ? [...FORBIDDEN_CHUNK_NAMES, ...MARKETING_ONLY_FORBIDDEN_CHUNK_NAMES]
      : FORBIDDEN_CHUNK_NAMES;
    for (const chunk of preloadsForRoute(manifest, routeId)) {
      for (const rule of rules) {
        if (rule.re.test(chunk)) problems.push(`${routeId}: preloads ${rule.name} chunk ${chunk}`);
      }
      const file = readChunk(chunk);
      if (!file) continue;
      for (const rule of FORBIDDEN_CHUNK_TEXT) {
        const key = `${chunk}|${rule.name}`;
        if (file.text.includes(rule.text) && !textHits.has(key)) {
          textHits.add(key);
          problems.push(`${routeId}: ${chunk} contains the ${rule.name}`);
        }
      }
    }
  }

  let bytes = 0;
  const landingChunks = preloadsForRoute(manifest, "/");
  for (const chunk of landingChunks) bytes += readChunk(chunk)?.size ?? 0;
  if (bytes > budget) {
    problems.push(`/: first-load JS is ${bytes} bytes, over the ${budget} byte budget`);
  }

  return { ok: problems.length === 0, problems, landing: { chunks: landingChunks.length, bytes } };
}

/** Loads the manifest of a finished build and a chunk reader over its static output. */
export async function loadBuild(outputDir = DEFAULT_OUTPUT_DIR) {
  const funcDir = join(outputDir, "functions/__server.func");
  const file = existsSync(funcDir)
    ? readdirSync(funcDir).find((name) => /^_tanstack-start-manifest_.*\.mjs$/.test(name))
    : undefined;
  if (!file) throw new Error(`No build manifest under ${funcDir}. Run "npm run build" first.`);
  const mod = await import(pathToFileURL(join(funcDir, file)).href);
  const staticDir = join(outputDir, "static");
  /** @param {string} chunk */
  const readChunk = (chunk) => {
    const path = join(staticDir, chunk);
    if (!existsSync(path)) return null;
    return { size: statSync(path).size, text: readFileSync(path, "utf8") };
  };
  return { manifest: mod.tsrStartManifest(), readChunk };
}

const invokedDirectly =
  !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const { manifest, readChunk } = await loadBuild(process.argv[2] ?? DEFAULT_OUTPUT_DIR);
  const result = checkLandingBundle(manifest, readChunk);
  if (!result.ok) {
    console.error(`Public pages load code they should not (#725):\n- ${result.problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(
    `Public pages are lean: / preloads ${result.landing.chunks} chunks, ${result.landing.bytes} bytes of JS.`,
  );
}
