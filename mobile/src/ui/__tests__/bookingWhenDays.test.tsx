// @vitest-environment jsdom
/** Same rule as the website: a day opens only once its free times are known. */
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type HostProps = {
  children?: ReactNode;
  accessibilityState?: { disabled?: boolean; busy?: boolean };
  disabled?: boolean;
  onPress?: () => void;
};
const start = new Date("2030-01-01T10:00:00Z");
const free = [{ start, end: new Date(+start + 3_600_000), label: "10:00" }];
const onDateChange = vi.fn();
let slotWindow: {
  data?: { rules: unknown[] };
  isSuccess: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => void;
};
const box = ({ children }: HostProps) => createElement("div", null, children);
vi.mock("react-native", () => ({
  View: box,
  ScrollView: ({ children }: HostProps) => createElement("div", { id: "days" }, children),
  Pressable: (p: HostProps) =>
    createElement(
      "button",
      { disabled: p.disabled, "aria-busy": !!p.accessibilityState?.busy, onClick: p.onPress },
      p.children,
    ),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("lucide-react-native", () => ({ Clock: () => null }));
vi.mock("../Text", () => ({ Text: box }));
vi.mock("../Page", () => ({ QueryState: box }));
vi.mock("../theme", () => ({
  colors: {},
  radius: {},
  space: {},
  selectionControl: { selected: {}, unselected: {} },
}));
vi.mock("@shared/pricing/servicePackages", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/pricing/servicePackages")>();
  return actual;
});

let root: Root;
let el: HTMLElement;
beforeEach(() => {
  onDateChange.mockClear();
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(() => {
  root.unmount();
  el.remove();
});
async function draw(next: typeof slotWindow) {
  slotWindow = next;
  const { CustomerBookingWhen } = await import("../customer/BookingWhen");
  flushSync(() =>
    root.render(
      createElement(CustomerBookingWhen, {
        providerId: "p",
        serviceId: "s",
        addressId: "",
        service: { fixed_start_time: null } as never,
        durationMinutes: 60,
        maxAdvanceDays: 5,
        cairoTime: false,
        locale: "en",
        date: new Date(),
        selected: null,
        slots: [],
        loading: false,
        error: false,
        onRetry: () => {},
        onDateChange,
        onTimeChange: () => {},
        schedulePage: 0,
        onSchedulePageChange: () => {},
        slotWindow,
        slotLoadOpts: { cairoTime: false },
      }),
    ),
  );
  return el.querySelectorAll<HTMLButtonElement>("#days button")[2]!;
}

it("a day cannot be picked until its times are loaded", async () => {
  const loading = await draw({
    isSuccess: false,
    isError: false,
    isFetching: true,
    refetch: () => {},
  });
  expect(loading.disabled).toBe(true);
  expect(loading.getAttribute("aria-busy")).toBe("true");
  loading.click();
  expect(onDateChange).not.toHaveBeenCalled();
  const ready = await draw({
    data: {
      provider: {
        vacation_mode: false,
        min_notice_hours: 0,
        max_advance_days: 30,
        buffer_minutes: 0,
      },
      rules: Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        start_time: "09:00",
        end_time: "18:00",
      })),
      vacations: [],
      exceptions: [],
      booked: [],
      expiryValue: null,
    },
    isSuccess: true,
    isError: false,
    isFetching: false,
    refetch: () => {},
  });
  ready.click();
  expect(onDateChange).toHaveBeenCalledTimes(1);
});

it("a known day off stays off during a refresh; a failed day opens for a retry", async () => {
  const off = await draw({
    data: {
      provider: {
        vacation_mode: false,
        min_notice_hours: 0,
        max_advance_days: 30,
        buffer_minutes: 0,
      },
      rules: [],
      vacations: [],
      exceptions: [],
      booked: [],
      expiryValue: null,
    },
    isSuccess: true,
    isError: false,
    isFetching: true,
    refetch: () => {},
  });
  expect(off.disabled).toBe(true);
  const stale = await draw({
    data: {
      provider: {
        vacation_mode: false,
        min_notice_hours: 0,
        max_advance_days: 30,
        buffer_minutes: 0,
      },
      rules: [],
      vacations: [],
      exceptions: [],
      booked: [],
      expiryValue: null,
    },
    isSuccess: false,
    isError: true,
    isFetching: false,
    refetch: () => {},
  });
  expect(stale.disabled, "after a failed refresh").toBe(true);
  const failed = await draw({ isSuccess: false, isError: true, isFetching: false, refetch: () => {} });
  expect(failed.disabled).toBe(false);
});