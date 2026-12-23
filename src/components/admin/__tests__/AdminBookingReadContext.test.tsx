import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";
import { AdminBookingReadContext } from "../AdminBookingReadContext";

vi.mock("@/lib/db/admin-operation-queries", () => ({ useAdminBookingHistory: () => ({ data: [] }) }));
vi.mock("@/lib/db/messaging", () => ({
  useConversationByBooking: () => ({ data: "c1" }),
  useMessages: () => ({
    data: [{ id: "m1", message_type: "text", body: "مرحبا", sender_role: "customer", created_at: "2026-12-20T10:00:00Z" }],
  }),
}));

beforeAll(async () => {
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
afterEach(cleanup);

it("lets a keyboard user reach and scroll the booking's messages, by name", () => {
  render(<AdminBookingReadContext bookingId="b1" status="confirmed" />);
  const list = screen.getByRole("region", { name: "محادثة الحجز (للعرض فقط)" });
  expect(list.tabIndex).toBe(0);
  expect(list.textContent).toContain("مرحبا");
});
