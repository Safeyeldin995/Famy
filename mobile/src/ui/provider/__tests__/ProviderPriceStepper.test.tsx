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