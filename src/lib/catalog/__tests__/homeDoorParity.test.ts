import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HOME_CATEGORY_IDS } from "../homeCategories";
import { LANDING_SERVICE_ACCENTS, LANDING_SERVICE_COLORS } from "@/components/site/landingServiceColors";
import { LANDING_SERVICE_ICONS } from "@/components/site/LandingServiceIcon";

const landing = readFileSync(resolve("src/routes/index.tsx"), "utf8");
const home = readFileSync(resolve("src/routes/home.tsx"), "utf8");
const mobileHome = readFileSync(
  resolve("mobile/src/app/(customer)/(tabs)/home.tsx"),
  "utf8",
);

describe("home and landing service visuals (issue 1050)", () => {
  it("orders doors with HOME_CATEGORY_IDS on the landing page", () => {
    expect(landing).not.toContain("LANDING_ORDER");
    expect(landing).toContain("landingDoorKeys");
  });

  it("uses shared landing colours and icons on the customer home", () => {
    expect(home).toContain("LANDING_SERVICE_COLORS");
    expect(home).toContain("LANDING_SERVICE_ACCENTS");
    expect(home).toContain("LANDING_SERVICE_ICONS");
    expect(home).not.toMatch(/bg-lavender\/\[0\.14\]/);
  });

  it("covers every home category in the landing palette and icons", () => {
    for (const id of HOME_CATEGORY_IDS) {
      expect(LANDING_SERVICE_COLORS[id]).toBeTruthy();
      expect(LANDING_SERVICE_ACCENTS[id]).toBeTruthy();
      expect(LANDING_SERVICE_ICONS[id]).toBeTruthy();
    }
  });

  it("uses BookOpen, Languages and Music on the app home for lesson doors", () => {
    expect(mobileHome).toContain("BookOpen");
    expect(mobileHome).toContain("Languages");
    expect(mobileHome).toContain("Music");
    expect(mobileHome).not.toContain("TILE_ORDER");
  });
});