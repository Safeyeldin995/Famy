import { describe, expect, it } from "vitest";
import {
  capabilityForBookingQuote,
  capabilitySessionPrice,
  capabilitySessionPriceFromOption,
  teachingCapabilitiesForMode,
} from "../capabilitySessionPrice";

const base = { sessionPrice: 400, onlineSessionPrice: 250 as number | null };

describe("capabilitySessionPrice", () => {
  it("uses at-home price for in_person", () => {
    expect(capabilitySessionPrice(base, "in_person")).toBe(400);
    expect(capabilitySessionPrice({ sessionPrice: 400, onlineSessionPrice: null }, "in_person")).toBe(
      400,
    );
  });

  it("uses online price when set, else at-home", () => {
    expect(capabilitySessionPrice(base, "online")).toBe(250);
    expect(capabilitySessionPrice({ sessionPrice: 400, onlineSessionPrice: null }, "online")).toBe(
      400,
    );
    expect(
      capabilitySessionPrice({ sessionPrice: 400, onlineSessionPrice: undefined }, "online"),
    ).toBe(400);
  });

  it("supports online higher than at-home and empty online", () => {
    expect(capabilitySessionPrice({ sessionPrice: 400, onlineSessionPrice: 500 }, "online")).toBe(
      500,
    );
    expect(capabilitySessionPrice({ sessionPrice: 400, onlineSessionPrice: 0 }, "online")).toBe(400);
  });

  it("maps capability options for customer display", () => {
    const cap = {
      id: "c1",
      price: 400,
      onlineSessionPrice: 250,
      durationMin: 60,
    };
    expect(capabilitySessionPriceFromOption(cap, "online")).toBe(250);
    expect(teachingCapabilitiesForMode([cap as any], "online")[0]?.price).toBe(250);
    expect(teachingCapabilitiesForMode([cap as any], "in_person")[0]?.price).toBe(400);
    expect(capabilityForBookingQuote(cap, "online")).toEqual({ durationMin: 60, price: 250 });
  });
});