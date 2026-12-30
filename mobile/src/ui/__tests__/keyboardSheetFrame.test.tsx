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
  backdrop: null as CSSProperties | null,
  pressables: [] as Array<{ onPress?: () => void }>,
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
      const style = flat(p.style);
      if (p.accessibilityViewIsModal) captured.sheet = style;
      if (style.minHeight === insets.top + 8) captured.backdrop = style;
      return createElement("div", null, p.children);
    },
    Pressable: (p: { children?: unknown; onPress?: () => void; accessibilityLabel?: string }) => {
      captured.pressables.push(p);
      return createElement(
        "button",
        {
          type: "button",
          "aria-label": p.accessibilityLabel,
          onClick: p.onPress,
        },
        p.children,
      );
    },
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
  captured.backdrop = null;
  captured.pressables = [];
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

it("reserves the top inset above the sheet", async () => {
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
});

it("does not close from the dimmed area when backdrop press is off", async () => {
  const onClose = vi.fn();
  const { KeyboardSheetFrame } = await import("../KeyboardSheetFrame");
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(KeyboardSheetFrame, {
        title: "Title",
        closeLabel: "Close",
        onClose,
        closeOnBackdropPress: false,
        children: "body",
      }),
    ),
  );
  expect(captured.pressables).toHaveLength(1);
  captured.pressables[0]?.onPress?.();
  expect(onClose).toHaveBeenCalledTimes(1);
  root.unmount();
});
