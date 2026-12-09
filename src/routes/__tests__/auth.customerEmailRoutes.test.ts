import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const routesDir = dirname(fileURLToPath(import.meta.url));

function readRoute(name: string) {
  return readFileSync(join(routesDir, "..", name), "utf8");
}

describe("customer email auth routes", () => {
  it("redirects /auth/signup to /login when customer email auth is disabled", () => {
    const source = readRoute("auth.signup.tsx");
    expect(source).toContain("webEmailAuthEnabledFromEnv");
    expect(source).toMatch(/if \(!enabled\) nav\(\{ to: "\/login"/);
  });
});