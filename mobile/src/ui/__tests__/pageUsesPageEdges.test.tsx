// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";

const safeAreaEdges = vi.hoisted(() => ({ value: [] as string[] }));

vi.mock("../pageEdges", () => ({
  pageEdges: () => ["top"],
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ edges: e, children }: { edges?: string[]; children?: unknown }) => {
    safeAreaEdges.value = e ?? [];
    return createElement("div", { "data-testid": "safe-area" }, children);
  },
  useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }),
}));
vi.mock("react-native", () => ({
  View: ({ children }: { children?: unknown }) => createElement("div", null, children),
  Text: ({ children }: { children?: unknown }) => createElement("span", null, children),
  Pressable: () => null,
  RefreshControl: () => null,
  StyleSheet: { create: <T,>(s: T) => s },
  TextInput: () => null,
  useWindowDimensions: () => ({ fontScale: 1 }),
}));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: unknown }) => createElement("span", null, children),
}));
vi.mock("@/ui/Button", () => ({
  Button: () => null,
}));
vi.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: { back: vi.fn() },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en" } }),
}));
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardAwareScrollView: ({ children }: { children?: unknown }) =>
    createElement("div", null, children),
  KeyboardStickyView: ({ children }: { children?: unknown }) =>
    createElement("div", null, children),
}));
vi.mock("lucide-react-native", () => ({
  Check: () => null,
  Inbox: () => null,
  CircleAlert: () => null,
}));
vi.mock("@shared/query/readPolicy", () => ({ isOffline: () => false, readFailed: () => false }));
vi.mock("./Skeleton", () => ({ DetailSkeleton: () => null, ListSkeleton: () => null }));

let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
});

it("passes pageEdges into SafeAreaView", async () => {
  const { Page } = await import("../Page");
  host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Page, { title: "Test", tab: true, children: "body" })));
  expect(safeAreaEdges.value).toEqual(["top"]);
  root.unmount();
});
