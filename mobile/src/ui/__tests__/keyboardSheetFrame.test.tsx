// @vitest-environment jsdom
import { createElement, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const insets = { top: 44, bottom: 34 };
const captured = vi.hoisted(() => ({
  root: null as CSSProperties | null,
  sheet: null as CSSProperties | null,
  scroll: null as CSSProperties | null,
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => insets,
}));
vi.mock("lucide-react-native", () => ({ X: () => null }));
vi.mock("@/ui/SheetKeyboardView", () => ({
  SheetKeyboardView: ({ style, children }: { style?: CSSProperties; children?: unknown }) => {
    captured.root = Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {});
    return createElement("div", { "data-testid": "sheet-keyboard" }, children);
  },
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
    Pressable: (p: { children?: unknown; onPress?: () => void }) =>
      createElement("button", { type: "button", onClick: p.onPress }, p.children),
    ScrollView: (p: { style?: CSSProperties }) => {
      captured.scroll = flat(p.style);
      return createElement("div", null);
    },
    Keyboard: { addListener: () => ({ remove: () => {} }) },
  };
});

let host: HTMLDivElement;

beforeEach(() => {
  captured.root = null;
  captured.sheet = null;
  captured.scroll = null;
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  host.remove();
});

it("dims the full keyboard container and lets the sheet body shrink", async () => {
  const { KeyboardSheetFrame } = await import("../KeyboardSheetFrame");
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(KeyboardSheetFrame, {
        title: "Title",
        closeLabel: "Close",
        onClose: () => {},
        backdropColor: "rgba(0,0,0,0.35)",
        children: "body",
      }),
    ),
  );
  root.unmount();
  expect(captured.root?.backgroundColor).toBe("rgba(0,0,0,0.35)");
  expect(captured.sheet?.flexShrink).toBe(1);
  expect(captured.scroll?.flexShrink).toBe(1);
});
