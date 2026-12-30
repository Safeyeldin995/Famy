/**
 * End-to-end journey for #1098 runs in qa/journeys/s-address-later-pin-1098.spec.ts
 * (Playwright + local stack). Unit coverage for the same rules:
 * - src/lib/db/__tests__/address-pin-area-guard.test.ts
 * - src/routes/__tests__/setup.addressLater.render.test.tsx
 */
import { accessSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(fileURLToPath(import.meta.url), "../..");

describe("journey #1098 wiring", () => {
  it("keeps a Playwright journey spec for signup → لاحقا → online → in-home address gate", () => {
    const spec = join(root, "journeys/s-address-later-pin-1098.spec.ts");
    accessSync(spec);
    expect(spec).toMatch(/s-address-later-pin-1098\.spec\.ts$/);
  });
});