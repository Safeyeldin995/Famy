import { describe, expect, it } from "vitest";
import { capabilitySessionPriceFromOption } from "../capabilitySessionPrice";
import type { TeachingCapabilityOption } from "../teachingCapabilities";

/** Documents customer-facing tutoring session price rules (issue #1093 review). */
describe("lesson session price display rules", () => {
  const sample = {
    price: 400,
    onlineSessionPrice: 300,
  } as Pick<TeachingCapabilityOption, "price" | "onlineSessionPrice">;

  it("online surfaces use COALESCE(online_session_price, session_price)", () => {
    expect(capabilitySessionPriceFromOption(sample, "online")).toBe(300);
  });

  it("in-person surfaces use session_price", () => {
    expect(capabilitySessionPriceFromOption(sample, "in_person")).toBe(400);
  });
});