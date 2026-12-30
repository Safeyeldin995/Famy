// @vitest-environment jsdom
import React, { type ComponentType } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import en from "@/lib/i18n/locales/en";

const mutations = vi.hoisted(() => ({
  setTimesMutate: vi.fn(),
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

const baseBooking = {
  id: "b1",
  status: "in_progress",
  start_at: "2026-01-01T10:00:00Z",
  end_at: "2026-01-01T11:00:00Z",
  created_at: "2026-01-01T09:00:00Z",
  session_started_at: "2026-01-01T10:05:00+02:00",
  session_ended_at: null,
  arrival_confirmed_at: null,
};

function renderPanel(booking: Record<string, unknown> = baseBooking) {
  return render(
    <I18nextProvider i18n={i18n}>
      <Panel booking={booking} />
    </I18nextProvider>,
  );
}

beforeEach(() => {
  mutations.setTimesMutate.mockReset();
  mutations.setTimes.mockReturnValue({ isPending: false, mutate: mutations.setTimesMutate });
});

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

  it("fills session end from a refresh when it was empty at open", () => {
    const { rerender } = renderPanel();
    expect((screen.getByLabelText(adminBookings.sessionEnded) as HTMLInputElement).value).toBe("");
    rerender(
      <I18nextProvider i18n={i18n}>
        <Panel
          booking={{
            ...baseBooking,
            session_ended_at: "2026-01-01T11:05:00+02:00",
          }}
        />
      </I18nextProvider>,
    );
    expect((screen.getByLabelText(adminBookings.sessionEnded) as HTMLInputElement).value).not.toBe(
      "",
    );
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "note" },
    });
    expect(
      (screen.getByRole("button", { name: adminBookings.saveSessionTimes }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("sends only the start time when the admin changes only start", () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText(adminBookings.sessionStarted), {
      target: { value: "2026-01-01T10:30" },
    });
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "adjust start" },
    });
    fireEvent.click(screen.getByRole("button", { name: adminBookings.saveSessionTimes }));
    expect(mutations.setTimesMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingId: "b1",
        sessionStartedAt: expect.stringMatching(/2026/),
        sessionEndedAt: null,
        arrivalConfirmedAt: null,
      }),
      expect.anything(),
    );
  });

  it("blocks save when refreshed end time is cleared after the provider recorded it", () => {
    const { rerender } = renderPanel();
    rerender(
      <I18nextProvider i18n={i18n}>
        <Panel
          booking={{
            ...baseBooking,
            session_ended_at: "2026-01-01T11:05:00+02:00",
          }}
        />
      </I18nextProvider>,
    );
    fireEvent.change(screen.getByLabelText(adminBookings.sessionEnded), { target: { value: "" } });
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "remove end" },
    });
    expect(screen.getByText(adminBookings.sessionTimeRequired)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: adminBookings.saveSessionTimes }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("allows save when start is set back to the pre-refresh value after a refresh moved it", () => {
    const { rerender } = renderPanel();
    const openedStart = (screen.getByLabelText(adminBookings.sessionStarted) as HTMLInputElement)
      .value;
    rerender(
      <I18nextProvider i18n={i18n}>
        <Panel
          booking={{
            ...baseBooking,
            session_started_at: "2026-01-01T10:30:00+02:00",
          }}
        />
      </I18nextProvider>,
    );
    fireEvent.change(screen.getByLabelText(adminBookings.sessionStarted), {
      target: { value: openedStart },
    });
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "revert start" },
    });
    expect(
      (screen.getByRole("button", { name: adminBookings.saveSessionTimes }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: adminBookings.saveSessionTimes }));
    expect(mutations.setTimesMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionStartedAt: expect.stringMatching(/2026/),
        sessionEndedAt: null,
      }),
      expect.anything(),
    );
  });

  it("disables session time inputs while a save is in flight", () => {
    mutations.setTimes.mockReturnValue({ isPending: true, mutate: mutations.setTimesMutate });
    renderPanel();
    for (const label of [
      adminBookings.sessionStarted,
      adminBookings.sessionEnded,
      adminBookings.arrivalConfirmedAt,
    ]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true);
    }
  });

  it("clears the edited flag when a field is put back to its baseline so refresh can apply", () => {
    const { rerender } = renderPanel();
    const started = screen.getByLabelText(adminBookings.sessionStarted) as HTMLInputElement;
    const baseline = started.value;
    fireEvent.change(started, { target: { value: "2026-01-01T10:40" } });
    fireEvent.change(started, { target: { value: baseline } });
    rerender(
      <I18nextProvider i18n={i18n}>
        <Panel
          booking={{
            ...baseBooking,
            session_started_at: "2026-01-01T10:50:00+02:00",
          }}
        />
      </I18nextProvider>,
    );
    expect((screen.getByLabelText(adminBookings.sessionStarted) as HTMLInputElement).value).toMatch(
      /10:50|10\.50/,
    );
  });

  it("does not send a refreshed start time when only end is edited", () => {
    const { rerender } = renderPanel();
    rerender(
      <I18nextProvider i18n={i18n}>
        <Panel
          booking={{
            ...baseBooking,
            session_started_at: "2026-01-01T10:15:00+02:00",
          }}
        />
      </I18nextProvider>,
    );
    fireEvent.change(screen.getByLabelText(adminBookings.sessionEnded), {
      target: { value: "2026-01-01T11:05" },
    });
    fireEvent.change(screen.getByPlaceholderText(adminBookings.sessionTimesReasonPlaceholder), {
      target: { value: "record end" },
    });
    fireEvent.click(screen.getByRole("button", { name: adminBookings.saveSessionTimes }));
    expect(mutations.setTimesMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionStartedAt: null,
        sessionEndedAt: expect.stringMatching(/2026/),
      }),
      expect.anything(),
    );
  });
});
