/**
 * Production 21 Dec 2026: an admin on /online/tutors got «حدث خطأ ما» while
 * search_marketplace_providers answered 403 (42501 'Customer identity required')
 * 21 times in a minute: react-query retried the refusal and the 5 s poll asked again.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const getSession = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc, auth: { getSession } },
}));

import { useOnlineTutors } from "@/lib/db/queries";
import { CUSTOMER_MARKETPLACE_REFETCH_MS, customerMarketplaceRefetchInterval } from "@/lib/db/marketplace-cache";

const REFUSED = { code: "42501", message: "Customer identity required" };

function wrapper({ children }: { children: ReactNode }) {
  // The app's QueryClient defaults (src/router.tsx): retry 3 unless the query says otherwise.
  const client = new QueryClient();
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const rpcNames = () => rpc.mock.calls.map((call) => call[0]);

beforeEach(() => {
  rpc.mockReset();
  getSession.mockReset();
  getSession.mockResolvedValue({ data: { session: { access_token: "jwt" } } });
});

describe("useOnlineTutors", () => {
  it("never calls the customer-only search for an admin or provider account", async () => {
    const { result } = renderHook(
      () => useOnlineTutors(80, { viewer: "notCustomer", userId: "admin-1" }),
      { wrapper },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.fetchStatus).toBe("idle");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("calls nothing until the session and roles are known", async () => {
    renderHook(() => useOnlineTutors(80, { viewer: "loading", userId: null }), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not retry a 42501 refusal (fails after one call, not after 1 s + 2 s + 4 s of retries)", async () => {
    rpc.mockResolvedValue({ data: null, error: REFUSED });
    const { result } = renderHook(
      () => useOnlineTutors(80, { viewer: "unknown", userId: "u1" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 900 });
    expect(rpcNames()).toEqual(["search_marketplace_providers"]);
    expect(result.current.error).toMatchObject(REFUSED);
  });

  it("asks the public list when the client has no session at call time (no anon call to the customer RPC)", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(
      () => useOnlineTutors(80, { viewer: "customer", userId: "u1" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcNames()).toEqual(["guest_search_online_tutors"]);
  });

  it("a customer uses the customer search", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(
      () => useOnlineTutors(80, { viewer: "customer", userId: "u1" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcNames()).toEqual(["search_marketplace_providers"]);
    expect(result.current.data).toEqual([]);
  });

  it("a guest uses the public list", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(() => useOnlineTutors(80, { viewer: "guest", userId: null }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcNames()).toEqual(["guest_search_online_tutors"]);
  });
});

describe("customerMarketplaceRefetchInterval", () => {
  it("stops polling after a permission refusal", () => {
    expect(customerMarketplaceRefetchInterval({ state: { status: "error", error: REFUSED } } as never)).toBe(false);
  });
  it("keeps polling a successful search and after a transient failure", () => {
    expect(customerMarketplaceRefetchInterval({ state: { status: "success", error: null } } as never)).toBe(
      CUSTOMER_MARKETPLACE_REFETCH_MS,
    );
    expect(
      customerMarketplaceRefetchInterval({ state: { status: "error", error: new Error("Failed to fetch") } } as never),
    ).toBe(CUSTOMER_MARKETPLACE_REFETCH_MS);
  });
});
