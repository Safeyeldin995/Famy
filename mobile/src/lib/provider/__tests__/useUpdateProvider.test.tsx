// @vitest-environment jsdom
import { createElement, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUpdateProvider } from "@/lib/provider/queries";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }),
    },
    from: () => ({
      update: () => ({
        eq: async () => ({ error: new Error("update failed") }),
      }),
    }),
  },
}));

describe("useUpdateProvider", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let qc: QueryClient;

  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });

  afterEach(() => {
    root.unmount();
    host.remove();
  });

  it("invalidates my-provider after a failed update", async () => {
  const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
  function Probe() {
    const mutation = useUpdateProvider();
    const [fired, setFired] = useState(false);
    useEffect(() => {
      if (fired) return;
      setFired(true);
      mutation.mutate({ min_notice_hours: 2 });
    }, [fired, mutation]);
    return null;
  }

  await act(async () => {
    root.render(
      createElement(QueryClientProvider, { client: qc }, createElement(Probe)),
    );
  });

  await vi.waitFor(() => {
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-provider"] });
  });
  });
});