import { describe, expect, it } from "vitest";
import { serviceMatchesSearchContext } from "../searchServiceScope";

describe("serviceMatchesSearchContext", () => {
  it("keeps language learning on the languages door only", () => {
    expect(
      serviceMatchesSearchContext({
        serviceSlug: "language-learning",
        filter: "tutoring",
        teachingDoor: "languages",
      }),
    ).toBe(true);
    expect(
      serviceMatchesSearchContext({
        serviceSlug: "language-learning",
        filter: "tutoring",
        teachingDoor: "music",
      }),
    ).toBe(false);
  });

  it("drops teaching services when the filter leaves tutoring", () => {
    expect(
      serviceMatchesSearchContext({
        serviceSlug: "language-learning",
        filter: "babysitting",
        teachingDoor: null,
      }),
    ).toBe(false);
    expect(
      serviceMatchesSearchContext({
        serviceSlug: "hourly-babysitting",
        filter: "babysitting",
        teachingDoor: null,
      }),
    ).toBe(true);
  });
});
