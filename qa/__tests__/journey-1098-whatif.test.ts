import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("journey what-if hooks for #1098", () => {
  it("wj-addr-1 web setup offers لاحقا", () => {
    const setup = readFileSync(join(root, "src/routes/setup.tsx"), "utf8");
    expect(setup).toContain("setup.addressLater");
  });

  it("wj-addr-2 mobile setup offers لاحقا", () => {
    const editor = readFileSync(
      join(root, "mobile/src/ui/customer/AddressEditor.tsx"),
      "utf8",
    );
    expect(editor).toContain("setup.addressLater");
  });

  it("wj-addr-3 search surfaces pin mismatch instead of only noProviders", () => {
    const category = readFileSync(join(root, "src/pages/category.id.tsx"), "utf8");
    const discovery = readFileSync(join(root, "mobile/src/ui/Discovery.tsx"), "utf8");
    expect(category).toContain("addresses.pinOutsideChosenTitle");
    expect(discovery).toContain("addresses.pinOutsideChosenTitle");
  });
});