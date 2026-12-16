import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CUSTOMER_BOOKING_PATH,
  landingDoorPath,
} from "@/components/site/landingServiceDestinations";
import { isWebSurfacePathAllowed } from "@/lib/web/webSurface";

const landingSource = readFileSync(resolve("src/routes/index.tsx"), "utf8");

describe("landing service destinations", () => {
  it("routes online-bookable doors to /online", () => {
    expect(landingDoorPath("quran")).toBe("/online");
    expect(landingDoorPath("languages")).toBe("/online");
    // Teaching opens the tutoring category (in-home); online lessons are on the hero CTA.
    expect(landingDoorPath("tutoring")).toBe("/category/tutoring");
  });

  it("routes in-home doors to their category booking entry", () => {
    expect(landingDoorPath("babysitting")).toBe("/category/babysitting");
    expect(landingDoorPath("elderly-care")).toBe("/category/elderly-care");
    expect(landingDoorPath("music")).toBe("/category/music");
  });

  it("wires service cards through landingDoorPath on the landing page", () => {
    expect(landingSource).toContain("to={landingDoorPath(key)}");
    expect(landingSource).toContain("id={`service-${key}`}");
  });

  it("keeps primary site booking CTAs on allowed public web paths", () => {
    const productionFlags = { previewRoutesEnabled: false };
    const siteNavPaths = ["/", "/online", "/about", "/help", "/contact"] as const;
    const siteLegalPaths = ["/content/terms", "/content/privacy", "/account/delete"] as const;

    expect(CUSTOMER_BOOKING_PATH).toBe("/online");
    for (const path of [CUSTOMER_BOOKING_PATH, ...siteNavPaths, ...siteLegalPaths]) {
      expect(isWebSurfacePathAllowed(path, {}, productionFlags), path).toBe(true);
    }
    for (const door of [
      "quran",
      "languages",
      "tutoring",
      "babysitting",
      "elderly-care",
      "music",
    ] as const) {
      expect(isWebSurfacePathAllowed(landingDoorPath(door), {}, productionFlags)).toBe(true);
    }
  });
});
