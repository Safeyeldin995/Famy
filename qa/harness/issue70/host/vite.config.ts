import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { issue70MockPlugin } from "./mock-plugin.mjs";
import { DEFAULT_HARNESS_PORT, HARNESS_HOST } from "./constants.mjs";

const hostDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(hostDir, "../../../..");

export default defineConfig({
  root: hostDir,
  envDir: hostDir,
  envPrefix: "VITE_",
  plugins: [react(), tailwindcss(), issue70MockPlugin(repoRoot)],
  resolve: {
    // No TanStack Start plugin here: route Start imports to client-only stubs so the
    // dep optimizer never bundles the Start server entry (#tanstack-*-entry imports).
    alias: {
      "@tanstack/react-start/server": path.join(hostDir, "tanstack-start-server.stub.ts"),
      "@tanstack/react-start": path.join(hostDir, "tanstack-start.stub.ts"),
      "@": path.join(repoRoot, "src"),
    },
  },
  appType: "spa",
  server: {
    host: HARNESS_HOST,
    port: DEFAULT_HARNESS_PORT,
    strictPort: true,
    fs: { allow: [repoRoot] },
  },
});
