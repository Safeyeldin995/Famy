import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDER_PRICE_SERVICE_FIELD_NAMES } from "@/lib/pricing/providerPriceServiceFields";
import { PROVIDER_PRICE_SERVICE_EMBED } from "../providerPriceServiceSelect";

function readRepo(rel: string) {
  return readFileSync(path.join(process.cwd(), rel), "utf8");
}

function sliceFn(src: string, name: string) {
  const needle = `export function ${name}(`;
  const start = src.indexOf(needle);
  expect(start, needle).toBeGreaterThan(-1);
  const end = src.indexOf("export function", start + needle.length);
  return end === -1 ? src.slice(start) : src.slice(start, end);
}

function expectProviderPriceServiceSelect(block: string) {
  expect(block).toContain("service:services(");
  const expanded = block.replace(
    "${PROVIDER_PRICE_SERVICE_EMBED}",
    PROVIDER_PRICE_SERVICE_EMBED,
  );
  for (const field of PROVIDER_PRICE_SERVICE_FIELD_NAMES) {
    expect(expanded).toContain(field);
  }
}

describe("provider price query selects", () => {
  it("keeps the shared embed snippet in sync", () => {
    expect(PROVIDER_PRICE_SERVICE_EMBED).toBe(
      "slug, pricing_model, duration_min, fixed_start_time",
    );
  });

  it("admin provider detail loads pricing fields on services", () => {
    expectProviderPriceServiceSelect(
      sliceFn(readRepo("src/lib/db/admin-queries.ts"), "useAdminProvider"),
    );
  });

  it("flagged provider services load pricing fields on services", () => {
    expectProviderPriceServiceSelect(
      sliceFn(readRepo("src/lib/db/admin-queries.ts"), "useFlaggedProviderServices"),
    );
  });

  it("online lesson settings loads pricing fields on services", () => {
    const block = readRepo("src/lib/db/online-lesson-settings-queries.ts");
    expect(block).toContain(`\${PROVIDER_PRICE_SERVICE_EMBED}`);
    expectProviderPriceServiceSelect(block);
  });

  it("admin price-change review loads pricing fields on services", () => {
    const block = readRepo("src/routes/admin.price-change.$id.tsx");
    expect(block).toContain("PROVIDER_PRICE_SERVICE_EMBED");
    expectProviderPriceServiceSelect(block);
  });

  it("mobile provider services detail loads pricing fields on services", () => {
    expectProviderPriceServiceSelect(readRepo("mobile/src/lib/provider/profileQueries.ts"));
  });

  it("admin service-request review loads pricing fields after the RPC", () => {
    const block = sliceFn(
      readRepo("src/lib/db/admin-service-request-queries.ts"),
      "useAdminProviderServiceRequest",
    );
    expect(block).toContain('.from("services")');
    expect(block).toContain(".select(PROVIDER_PRICE_SERVICE_EMBED)");
  });
});