// @vitest-environment jsdom
import { createElement, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useScheduleBookingRules } from "@/lib/provider/useScheduleBookingRules";

const updateMutate = vi.fn();
const onSaveFailed = vi.fn();

let providerRow: {
  id: string;
  vacation_mode: boolean;
  buffer_minutes?: number;
  min_notice_hours?: number;
  max_advance_days?: number;
};

let providerQueryState: {
  data: typeof providerRow | null;
  isLoading: boolean;
  isError: boolean;
  refetch: ReturnType<typeof vi.fn>;
};

function HookProbe({
  onReady,
}: {
  onReady: (value: ReturnType<typeof useScheduleBookingRules>) => void;
}) {
  const value = useScheduleBookingRules(
    providerQueryState,
    { mutate: updateMutate, isPending: false },
    onSaveFailed,
  );
  useEffect(() => {
    onReady(value);
  }, [onReady, value]);
  return null;
}

let root: Root;
let host: HTMLElement;
let latest: ReturnType<typeof useScheduleBookingRules> | null = null;
let client: QueryClient;

beforeEach(() => {
  updateMutate.mockReset();
  onSaveFailed.mockReset();
  providerRow = {
    id: "prov-1",
    vacation_mode: false,
    buffer_minutes: 15,
    min_notice_hours: 1,
    max_advance_days: 30,
  };
  providerQueryState = {
    data: providerRow,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  };
  latest = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

async function renderHookProbe() {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  await act(async () => {
    flushSync(() =>
      root.render(
        createElement(wrapper, null, createElement(HookProbe, { onReady: (v) => (latest = v) })),
      ),
    );
  });
}

describe("useScheduleBookingRules", () => {
  it("keeps rules null and busy until booking columns are loaded", async () => {
    providerQueryState.data = { id: "prov-1", vacation_mode: false };
    await renderHookProbe();
    expect(latest?.rules).toBeNull();
    expect(latest?.rulesBusy).toBe(true);
  });

  it("does not call update when the tapped value is unchanged", async () => {
    await renderHookProbe();
    latest?.persistRules({ min_notice_hours: 1 });
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("sends only the changed booking rule", async () => {
    await renderHookProbe();
    latest?.persistRules({ min_notice_hours: 2 });
    expect(updateMutate).toHaveBeenCalledWith({ min_notice_hours: 2 }, expect.any(Object));
    expect(updateMutate.mock.calls[0]?.[0]).not.toHaveProperty("buffer_minutes");
  });

  it("follows the server after a failed save when the provider refetches", async () => {
    updateMutate.mockImplementation((_patch, options) => {
      options?.onError?.(new Error("fail"));
    });
    await renderHookProbe();
    latest?.persistRules({ min_notice_hours: 2 });
    expect(onSaveFailed).toHaveBeenCalled();

    providerRow = { ...providerRow, buffer_minutes: 60, min_notice_hours: 1 };
    providerQueryState = { ...providerQueryState, data: providerRow };
    await renderHookProbe();
    expect(latest?.rules?.buffer_minutes).toBe(60);
    expect(latest?.rules?.min_notice_hours).toBe(1);
  });

  it("updates baseline after a successful save and refetch", async () => {
    updateMutate.mockImplementation((_patch, options) => {
      options?.onSuccess?.();
    });
    await renderHookProbe();
    latest?.persistRules({ buffer_minutes: 30 });
    providerRow = { ...providerRow, buffer_minutes: 30 };
    providerQueryState = { ...providerQueryState, data: providerRow };
    await renderHookProbe();
    expect(latest?.rules?.buffer_minutes).toBe(30);
    latest?.persistRules({ buffer_minutes: 30 });
    expect(updateMutate).toHaveBeenCalledTimes(1);
  });

  it("surfaces provider load failure for retry", async () => {
    providerQueryState = {
      data: null,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    };
    await renderHookProbe();
    expect(latest?.showRulesError).toBe(true);
  });
});
