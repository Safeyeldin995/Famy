// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";

const signIn = vi.fn();
vi.mock("@/ui/auth/OAuthBrandMarks", () => ({
  AppleMark: () => createElement("span", { "data-testid": "apple-mark" }),
}));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: unknown }) => createElement("span", null, children),
}));
vi.mock("@/ui/theme", () => ({ colors: { paymentMarkForeground: "#fff" } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => (key === "oauth.continueWithApple" ? "المتابعة بحساب Apple" : key),
  }),
}));
vi.mock("react-native", () => ({
  Pressable: ({
    children,
    onPress,
    testID,
  }: {
    children?: unknown;
    onPress?: () => void;
    testID?: string;
  }) =>
    createElement("button", { type: "button", "data-testid": testID, onClick: onPress }, children),
}));

let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  signIn.mockClear();
});

it("shows Arabic copy and calls native Apple sign-in on press", async () => {
  const { OAuthAppleSignInButton } = await import("../auth/OAuthAppleSignInButton");
  host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(OAuthAppleSignInButton, {
        disabled: false,
        loading: false,
        onPress: signIn,
        oauthBtnStyle: {},
        oauthAppleStyle: {},
        oauthPressedStyle: {},
        oauthDisabledStyle: {},
      }),
    ),
  );
  expect(host.textContent).toContain("المتابعة بحساب Apple");
  host.querySelector<HTMLButtonElement>('[data-testid="auth-apple"]')?.click();
  expect(signIn).toHaveBeenCalledTimes(1);
  root.unmount();
});
