import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { landingDoorPath } from "@/components/site/landingServiceDestinations";

const landingSource = readFileSync(resolve("src/routes/index.tsx"), "utf8");

describe("landing service destinations", () => {
  it("routes online-bookable doors to /online", () => {
    expect(landingDoorPath("quran")).toBe("/online");
    expect(landingDoorPath("languages")).toBe("/online");
    expect(landingDoorPath("tutoring")).toBe("/online");
  });

  it("routes in-home doors to their category booking entry", () => {
    expect(landingDoorPath("babysitting")).toBe("/category/babysitting");
    expect(landingDoorPath("elderly-care")).toBe("/category/elderly-care");
    expect(landingDoorPath("music")).toBe("/category/music");
  });

  it("wires service cards through landingDoorPath on the landing page", () => {
    expect(landingSource).toContain("to={landingDoorPath(key)}");
    expect(landingSource).toContain('id={`service-${key}`}');
  });
});