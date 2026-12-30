// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const slotFixture = vi.hoisted(() => {
  const start = new Date("2030-01-01T10:00:00.000Z");
  return [{ start, end: new Date(+start + 3_600_000), label: "10:00" }];
});

type HostProps = {
  children?: unknown;
  disabled?: boolean;
  onPress?: () => void;
};
const box = ({ children }: HostProps) => createElement("div", null, children);
vi.mock("react-native", () => ({
  View: box,
  ScrollView: box,
  Pressable: (p: HostProps) =>
    createElement("button", { disabled: p.disabled, onClick: p.onPress }, p.children),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("lucide-react-native", () => ({ Clock: () => null }));
vi.mock("@/lib/bookingQueries", () => ({
  useAvailableSlots: () => ({
    isSuccess: true,
    isFetching: false,
    data: slotFixture,
    isError: false,
  }),
}));
vi.mock("../Text", () => ({ Text: box }));
vi.mock("../Page", () => ({ QueryState: box }));
vi.mock("../theme", () => ({
  colors: {},
  radius: {},
  space: {},
  selectionControl: { selected: {}, unselected: {} },
}));

const start = new Date("2030-01-01T10:00:00.000Z");
const slots = slotFixture;
const onTimeChange = vi.fn();
const refusedAt = 8_000;
let root: Root;
let el: HTMLElement;

beforeEach(() => {
  onTimeChange.mockClear();
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(() => {
  root.unmount();
  el.remove();
});

async function draw(
  refusedSlots: { start: Date; end: Date; refusedAt?: number }[],
  slotsDataUpdatedAt = 0,
) {
  const { CustomerBookingWhen } = await import("../customer/BookingWhen");
  flushSync(() =>
    root.render(
      createElement(CustomerBookingWhen, {
        providerId: "p",
        serviceId: "s",
        addressId: "",
        service: {} as never,
        durationMinutes: 60,
        maxAdvanceDays: 14,
        cairoTime: false,
        locale: "en",
        date: start,
        selected: null,
        slots,
        loading: false,
        error: false,
        onRetry: () => {},
        onDateChange: () => {},
        onTimeChange,
        refusedSlots: refusedSlots.map((row) => ({
          ...row,
          refusedAt: row.refusedAt ?? refusedAt,
        })),
        slotsDataUpdatedAt,
      }),
    ),
  );
}

function timeChip() {
  return [...el.querySelectorAll<HTMLButtonElement>("button")].at(-1);
}

it("disables a refused chip while slots data is older than the refusal", async () => {
  await draw([{ start, end: new Date(+start + 3_600_000) }], refusedAt - 1);
  expect(timeChip()?.disabled).toBe(true);
});

it("enables the chip after reload updates slots data past the refusal", async () => {
  await draw([{ start, end: new Date(+start + 3_600_000) }], refusedAt + 1);
  timeChip()?.click();
  expect(onTimeChange).toHaveBeenCalledTimes(1);
});
