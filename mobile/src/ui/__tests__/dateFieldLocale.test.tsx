// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";

const locale = vi.hoisted(() => ({ value: "" }));

vi.mock("@react-native-community/datetimepicker", () => ({
  default: (p: { locale?: string }) => {
    locale.value = p.locale ?? "";
    return null;
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: { language: "ar" } }),
}));
vi.mock("../Button", () => ({
  Button: ({ onPress, label }: { onPress?: () => void; label: string }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
}));
vi.mock("../Text", () => ({
  Text: ({ children }: { children?: unknown }) => createElement("span", null, children),
}));
vi.mock("react-native", () => ({
  View: ({ children }: { children?: unknown }) => createElement("div", null, children),
}));

let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  locale.value = "";
});

it("passes the iOS Latin-digit Arabic locale into the native picker", async () => {
  const { DateField } = await import("../DateField");
  host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(DateField, {
        label: "تاريخ",
        value: "2030-01-15",
        onChange: () => {},
      }),
    ),
  );
  host.querySelector("button")?.click();
  flushSync(() => {});
  expect(locale.value).toBe("ar_EG@numbers=latn");
  root.unmount();
});
