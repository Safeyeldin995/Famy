// @vitest-environment jsdom
import React, { type ComponentType } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import en from "@/lib/i18n/locales/en";

const mutations = vi.hoisted(() => ({
  setTimes: vi.fn(() => ({ isPending: false, mutate: vi.fn() })),
  setStatus: vi.fn(() => ({ isPending: false, mutate: vi.fn() })),
}));

vi.mock("@/lib/db/admin-queries", () => ({
  useAdminSetBookingSessionTimes: () => mutations.setTimes(),
  useAdminSetBookingStatus: () => mutations.setStatus(),
}));
vi.mock("./AdminConfirmModal", () => ({ AdminConfirmModal: () => null }));

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });
const adminBookings = (en as unknown as { admin: { bookings: Record<string, string> } }).admin
  .bookings;

const { AdminBookingLifecyclePanel } = await import("../AdminBookingLifecyclePanel");
const Panel = AdminBookingLifecyclePanel as ComponentType<{ booking: Record<string, unknown> }>;

function renderPanel(overrides?: Record<string, unknown>) {
  return render(
    <I18nextProvider i18n={i18n}>
      <Panel
        booking={{
          id: "b1",
          status: "in_progress",
          start_at: "2026-01-01T10:00:00Z",
          end_at: "2026-01-01T11:00:00Z",
          created_at: "2026-01-01T09:00:00Z",
          session_started_at: "2026-01-01T10:05:00+02:00",
          session_ended_at: null,
          arrival_confirmed_at: null,
          ...overrides,
        }}
      />
    </I18nextProvider>,
  );
}

afterEach(() => cleanup());

describe("AdminBookingLifecyclePanel session times", () => {
  it("blocks save when a stored session start time is cleared", () => {
    renderPanel();
    const started = screen.getByLabelText(adminBookings.sessionStarted);
    fireEvent.change(started, { target: { value: "" } });
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "fix timestamps" },
    });
    expect(screen.getByText(adminBookings.sessionTimeRequired)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: adminBookings.saveSessionTimes }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("allows save when a field that was always empty stays empty", () => {
    renderPanel();
    const ended = screen.getByLabelText(adminBookings.sessionEnded);
    fireEvent.change(ended, { target: { value: "2026-01-01T11:05" } });
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "record end" },
    });
    expect(screen.queryByText(adminBookings.sessionTimeRequired)).toBeNull();
    expect(
      (screen.getByRole("button", { name: adminBookings.saveSessionTimes }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});
