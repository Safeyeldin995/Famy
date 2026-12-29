import { describe, expect, it } from "vitest";
import { HOME_CATEGORY_IDS, landingDoorKeys, visibleHomeDoors } from "../homeCategories";

const live = [
  "babysitting",
  "quran",
  "music",
  "tutoring",
  "languages",
  "elderly-care",
] as const;

describe("home door order (issue 1050)", () => {
  it("uses HOME_CATEGORY_IDS for landing and website home", () => {
    expect(visibleHomeDoors(live)).toEqual([
      "babysitting",
      "quran",
      "elderly-care",
      "languages",
      "music",
      "tutoring",
    ]);
    expect(landingDoorKeys([...live])).toEqual(visibleHomeDoors(live));
  });

  it("documents the approved app grid order separately from marketing order", () => {
    const web = visibleHomeDoors(live);
    const TILE_ORDER = ["babysitting", "quran", "elderly-care", "languages"] as const;
    const grid = TILE_ORDER.filter((id) => (web as readonly string[]).includes(id));
    const strip = web.filter((id) => !(grid as readonly string[]).includes(id));
    expect(grid).toEqual(["babysitting", "quran", "elderly-care", "languages"]);
    expect(strip).toEqual(["music", "tutoring"]);
    expect([...grid, ...strip].sort().join()).toBe([...web].sort().join());
    expect(HOME_CATEGORY_IDS[0]).toBe("babysitting");
  });
});