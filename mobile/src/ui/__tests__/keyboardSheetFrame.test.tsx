// @vitest-environment jsdom
import { createElement, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const insets = { top: 44, bottom: 34, left: 0, right: 0 };
const captured = vi.hoisted(() => ({
  backdrop: null as CSSProperties | null,
  sheet: null as CSSProperties | null,
  scroll: null as CSSProperties | null,
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => insets,
}));
vi.mock("lucide-react-native", () => ({ X: () => null }));
vi.mock("@/ui/SheetKeyboardView", () => ({
  SheetKeyboardView: ({ children }: { children?: unknown }) =>
    createElement("div", { "data-testid": "sheet-keyboard" }, children),
}));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: unknown }) => createElement("span", null, children),
}));
vi.mock("@/ui/theme", () => ({
  colors: { surface: "#fff", foreground: "#000" },
  radius: { sheet: 16 },
  shadow: { sheet: {} },
  space: { sm: 8, md: 12, lg: 16, xl: 24 },
}));
vi.mock("react-native", () => {
  const flat = (style: CSSProperties | CSSProperties[] | undefined) =>
    Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {});
  return {
    View: (p: {
      style?: CSSProperties;
      accessibilityViewIsModal?: boolean;
      children?: unknown;
    }) => {
      if (p.accessibilityViewIsModal) captured.sheet = flat(p.style);
      return createElement("div", null, p.children);
    },
    Pressable: (p: {
      style?: CSSProperties | ((s: { pressed: boolean }) => CSSProperties);
      children?: unknown;
      onPress?: () => void;
    }) => {
      const style = typeof p.style === "function" ? p.style({ pressed: false }) : flat(p.style);
      if (style.flex === 1 && style.minHeight != null) captured.backdrop = style;
      return createElement("button", { type: "button", onClick: p.onPress }, p.children);
    },
    ScrollView: (p: { style?: CSSProperties; children?: unknown }) => {
      captured.scroll = flat(p.style);
      return createElement("div", null, p.children);
    },
  };
});

let host: HTMLDivElement;

beforeEach(() => {
  captured.backdrop = null;
  captured.sheet = null;
  captured.scroll = null;
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  host.remove();
});

it("reserves the top safe area and lets the sheet body shrink under the keyboard", async () => {
  const { KeyboardSheetFrame } = await import("../KeyboardSheetFrame");
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(KeyboardSheetFrame, {
        title: "Title",
        closeLabel: "Close",
        onClose: () => {},
        children: "body",
      }),
    ),
  );
  root.unmount();
  expect(captured.backdrop?.minHeight).toBe(insets.top + 8);
  expect(captured.sheet?.flexShrink).toBe(1);
  expect(captured.scroll?.flexShrink).toBe(1);
});
