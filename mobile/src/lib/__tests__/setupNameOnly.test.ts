import { describe, expect, it } from "vitest";
import type { AddressInput } from "../bookingQueries";
import { canSaveNameOnly } from "../setupNameOnly";

const empty: AddressInput = {
  label: "home",
  city: "Giza",
  street: "",
  area: "",
  lat: null,
  lng: null,
};
const saved = { ...empty, street: "شارع 9", area: "المعادي", lat: 29.9, lng: 31.2 };

describe("canSaveNameOnly", () => {
  it("allows a name-only save from the profile when the address is empty", () => {
    expect(canSaveNameOnly({ editingProfile: true, value: empty, saved: null })).toBe(true);
  });
  it("allows it when the address is unchanged", () => {
    expect(canSaveNameOnly({ editingProfile: true, value: { ...saved }, saved })).toBe(true);
  });
  it("requires the full address when it was changed", () => {
    expect(canSaveNameOnly({ editingProfile: true, value: { ...saved, street: "x" }, saved })).toBe(
      false,
    );
  });
  it("keeps the address required for first-time setup", () => {
    expect(canSaveNameOnly({ editingProfile: false, value: empty, saved: null })).toBe(false);
  });
});
