// CI lint gate (#733): the rules that catch real runtime bugs, enforced on the
// whole web app. The full config (eslint.config.js) still carries thousands of
// formatting and `any` findings, so it is not a gate yet; run `npm run lint`
// for those.
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      ".output",
      ".vinxi",
      ".vercel",
      "src/routeTree.gen.ts",
      "src/**/__tests__/**",
      "src/**/*.test.{ts,tsx}",
    ],
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser, ecmaVersion: 2022, sourceType: "module" },
    // The TS plugin is registered (rules off) so existing eslint-disable comments resolve.
    plugins: { "react-hooks": reactHooks, "@typescript-eslint": tseslint.plugin },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
    },
  },
);
