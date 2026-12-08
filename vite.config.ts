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
      "import.meta.env.VITE_EMAIL_AUTH_ENABLED": JSON.stringify(process.env.VITE_EMAIL_AUTH_ENABLED ?? ""),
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
    vercel: { entryFormat: "node" },
    traceDeps: ["firebase-admin*", "@firebase/app*", "@firebase/auth*"],
  },
});
