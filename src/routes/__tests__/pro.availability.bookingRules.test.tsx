import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "@/lib/i18n";

const updateProvState = vi.hoisted(() => ({
  mutate: vi.fn(),
  isPending: false,
  isSuccess: false,
  isError: false,
}));

const providerQuery = vi.hoisted(() => ({
  data: {
    id: "prov-1",
    vacation_mode: false,
    buffer_minutes: 15,
    min_notice_hours: 1,
    max_advance_days: 30,
  } as Record<string, unknown> | null,
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
}));

const availabilityData = vi.hoisted(() => [
  { weekday: 1, start_time: "09:00:00", end_time: "17:00:00" },
]);

vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: "/pro/availability" } }),
  createFileRoute: () => (opts: { component: unknown }) => opts,
}));

vi.mock("@/components/famio/ProviderShell", () => ({
  ProviderShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/famio/ui", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PrimaryButton: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/famio/QueryError", () => ({
  QueryError: ({ onRetry }: { onRetry?: () => void }) => (
    <button type="button" onClick={onRetry}>
      retry
    </button>
  ),
}));

vi.mock("@/lib/db/provider-queries", () => ({
  useMyProvider: () => providerQuery,
  useProviderAvailability: () => ({
    data: availabilityData,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useReplaceAvailability: () => ({
    mutate: vi.fn(),
    isPending: false,
    isSuccess: false,
    isError: false,
  }),
  useUpdateProvider: () => updateProvState,
  useProviderVacations: () => ({ data: [], isError: false, refetch: vi.fn() }),
  useAddVacation: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteVacation: () => ({ mutate: vi.fn() }),
  useProviderExceptions: () => ({ data: [], isError: false, refetch: vi.fn() }),
  useAddException: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteException: () => ({ mutate: vi.fn() }),
}));

import { AvailabilityPage } from "@/pages/pro.availability";

function renderAvailabilityPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
  const view = render(
    <QueryClientProvider client={qc}>
      <AvailabilityPage />
    </QueryClientProvider>,
  );
  return { ...view, invalidateSpy };
}

async function openAdvanced() {
  const summary = screen.getByText(i18n.t("pro.schedule.advanced"));
  fireEvent.click(summary);
}

describe("provider booking rules on pro.availability", () => {
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage("en");
    updateProvState.mutate.mockReset();
    updateProvState.isPending = false;
    updateProvState.isSuccess = false;
    updateProvState.isError = false;
    providerQuery.isLoading = false;
    providerQuery.isError = false;
    providerQuery.isFetching = false;
    providerQuery.data = {
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    };
  });

  it("shows saved 1 / 15 / 30 after reload and saves only the changed rule", async () => {
    const { rerender } = renderAvailabilityPage();
    await openAdvanced();
    expect(screen.getByText("15")).toBeTruthy();
    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.getByText("30")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.decrease", { unit: i18n.t("scheduleUi.hoursUnit") }),
      }),
    );

    const saveRules = screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") });
    expect(saveRules.hasAttribute("disabled")).toBe(false);
    fireEvent.click(saveRules);
    expect(updateProvState.mutate).toHaveBeenCalledWith(
      { min_notice_hours: 0 },
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );

    providerQuery.data = {
      ...(providerQuery.data as object),
      buffer_minutes: 15,
      min_notice_hours: 0,
      max_advance_days: 30,
    };
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <AvailabilityPage />
      </QueryClientProvider>,
    );
    await openAdvanced();
    expect(updateProvState.mutate).toHaveBeenCalledTimes(1);
  });

  it("keeps save rules disabled while the provider query is still loading", () => {
    providerQuery.isLoading = true;
    providerQuery.data = null;
    renderAvailabilityPage();
    expect(screen.queryByRole("button", { name: i18n.t("pro.schedule.saveRules") })).toBeNull();
  });

  it("never enables save rules when booking columns were not loaded", async () => {
    providerQuery.data = { id: "prov-1", vacation_mode: false };
    renderAvailabilityPage();
    await openAdvanced();
    expect(screen.queryByRole("button", { name: i18n.t("pro.schedule.saveRules") })).toBeNull();
    expect(screen.getByRole("button", { name: "retry" })).toBeTruthy();
  });

  it("shows provider load error with retry instead of editable rules", () => {
    providerQuery.isError = true;
    providerQuery.data = null;
    renderAvailabilityPage();
    expect(screen.getByRole("button", { name: "retry" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: i18n.t("pro.schedule.saveRules") })).toBeNull();
  });

  it("keeps notice editable after timeout stored 5 while the provider reverts to 4 before refetch", async () => {
    providerQuery.data = {
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 4,
      max_advance_days: 30,
    };
    const { rerender } = renderAvailabilityPage();
    await openAdvanced();
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.increase", { unit: i18n.t("scheduleUi.hoursUnit") }),
      }),
    );
    updateProvState.mutate.mockImplementationOnce((_patch, options) => {
      options?.onError?.(new Error("timeout"));
    });
    fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") }));
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.decrease", { unit: i18n.t("scheduleUi.hoursUnit") }),
      }),
    );
    providerQuery.data = {
      ...(providerQuery.data as object),
      min_notice_hours: 5,
    };
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <AvailabilityPage />
      </QueryClientProvider>,
    );
    await openAdvanced();
    expect(screen.getByText("4")).toBeTruthy();
    const saveRules = screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") });
    expect(saveRules.hasAttribute("disabled")).toBe(false);
    fireEvent.click(saveRules);
    expect(updateProvState.mutate).toHaveBeenLastCalledWith(
      { min_notice_hours: 4 },
      expect.any(Object),
    );
  });

  it("includes a stale notice fix when only buffer changes after refetch", async () => {
    providerQuery.data = {
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 4,
      max_advance_days: 30,
    };
    const { rerender } = renderAvailabilityPage();
    await openAdvanced();
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.increase", { unit: i18n.t("scheduleUi.hoursUnit") }),
      }),
    );
    updateProvState.mutate.mockImplementationOnce((_patch, options) => {
      options?.onError?.(new Error("timeout"));
    });
    fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") }));
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.decrease", { unit: i18n.t("scheduleUi.hoursUnit") }),
      }),
    );
    providerQuery.data = {
      ...(providerQuery.data as object),
      min_notice_hours: 5,
    };
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <AvailabilityPage />
      </QueryClientProvider>,
    );
    await openAdvanced();
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.increase", { unit: i18n.t("scheduleUi.minutes") }),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") }));
    expect(updateProvState.mutate).toHaveBeenLastCalledWith(
      { buffer_minutes: 20, min_notice_hours: 4 },
      expect.any(Object),
    );
  });

  it("shows saved message or error after saving rules", async () => {
    renderAvailabilityPage();
    await openAdvanced();
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.increase", { unit: i18n.t("scheduleUi.minutes") }),
      }),
    );
    updateProvState.mutate.mockImplementationOnce((_patch, options) => {
      options?.onSuccess?.();
    });
    fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") }));

    await waitFor(() => {
      expect(screen.getByText(i18n.t("pro.common.saved"))).toBeTruthy();
    });

    updateProvState.mutate.mockImplementationOnce((_patch, options) => {
      options?.onError?.(new Error("save failed"));
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: i18n.t("providerSetup.increase", { unit: i18n.t("scheduleUi.hoursUnit") }),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.saveRules") }));
    expect(screen.getByRole("alert").textContent).toBe(i18n.t("pro.common.saveFailed"));
  });
});
