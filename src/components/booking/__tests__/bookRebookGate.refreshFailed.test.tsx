import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { BookRebookGate } from "../BookRebookGate";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const query = <T,>(data: T, overrides: Record<string, unknown> = {}) => ({
  data,
  isSuccess: true,
  isLoading: false,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
  ...overrides,
});

/** Read once, then a background refresh failed (or not yet). */
const state = { refreshFailed: false };
const refreshed = <T,>(data: T) =>
  query(data, state.refreshFailed ? { isSuccess: false, isError: true } : {});

vi.mock("@/lib/db/queries", () => ({
  useBooking: () =>
    refreshed({
      provider_id: "prov-1",
      service_id: "svc-hourly",
      start_at: "2026-01-01T10:00:00Z",
      end_at: "2026-01-01T14:00:00Z",
      address_id: "addr-b",
      family_member_id: "child-1",
      supervision_mode: "adult_present",
      teaching_capability_id: null,
      session_duration_min: null,
      requirement_selections: null,
      notes: "",
    }),
  useProviderServices: () =>
    refreshed([
      { service: { id: "svc-hourly", pricing_model: "hourly", category: { slug: "babysitting" } } },
    ]),
  useAddresses: () => query([{ id: "addr-a", is_default: true, lat: 30, lng: 31 }]),
  useBookableServiceIds: () => query(new Map()),
}));

vi.mock("@/lib/db/family-members-queries", () => ({
  useActiveFamilyMembers: () => query([]),
}));

vi.mock("@/lib/db/provider-queries", () => ({
  useRequirementsForService: () => query([]),
}));

vi.mock("@/lib/db/teaching-queries", () => ({
  useApprovedTeachingCapabilities: () => query([]),
}));

describe("BookRebookGate when a refresh fails while the customer is filling the form", () => {
  it("keeps the same prefilled form, so nothing typed is lost", () => {
    const gate = (
      <BookRebookGate providerId="prov-1" rebookFrom="bid-1">
        {({ mountKey, rebookInitial }) => (
          <div data-testid="form">
            {mountKey}
            {rebookInitial ? " prefill" : " fresh"}
          </div>
        )}
      </BookRebookGate>
    );
    const { rerender } = render(gate);
    const before = screen.getByTestId("form").textContent;
    expect(before).toContain("prefill");
    state.refreshFailed = true;
    rerender(<div>{null}</div>);
    rerender(gate);
    expect(screen.queryByText("bookFlow.rebookSourceUnavailable")).toBeNull();
    expect(screen.getByTestId("form").textContent).toBe(before);
  });
});
