import { describe, expect, it } from "vitest";
import { isBabysittingCategorySlug } from "../babysittingRecipient";
import { hasSupervisionNote } from "../supervisionMode";
import {
  babysittingDetailsCardVisible,
  babysittingLegacySupervisionOnlyCard,
} from "../babysittingDetails";

function providerShowsSupervisionLine(
  categorySlug: string | null | undefined,
  supervisionMode: string | null | undefined,
): boolean {
  return !isBabysittingCategorySlug(categorySlug) && hasSupervisionNote(supervisionMode);
}

describe("babysitting vs lesson booking detail", () => {
  it("in-person lesson: supervision line only, no children details block", () => {
    const supervision = "adult_present";
    expect(providerShowsSupervisionLine("tutoring-math", supervision)).toBe(true);
    expect(babysittingDetailsCardVisible({ parsed: null, childCount: 1, childrenLength: 0 })).toBe(
      false,
    );
  });

  it("online lesson for a child under 12: parent_online line only, no children card", () => {
    const supervision = "parent_online";
    expect(providerShowsSupervisionLine("tutoring-arabic", supervision)).toBe(true);
    expect(babysittingDetailsCardVisible({ parsed: null, childCount: 1, childrenLength: 0 })).toBe(
      false,
    );
    expect(
      babysittingLegacySupervisionOnlyCard({
        parsed: null,
        childCount: 1,
        childrenLength: 0,
        supervisionMode: supervision,
      }),
    ).toBe(false);
  });
});