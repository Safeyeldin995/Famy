import { describe, expect, it } from "vitest";
import { providerSelfServiceBackTarget } from "../providerAccountBack";

describe("providerSelfServiceBackTarget", () => {
  it("returns pro-profile only for approved providers (#434)", () => {
    expect(providerSelfServiceBackTarget(true, "APPROVED")).toBe("/pro-profile");
  });

  it("returns the gated native path for applicants (account tab) and drafts (apply)", () => {
    expect(providerSelfServiceBackTarget(true, "SUBMITTED")).toBe("/pro-profile");
    expect(providerSelfServiceBackTarget(true, "DRAFT")).toBe("/pro-apply");
    expect(providerSelfServiceBackTarget(true, "REJECTED")).toBe("/pro-profile");
  });
});