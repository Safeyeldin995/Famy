// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProviderPriceStepper } from "../ProviderPriceStepper";

function box({
  children,
  style,
  accessibilityLabel,
  accessible,
}: {
  children?: ReactNode;
  style?: Record<string, string>;
  accessibilityLabel?: string;
  accessible?: boolean;
}) {
  return createElement(
    "div",
    { style, "aria-label": accessible !== false ? accessibilityLabel : undefined },
    children,
  );
}
function pressable({
  children,
  accessibilityLabel,
  onPress,
}: {
  children?: ReactNode;
  accessibilityLabel?: string;
  onPress?: () => void;
}) {
  return createElement(
    "button",
    { "aria-label": accessibilityLabel, onClick: onPress },
    children,
  );
}
function text({ children }: { children?: ReactNode }) {
  return createElement("span", null, children);
}

vi.mock("react-native", () => ({ Pressable: pressable, View: box }));
vi.mock("@/ui/Text", () => ({ Text: text }));
vi.mock("lucide-react-native", () => ({ Minus: () => null, Plus: () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { price?: string; unit?: string }) => {
      if (key === "pricePicker.chooseWithUnit") return `Choose ${opts?.price} ${opts?.unit}`;
      return key;
    },
    i18n: { language: "ar" },
  }),
}));
vi.mock("@/lib/presentation", () => ({
  money: (value: number) => String(value),
}));

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

it.each([
  ["ar", "ساعة", "الحصة"],
  ["en", "hour", "session"],
] as const)(
  "renders the hourly babysitting unit on the mobile apply stepper (%s)",
  async (language, needle, avoid) => {
    const pack =
      language === "ar"
        ? (await import("@shared/i18n/locales/ar")).default
        : (await import("@shared/i18n/locales/en")).default;
    const unitLabel = String((pack as { pricePicker: { hourUnit: string } }).pricePicker.hourUnit);
    await act(async () => {
      root.render(
        createElement(ProviderPriceStepper, {
          min: 100,
          max: 500,
          value: 150,
          unitLabel,
          onChange: () => {},
        }),
      );
    });
    expect(host.textContent?.toLowerCase()).toContain(needle);
    expect(host.textContent ?? "").not.toContain(avoid);
  },
);

it("shows the unit label and exposes it on the price picker button", () => {
  act(() => {
    root.render(
      createElement(ProviderPriceStepper, {
        min: 100,
        max: 200,
        value: 150,
        unitLabel: "ج.م / ساعة",
        onChange: () => {},
      }),
    );
  });
  expect(host.querySelector('[aria-label="pricePicker.decrease"]')).toBeTruthy();
  expect(host.textContent ?? "").toContain("150");
  expect(host.textContent ?? "").toContain("ساعة");
});