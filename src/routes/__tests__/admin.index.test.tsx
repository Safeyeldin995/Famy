// @vitest-environment jsdom
import React, { type ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import en from "@/lib/i18n/locales/en";
import { ADMIN_WORK_QUEUE_KEYS, type AdminWorkQueueKey } from "@/lib/db/admin-work-queue";

const h = vi.hoisted(() => ({
  queue: {} as Record<AdminWorkQueueKey, number>,
  parentCount: 0,
  certRows: [] as unknown[],
  queueState: { isLoading: false, isError: false, error: null as unknown },
  parentState: { isLoading: false, isError: false },
  certState: { isLoading: false, isError: false },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/admin/AdminNavigation", () => ({
  AdminLink: ({
    children,
    to,
    search,
  }: {
    children: React.ReactNode;
    to: string;
    search?: Record<string, string>;
  }) => <a href={search ? `${to}?${new URLSearchParams(search).toString()}` : to}>{children}</a>,
}));
vi.mock("@/lib/db/admin-queries", () => ({
  useAdminWorkQueueCounts: () => ({
    data: h.queueState.isError ? undefined : h.queue,
    isLoading: h.queueState.isLoading,
    isError: h.queueState.isError,
    error: h.queueState.error,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/db/student-parent-link-queries", () => ({
  useAdminStudentParentFlagCount: () => ({
    data: h.parentState.isLoading
      ? undefined
      : h.parentState.isError && h.parentCount === 0
        ? undefined
        : h.parentCount,
    isLoading: h.parentState.isLoading,
    isError: h.parentState.isError,
    isSuccess: !h.parentState.isError && !h.parentState.isLoading,
    error: new Error("parent flags failed"),
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/db/admin-provider-queues", () => ({
  usePendingCertificateQueue: () => ({
    data: h.certState.isLoading
      ? undefined
      : h.certState.isError && h.certRows.length === 0
        ? undefined
        : h.certRows,
    isLoading: h.certState.isLoading,
    isError: h.certState.isError,
    isSuccess: !h.certState.isError && !h.certState.isLoading,
    error: new Error("certificates failed"),
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/db/admin-wallet-ops-queries", () => ({
  useAdminOpsToday: () => ({
    data: {
      lessons_today: 0,
      requests_today: 0,
      completed_today: 0,
      cancelled_today: 0,
      paid_today: 0,
      commission_today: 0,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useAdminOpsProblems: () => ({
    data: {
      paymob_flags: 0,
      attendance_failed: 0,
      stuck_active: 0,
      stuck_pending: 0,
      push_failures: 0,
      app_errors: 0,
      guarantee_review: 0,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/components/admin/AdminFinanceHomeStrip", () => ({
  AdminFinanceHomeStrip: () => null,
}));

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });
const adminHome = (en as unknown as { adminHome: Record<string, unknown> }).adminHome as {
  allClear: string;
  loadError: string;
  countsLoadError: string;
  restClear: string;
  extra: { studentParentFlags: string };
  queue: { provider_incidents: string; pending_certificates: string };
};
const commonLoading = (en as unknown as { common: { loading: string } }).common.loading;

const { Route } = await import("../admin.index");
const AdminHome = Route.options.component as ComponentType;

function resetQueue() {
  for (const key of ADMIN_WORK_QUEUE_KEYS) h.queue[key] = 0;
}
resetQueue();

function renderHome() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nextProvider i18n={i18n}>
        <AdminHome />
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  h.parentCount = 0;
  h.certRows = [];
  h.queueState = { isLoading: false, isError: false, error: null };
  h.parentState = { isLoading: false, isError: false };
  h.certState = { isLoading: false, isError: false };
  resetQueue();
});

describe("admin home work queue (#1038)", () => {
  it("shows a parent wrong-link report with the student-links route", () => {
    h.parentCount = 2;
    renderHome();
    const link = screen.getByRole("link", {
      name: new RegExp(adminHome.extra.studentParentFlags),
    });
    expect(link.getAttribute("href")).toBe("/admin/student-links");
    expect(link.textContent).toContain("2");
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("shows an open provider case with the incidents tab route", () => {
    h.queue.provider_incidents = 1;
    renderHome();
    const link = screen.getByRole("link", {
      name: new RegExp(adminHome.queue.provider_incidents),
    });
    expect(link.getAttribute("href")).toBe("/admin/reports-ugc?tab=incidents");
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("does not show all clear while the certificates query is still loading", () => {
    h.certState.isLoading = true;
    renderHome();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("does not show all clear while the parent count is still loading", () => {
    h.parentState.isLoading = true;
    renderHome();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("keeps the last certificate count when a refresh fails", () => {
    h.certRows = [{ id: "c1" }, { id: "c2" }];
    const { rerender } = renderHome();
    expect(
      screen.getByRole("link", { name: new RegExp(adminHome.queue.pending_certificates) })
        .textContent,
    ).toContain("2");
    h.certState.isError = true;
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <AdminHome />
        </I18nextProvider>
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("link", { name: new RegExp(adminHome.queue.pending_certificates) })
        .textContent,
    ).toContain("2");
    expect(screen.getByText(adminHome.loadError)).toBeTruthy();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("keeps the last parent flag count when a refresh fails", () => {
    h.parentCount = 3;
    const { rerender } = renderHome();
    expect(
      screen.getByRole("link", { name: new RegExp(adminHome.extra.studentParentFlags) })
        .textContent,
    ).toContain("3");
    h.parentState.isError = true;
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <AdminHome />
        </I18nextProvider>
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("link", { name: new RegExp(adminHome.extra.studentParentFlags) })
        .textContent,
    ).toContain("3");
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("does not show all clear when the certificates query fails", () => {
    h.certState.isError = true;
    renderHome();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
    expect(screen.getByText(adminHome.loadError)).toBeTruthy();
  });

  it("shows no certificates card and counts line when certificates failed before any answer", () => {
    h.queue.pending_certificates = 1;
    h.certState.isError = true;
    h.certRows = [];
    renderHome();
    expect(
      screen.queryByRole("link", { name: new RegExp(adminHome.queue.pending_certificates) }),
    ).toBeNull();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
    expect(screen.getByText(adminHome.countsLoadError)).toBeTruthy();
  });

  it("does not show all clear when the parent flag query fails", () => {
    h.parentState.isError = true;
    renderHome();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
    expect(screen.getByText(adminHome.loadError)).toBeTruthy();
  });

  it("does not show loading under a certificates error when nothing else is open", () => {
    h.certState.isError = true;
    renderHome();
    expect(screen.getByText(adminHome.loadError)).toBeTruthy();
    expect(screen.queryByText(commonLoading)).toBeNull();
  });

  it("shows a short line when supplementary counts fail with nothing else open", () => {
    h.certState.isError = true;
    h.parentState.isError = true;
    renderHome();
    expect(screen.getByText(adminHome.countsLoadError)).toBeTruthy();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("does not show all clear when a failed refresh keeps a zero count", () => {
    h.parentCount = 0;
    const { rerender } = renderHome();
    h.parentState.isError = true;
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <AdminHome />
        </I18nextProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText(adminHome.loadError)).toBeTruthy();
    expect(screen.getByText(adminHome.countsLoadError)).toBeTruthy();
    expect(screen.queryByText(adminHome.allClear)).toBeNull();
  });

  it("shows no certificates card from the server queue count before the list has answered", () => {
    h.queue.pending_certificates = 4;
    h.certState.isLoading = true;
    renderHome();
    expect(
      screen.queryByRole("link", { name: new RegExp(adminHome.queue.pending_certificates) }),
    ).toBeNull();
  });

  it("does not show rest clear when a supplementary count failed but a card is open", () => {
    h.queue.provider_incidents = 1;
    h.parentState.isError = true;
    renderHome();
    expect(
      screen.getByRole("link", { name: new RegExp(adminHome.queue.provider_incidents) }),
    ).toBeTruthy();
    expect(screen.getByText(adminHome.loadError)).toBeTruthy();
    expect(screen.queryByText(/Everything else is clear/)).toBeNull();
  });
});
