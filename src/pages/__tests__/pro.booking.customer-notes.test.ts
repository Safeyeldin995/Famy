import { describe, expect, it } from "vitest";
import { proBookingShowsStandaloneCustomerNotes } from "../pro.booking.id";

describe("proBookingShowsStandaloneCustomerNotes", () => {
  it("does not show the standalone row when elderly-care already shows notes in ElderCareDetailsCard", () => {
    expect(proBookingShowsStandaloneCustomerNotes("Ring the bell twice", "elderly-care")).toBe(
      false,
    );
  });

  it("shows the standalone row for non–elder-care services with notes", () => {
    expect(proBookingShowsStandaloneCustomerNotes("Please call on arrival", "babysitting")).toBe(
      true,
    );
  });
});