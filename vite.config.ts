// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Web Sentry release = the deployed commit (Vercel sets VERCEL_GIT_COMMIT_SHA at build time).
// Source maps are not uploaded: that needs a SENTRY_AUTH_TOKEN, which does not exist yet.
const appRelease = process.env.VITE_APP_RELEASE || process.env.VERCEL_GIT_COMMIT_SHA || "";

export default defineConfig({
  vite: {
    define: {
      "import.meta.env.VITE_APP_RELEASE": JSON.stringify(appRelease),
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  nitro: {
    preset: "vercel",
    // @ts-expect-error nitro vercel options exist at runtime but are missing from lovable types
    // The account-deletion route may wait on Apple's token revoke (2 attempts x 5s + 0.5s back-off)
    // after the database work, so give it an explicit 60s limit instead of relying on the plan default.
    // The email worker's longest run is explained at TIME_BUDGET_MS in notificationEmailWorker.server.ts.
    vercel: {
      entryFormat: "node",
      functionRules: {
        "/api/account/delete": { maxDuration: 60 },
        "/api/notifications/email-worker": { maxDuration: 60 },
        "/api/ops/orphan-storage-cleanup": { maxDuration: 60 },
      },
    },
    traceDeps: ["firebase-admin*", "@firebase/app*", "@firebase/auth*"],
  },
});
