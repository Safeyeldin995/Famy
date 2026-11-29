import { describe, expect, it } from "vitest";
import { promoRowFitsMode } from "../promoModeScope";

describe("promoRowFitsMode (online promos)", () => {
  it("hides in-person-only categories when mode is online", () => {
    expect(promoRowFitsMode({ online_allowed: false }, "online")).toBe(false);
    expect(promoRowFitsMode({ online_allowed: true }, "online")).toBe(true);
  });

  it("requires category online_allowed for services", () => {
    expect(
      promoRowFitsMode({ online_allowed: true, category: { online_allowed: false } }, "online"),
    ).toBe(false);
    expect(
      promoRowFitsMode({ online_allowed: true, category: { online_allowed: true } }, "online"),
    ).toBe(true);
  });

  it("does not filter when promo mode is not online", () => {
    expect(
      promoRowFitsMode({ online_allowed: true, category: { online_allowed: false } }, "in_person"),
    ).toBe(true);
  });
});
