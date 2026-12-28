import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";
import { AdminCustomerNotes } from "../AdminCustomerNotes";

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}));

afterEach(cleanup);

describe("AdminCustomerNotes", () => {
  it("renders customer notes with a neutral title", () => {
    render(<AdminCustomerNotes notes="Please ring the bell twice" />);
    expect(screen.getByText(en.admin.bookings.customerNotes)).toBeTruthy();
    expect(screen.getByText("Please ring the bell twice")).toBeTruthy();
    expect(screen.queryByText(en.elderCareBooking.detailsTitle)).toBeNull();
  });
});
