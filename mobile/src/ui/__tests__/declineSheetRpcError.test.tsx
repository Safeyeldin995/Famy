// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host =
  (tag: string) =>
  ({ children }: { children?: ReactNode }) =>
    createElement(tag, null, children);

vi.mock("react-native", () => ({
  Modal: ({ visible, children }: { visible: boolean; children?: ReactNode }) =>
    visible ? createElement("div", { "data-testid": "modal" }, children) : null,
  View: host("div"),
  ScrollView: host("div"),
  Pressable: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, children),
  TextInput: () => createElement("input"),
  ActivityIndicator: () => null,
  StyleSheet: { create: <T,>(s: T) => s },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "ar" } }),
}));
vi.mock("@/ui/Button", () => ({
  Button: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress?: () => void;
    disabled?: boolean;
  }) => createElement("button", { type: "button", disabled, onClick: onPress }, label),
}));
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/KeyboardSheetFrame", () => ({
  KeyboardSheetFrame: ({ children, footer }: { children?: ReactNode; footer?: ReactNode }) =>
    createElement("div", null, children, footer),
}));
vi.mock("@/ui/theme", () => ({
  colors: {},
  fonts: { ar: { bold: "a" }, en: { bold: "e" } },
  radius: {},
  space: {},
  shadow: {},
}));
vi.mock("../a11y", () => ({ bodyTextInputProps: () => ({}) }));
vi.mock("@/lib/provider/cancellation", () => ({
  useCancellationReasons: () => ({
    isLoading: false,
    isError: false,
    data: [
      {
        id: "reason-1",
        name_en: "Emergency",
        name_ar: "طوارئ",
        requires_note: false,
      },
    ],
    refetch: vi.fn(),
  }),
  useCancelBooking: () =>
    useMutation({
      mutationFn: async () => {
        throw { message: "ONLINE_LESSON_MODIFICATION_CLOSED: started" };
      },
    }),
}));

let root: ReturnType<typeof createRoot>;
let el: HTMLElement;

beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});

afterEach(() => {
  root.unmount();
  el.remove();
});

describe("DeclineSheet cancel errors", () => {
  it("shows the shared Arabic cancel copy key when the server refuses", async () => {
    const { DeclineSheet } = await import("../provider/DeclineSheet");
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    flushSync(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: qc },
          createElement(DeclineSheet, {
            bookingId: "b1",
            visible: true,
            onClose: () => {},
            title: "decline",
          }),
        ),
      ),
    );
    const reasonBtn = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("طوارئ"));
    expect(reasonBtn).toBeTruthy();
    flushSync(() => reasonBtn!.click());
    const confirm = [...el.querySelectorAll("button")].find((b) => b.textContent === "pro.booking.confirm");
    expect(confirm).toBeTruthy();
    flushSync(() => confirm!.click());
    await vi.waitFor(() => {
      expect(el.textContent).toContain("common.rpcErrors.onlineLessonModificationClosed");
    });
  });
});