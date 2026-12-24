import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Linux gives ports 32768-60999 to outgoing connections; the local stack's 5432x ports are inside. */
it.each([".github/actions/local-stack/action.yml", ".github/workflows/mobile-maestro.yml"])(
  "%s reserves the stack's ports before it installs or starts anything",
  (file) => {
    const text = readFileSync(file, "utf8");
    const reserved = text.indexOf("ip_local_reserved_ports=54320-54329");
    expect(reserved).toBeGreaterThan(0);
    expect(reserved).toBeLessThan(text.indexOf("run: npm ci"));
    expect(reserved).toBeLessThan(text.indexOf("supabase start -x"));
  },
);
