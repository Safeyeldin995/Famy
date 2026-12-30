// @vitest-environment jsdom
import { createElement, useEffect, useMemo, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useScheduleBookingRules } from "@/lib/provider/useScheduleBookingRules";

const updateMutate = vi.fn();
const onSaveFailed = vi.fn();
let client: QueryClient;

type ProviderRow = {
  id: string;
  vacation_mode: boolean;
  buffer_minutes?: number;
  min_notice_hours?: number;
  max_advance_days?: number;
};

function TestHarness({
  initialRow,
  onReady,
}: {
  initialRow: ProviderRow;
  onReady: (api: {
    latest: () => ReturnType<typeof useScheduleBookingRules> | null;
    setProviderRow: (row: ProviderRow) => void;
    setLoadError: (failed: boolean) => void;
  }) => void;
}) {
  const [row, setRow] = useState(initialRow);
  const [loadError, setLoadError] = useState(false);
  const providerQ = useMemo(
    () => ({
      data: loadError ? null : row,
      isLoading: false,
      isError: loadError,
      refetch: vi.fn(),
    }),
    [loadError, row],
  );
  const value = useScheduleBookingRules(
    providerQ,
    { mutate: updateMutate, isPending: false },
    onSaveFailed,
  );
  const latestRef = { current: value as ReturnType<typeof useScheduleBookingRules> | null };
  latestRef.current = value;

  useEffect(() => {
    onReady({
      latest: () => latestRef.current,
      setProviderRow: setRow,
      setLoadError,
    });
  }, [onReady, value, row, loadError]);

  return null;
}

let root: Root;
let host: HTMLElement;
let api: {
  latest: () => ReturnType<typeof useScheduleBookingRules> | null;
  setProviderRow: (row: ProviderRow) => void;
  setLoadError: (failed: boolean) => void;
} | null = null;

beforeEach(() => {
  updateMutate.mockReset();
  onSaveFailed.mockReset();
  api = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

async function mountHarness(initialRow: ProviderRow) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  await act(async () => {
    flushSync(() =>
      root.render(
        createElement(wrapper, null, createElement(TestHarness, { initialRow, onReady: (a) => (api = a) })),
      ),
    );
  });
}

describe("useScheduleBookingRules", () => {
  it("keeps rules null and busy until booking columns are loaded", async () => {
    await mountHarness({ id: "prov-1", vacation_mode: false });
    expect(api?.latest()?.rules).toBeNull();
    expect(api?.latest()?.rulesBusy).toBe(true);
  });

  it("does not call update when the tapped value is unchanged", async () => {
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    api?.latest()?.persistRules({ min_notice_hours: 1 });
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("sends only the changed booking rule", async () => {
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    api?.latest()?.persistRules({ min_notice_hours: 2 });
    expect(updateMutate).toHaveBeenCalledWith({ min_notice_hours: 2 }, expect.any(Object));
    expect(updateMutate.mock.calls[0]?.[0]).not.toHaveProperty("buffer_minutes");
  });

  it("refetches my-provider and follows the server after a failed save without remounting", async () => {
    updateMutate.mockImplementation((_patch, options) => {
      options?.onError?.(new Error("timeout"));
    });
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    api?.latest()?.persistRules({ min_notice_hours: 2 });
    expect(onSaveFailed).toHaveBeenCalled();
    expect(api?.latest()?.rules?.min_notice_hours).toBe(1);

    await act(async () => {
      api?.setProviderRow({
        id: "prov-1",
        vacation_mode: false,
        buffer_minutes: 15,
        min_notice_hours: 2,
        max_advance_days: 30,
      });
    });
    expect(api?.latest()?.rules?.min_notice_hours).toBe(2);
  });

  it("updates baseline after a successful save and refetch", async () => {
    updateMutate.mockImplementation((_patch, options) => {
      options?.onSuccess?.();
    });
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    api?.latest()?.persistRules({ buffer_minutes: 30 });
    await act(async () => {
      api?.setProviderRow({
        id: "prov-1",
        vacation_mode: false,
        buffer_minutes: 30,
        min_notice_hours: 1,
        max_advance_days: 30,
      });
    });
    expect(api?.latest()?.rules?.buffer_minutes).toBe(30);
    api?.latest()?.persistRules({ buffer_minutes: 30 });
    expect(updateMutate).toHaveBeenCalledTimes(1);
  });

  it("shows server notice 5 after timeout while the provider still taps 4", async () => {
    updateMutate.mockImplementation((_patch, options) => {
      options?.onError?.(new Error("timeout"));
    });
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 4,
      max_advance_days: 30,
    });
    api?.latest()?.persistRules({ min_notice_hours: 5 });
    await act(async () => {
      api?.setProviderRow({
        id: "prov-1",
        vacation_mode: false,
        buffer_minutes: 15,
        min_notice_hours: 5,
        max_advance_days: 30,
      });
    });
    expect(api?.latest()?.rules?.min_notice_hours).toBe(5);
    api?.latest()?.persistRules({ min_notice_hours: 4 });
    expect(updateMutate).toHaveBeenLastCalledWith({ min_notice_hours: 4 }, expect.any(Object));
  });

  it("sends notice with buffer when baseline is 5 and the provider still shows 4", async () => {
    updateMutate.mockImplementation(() => {});
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 5,
      max_advance_days: 30,
    });
    await act(async () => {
      api?.latest()?.persistRules({ min_notice_hours: 4 });
    });
    await act(async () => {
      api?.latest()?.persistRules({ buffer_minutes: 30 });
    });
    expect(updateMutate).toHaveBeenLastCalledWith(
      { buffer_minutes: 30, min_notice_hours: 4 },
      expect.any(Object),
    );
  });

  it("surfaces provider load failure for retry", async () => {
    await mountHarness({
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    await act(async () => {
      api?.setLoadError(true);
    });
    expect(api?.latest()?.showRulesError).toBe(true);
  });
});