import { describe, expect, it } from "vitest";
import { parseBookingElderEmbed } from "../elderBookingEmbed";

describe("parseBookingElderEmbed", () => {
  const row = { full_name: "فاطمة", medications: "metformin" };

  it("reads a one-to-one PostgREST embed object", () => {
    const parsed = parseBookingElderEmbed(row);
    expect(parsed?.full_name).toBe("فاطمة");
    expect(parsed?.medications).toBe("metformin");
  });

  it("tolerates a legacy array embed without dropping the snapshot", () => {
    expect(parseBookingElderEmbed([row])?.full_name).toBe("فاطمة");
    expect(parseBookingElderEmbed([])).toBeNull();
  });
});