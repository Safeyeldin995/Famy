import { describe, expect, it } from "vitest";
import { parseBookingElderEmbed } from "../elderBookingEmbed";

describe("parseBookingElderEmbed", () => {
  const row = {
    full_name: "فاطمة",
    medications: "metformin",
    elder_conditions: ["سكري", "ضغط"],
  };

  it("reads a one-to-one PostgREST embed object", () => {
    const parsed = parseBookingElderEmbed(row);
    expect(parsed?.full_name).toBe("فاطمة");
    expect(parsed?.medications).toBe("metformin");
    expect(parsed?.elder_conditions).toEqual(["سكري", "ضغط"]);
  });

  it("tolerates a legacy array embed without dropping the snapshot", () => {
    expect(parseBookingElderEmbed([row])?.full_name).toBe("فاطمة");
    expect(parseBookingElderEmbed([])).toBeNull();
  });
});