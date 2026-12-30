// @vitest-environment jsdom
/**
 * Emulator run 46743075347: the provider app closed right after sign-in with «Maximum update
 * depth exceeded». Every pending request card on the provider home mounts a closed
 * DeclineSheet, and its effect reset the cancel mutation on every render, re-rendering itself
 * forever. A closed sheet must settle after a few renders.
 */
import { createElement, Fragment, Profiler, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const host =
  (tag: string) =>
  ({ children }: { children?: ReactNode }) =>
    createElement(tag, null, children);

vi.mock("react-native", () => ({
  Modal: ({ visible, children }: { visible: boolean; children?: ReactNode }) =>
    visible ? createElement(Fragment, null, children) : null,
  View: host("div"),
  ScrollView: host("div"),
  Pressable: host("button"),
  TextInput: () => createElement("input"),
  ActivityIndicator: () => null,
  StyleSheet: { create: <T,>(s: T) => s },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "ar" } }),
}));
vi.mock("@/ui/Button", () => ({ Button: () => null }));
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/KeyboardSheetFrame", () => ({ KeyboardSheetFrame: host("div") }));
vi.mock("@/ui/theme", () => ({
  colors: {},
  fonts: { ar: { bold: "a" }, en: { bold: "e" } },
  radius: {},
  space: {},
  shadow: {},
}));
vi.mock("../a11y", () => ({ bodyTextInputProps: () => ({}) }));
// Real react-query hooks: the loop came from the mutation result object, so keep it real.
vi.mock("@/lib/provider/cancellation", () => ({
  useCancellationReasons: () => useQuery({ queryKey: ["reasons"], queryFn: async () => [] }),
  useCancelBooking: () => useMutation({ mutationFn: async () => undefined }),
}));

describe("DeclineSheet", () => {
  it("settles while closed instead of re-rendering until React gives up", async () => {
    const { DeclineSheet } = await import("../provider/DeclineSheet");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let commits = 0;
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error ?? e.message);
      e.preventDefault();
    };
    window.addEventListener("error", onError);
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el, { onUncaughtError: (e) => void errors.push(e) });
    root.render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          Profiler,
          { id: "sheet", onRender: () => void (commits += 1) },
          createElement(DeclineSheet, {
            bookingId: "b1",
            visible: false,
            onClose: () => {},
            title: "x",
          }),
        ),
      ),
    );
    await new Promise((r) => setTimeout(r, 500));
    root.unmount();
    window.removeEventListener("error", onError);
    expect(errors.map(String)).toEqual([]);
    expect(commits).toBeLessThan(10);
  });
});
