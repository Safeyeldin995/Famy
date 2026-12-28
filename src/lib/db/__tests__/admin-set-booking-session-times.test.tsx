import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";

const rpc = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc },
}));

const { useAdminSetBookingSessionTimes } = await import("../admin-queries");

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe("useAdminSetBookingSessionTimes", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
  });

  it("sends null for unchanged timestamps so PostgREST can call the RPC", async () => {
    const { result } = renderHook(() => useAdminSetBookingSessionTimes(), { wrapper });
    result.current.mutate({
      bookingId: "b1",
      reason: "Adjusted from support",
      sessionStartedAt: "2026-01-01T10:00:00.000Z",
      sessionEndedAt: "2026-01-01T11:00:00.000Z",
      arrivalConfirmedAt: null,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith("admin_set_booking_session_times", {
      p_booking_id: "b1",
      p_reason: "Adjusted from support",
      p_session_started_at: "2026-01-01T10:00:00.000Z",
      p_session_ended_at: "2026-01-01T11:00:00.000Z",
      p_arrival_confirmed_at: null,
    });
  });
});
