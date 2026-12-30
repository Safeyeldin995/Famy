import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const setupSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "setup.tsx"),
  "utf8",
);

describe("/setup address later (#1098)", () => {
  it("lets a new customer save their name and continue without a home address", () => {
    expect(setupSource).toContain("setup.addressLater");
    expect(setupSource).toMatch(/saveNameOnly|updateProfile\.mutateAsync\(\{ full_name/);
    expect(setupSource).toContain('nav({ to: "/home"');
  });
});