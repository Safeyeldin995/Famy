// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const providerQuery = vi.hoisted(() => ({
  data: {
    id: "prov-1",
    vacation_mode: false,
  } as Record<string, unknown> | null,
  isLoading: false,
  isError: false,
  isPending: false,
  refetch: vi.fn(),
}));

const emptyQuery = vi.hoisted(() => ({
  data: [],
  isLoading: false,
  isError: false,
  isPending: false,
  refetch: vi.fn(),
}));

vi.mock("expo-router", () => ({
  usePreventRemove: () => {},
}));

vi.mock("@shared/provider/setupHelpers", () => ({
  editableWorkingRules: () => [],
  hasSharedWorkingHours: () => true,
}));

vi.mock("@/lib/provider/scheduleRuleLabel", () => ({
  scheduleRuleLabel: (value: number) => String(value),
}));

vi.mock("react-native", async () => {
  const flattenStyle = (style: unknown) => {
    if (!style) return undefined;
    if (Array.isArray(style)) return Object.assign({}, ...style.filter(Boolean));
    return style;
  };
  const host =
    (tag: string) =>
    ({
      children,
      accessibilityState,
      onPress,
      style,
      ...rest
    }: {
      children?: ReactNode;
      accessibilityState?: { selected?: boolean };
      onPress?: () => void;
      style?: unknown;
    }) =>
      createElement(
        tag,
        {
          ...rest,
          style: flattenStyle(style),
          onClick: onPress,
          "data-selected": accessibilityState?.selected ? "true" : "false",
        },
        children,
      );
  return {
    View: host("div"),
    ScrollView: host("div"),
    Pressable: host("button"),
    StyleSheet: { create: <T,>(s: T) => s },
  };
});

vi.mock("lucide-react-native", () => ({ Trash2: () => null }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en" } }),
}));

vi.mock("@/ui/Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
}));
vi.mock("@/ui/Button", () => ({
  Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
}));
vi.mock("@/ui/theme", () => ({
  colors: { surface2: "#eee", brandTint: "#efe", border: "#ccc", muted: "#999" },
  radius: { pill: 999 },
  space: { sm: 8, md: 12, xs: 4, lg: 16 },
  selectionControl: { selected: { backgroundColor: "#def" } },
}));
vi.mock("@/ui/provider/cards", () => ({ proCard: { card: { padding: 8 } } }));
vi.mock("@/ui/provider/ProviderHeader", () => ({ ProviderHeader: () => null }));
vi.mock("@/ui/provider/WeeklyHoursEditor", () => ({ WeeklyHoursEditor: () => null }));
vi.mock("@/ui/provider/ScheduleWeekPreview", () => ({ ScheduleWeekPreview: () => null }));
vi.mock("@/ui/provider/ScheduleDateSheet", () => ({ ScheduleDateSheet: () => null }));
vi.mock("@/ui/ConfirmSheet", () => ({ ConfirmSheet: () => null }));
vi.mock("@/ui/Page", () => ({
  Page: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  QueryState: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  ActionError: () => null,
}));

const scheduleRulesHook = vi.hoisted(() => ({
  rules: null as { min_notice_hours: number; buffer_minutes: number } | null,
  rulesBusy: true,
  showRulesError: false,
  refetchProvider: vi.fn(),
}));

vi.mock("@/lib/provider/useScheduleBookingRules", () => ({
  useScheduleBookingRules: () => ({
    rules: scheduleRulesHook.rules,
    rulesBusy: scheduleRulesHook.rulesBusy,
    persistRules: vi.fn(),
    showRulesError: scheduleRulesHook.showRulesError,
    refetchProvider: scheduleRulesHook.refetchProvider,
  }),
}));

vi.mock("@/lib/provider/queries", () => ({
  useMyProvider: () => providerQuery,
  useProviderAvailability: () => emptyQuery,
  useReplaceAvailability: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useUpdateProvider: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useProviderVacations: () => emptyQuery,
  useAddVacation: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteVacation: () => ({ mutate: vi.fn(), isPending: false }),
  useProviderExceptions: () => emptyQuery,
  useAddException: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteException: () => ({ mutate: vi.fn(), isPending: false }),
  useProviderBookings: () => emptyQuery,
}));

describe("ProviderSchedule booking rules UI", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    scheduleRulesHook.rules = null;
    scheduleRulesHook.rulesBusy = true;
    scheduleRulesHook.showRulesError = false;
    providerQuery.data = {
      id: "prov-1",
      vacation_mode: false,
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    };
    providerQuery.isLoading = false;
    providerQuery.isError = false;
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });

  afterEach(() => {
    root.unmount();
    host.remove();
  });

  async function renderSchedule() {
    const { default: ProviderSchedule } = await import("@/app/(provider)/schedule");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        createElement(QueryClientProvider, { client: qc }, createElement(ProviderSchedule)),
      );
    });
  }

  it("selects no notice/buffer chip while booking rules are still loading", async () => {
    await renderSchedule();
    const chips = host.querySelectorAll("button[data-selected]");
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      expect(chip.getAttribute("data-selected")).toBe("false");
    }
  });

  it("shows load failure copy and retry when rules cannot be loaded", async () => {
    scheduleRulesHook.showRulesError = true;
    await renderSchedule();
    expect(host.textContent).toContain("pro.common.loadFailed");
    expect(host.textContent).toContain("common.retry");
  });
});