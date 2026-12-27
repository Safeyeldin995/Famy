import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";
import { AdminBookingNotesSection } from "../AdminBookingNotesSection";

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}));

afterEach(cleanup);

const note = "Please arrive quietly";

describe("AdminBookingNotesSection", () => {
  it("shows elder care details once for elderly-care", () => {
    const { container } = render(
      <AdminBookingNotesSection
        booking={{
          notes: note,
          service: { category: { slug: "elderly-care" } },
          elder_care_details: { mobility_level: "independent" },
        }}
      />,
    );
    expect(screen.getByText(en.elderCareBooking.detailsTitle)).toBeTruthy();
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.queryByText(en.admin.bookings.customerNotes)).toBeNull();
    const titles = container.textContent?.match(new RegExp(en.elderCareBooking.detailsTitle, "g"));
    expect(titles?.length).toBe(1);
  });

  it.each(["hourly-babysitting", "online-tutoring"] as const)(
    "shows customer notes once for %s without elder card",
    (slug) => {
    const { container } = render(
      <AdminBookingNotesSection
        booking={{
          notes: note,
          service: { category: { slug } },
        }}
      />,
    );
    expect(screen.getByText(en.admin.bookings.customerNotes)).toBeTruthy();
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.queryByText(en.elderCareBooking.detailsTitle)).toBeNull();
    const customerTitles = container.textContent?.match(
      new RegExp(en.admin.bookings.customerNotes, "g"),
    );
    expect(customerTitles?.length).toBe(1);
    },
  );
});