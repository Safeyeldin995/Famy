// @vitest-environment jsdom
import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const insets = { top: 44, bottom: 34 };
const keyboard = vi.hoisted(() => ({
  show: null as (() => void) | null,
  hide: null as (() => void) | null,
  subs: [] as Array<{ remove: ReturnType<typeof vi.fn> }>,
}));
const scrollToEnd = vi.hoisted(() => vi.fn());

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => insets,
}));
vi.mock("lucide-react-native", () => ({ X: () => null }));
vi.mock("@/ui/SheetKeyboardView", () => ({
  SheetKeyboardView: ({ children }: { children?: ReactNode }) =>
    createElement("div", null, children),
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
  const ScrollView = forwardRef(
    (
      { children, onContentSizeChange }: { children?: ReactNode; onContentSizeChange?: () => void },
      ref,
    ) => {
      useImperativeHandle(ref, () => ({ scrollToEnd }));
      useEffect(() => {
        onContentSizeChange?.();
      }, [children, onContentSizeChange]);
      return createElement("div", { "data-testid": "scroll" }, children);
    },
  );
  return {
    View: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
    Pressable: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) =>
      createElement("button", { type: "button", onClick: onPress }, children),
    ScrollView,
    Keyboard: {
      addListener: (event: string, cb: () => void) => {
        if (event === "keyboardDidShow") keyboard.show = cb;
        if (event === "keyboardDidHide") keyboard.hide = cb;
        const sub = { remove: vi.fn() };
        keyboard.subs.push(sub);
        return sub;
      },
    },
  };
});

let host: HTMLDivElement;
let KeyboardSheetFrame: (typeof import("../KeyboardSheetFrame"))["KeyboardSheetFrame"];

beforeEach(() => {
  keyboard.show = null;
  keyboard.hide = null;
  keyboard.subs = [];
  scrollToEnd.mockClear();
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  host.remove();
});

function GrowingBody({ grow }: { grow: boolean }) {
  const [lines, setLines] = useState(1);
  useEffect(() => {
    if (grow && lines === 1) setLines(4);
  }, [grow, lines]);
  return createElement("span", null, "x".repeat(lines * 40));
}

async function mountFrame(body: ReactNode) {
  ({ KeyboardSheetFrame } = await import("../KeyboardSheetFrame"));
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(KeyboardSheetFrame, {
        title: "Title",
        closeLabel: "Close",
        onClose: () => {},
        children: body,
      }),
    ),
  );
  return root;
}

describe("KeyboardSheetFrame scroll", () => {
  it("scrolls the body to the end when the keyboard opens", async () => {
    await mountFrame("field");
    scrollToEnd.mockClear();
    keyboard.show?.();
    expect(scrollToEnd).toHaveBeenCalled();
  });

  it("scrolls again when content grows while the keyboard is open", async () => {
    const root = await mountFrame(createElement(GrowingBody, { grow: false }));
    keyboard.show?.();
    scrollToEnd.mockClear();
    flushSync(() =>
      root.render(
        createElement(KeyboardSheetFrame, {
          title: "Title",
          closeLabel: "Close",
          onClose: () => {},
          children: createElement(GrowingBody, { grow: true }),
        }),
      ),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(scrollToEnd).toHaveBeenCalled();
  });

  it("does not scroll when content grows while the keyboard is closed", async () => {
    const root = await mountFrame(createElement(GrowingBody, { grow: false }));
    scrollToEnd.mockClear();
    flushSync(() =>
      root.render(
        createElement(KeyboardSheetFrame, {
          title: "Title",
          closeLabel: "Close",
          onClose: () => {},
          children: createElement(GrowingBody, { grow: true }),
        }),
      ),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("removes keyboard listeners on unmount", async () => {
    const root = await mountFrame("field");
    const subs = [...keyboard.subs];
    expect(subs).toHaveLength(2);
    root.unmount();
    for (const sub of subs) expect(sub.remove).toHaveBeenCalled();
  });
});
