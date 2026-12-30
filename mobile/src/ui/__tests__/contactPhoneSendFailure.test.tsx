// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";

const i18n = createInstance();
await i18n.init({
  lng: "en",
  resources: { en: { translation: en }, ar: { translation: ar } },
});

const startContactPhoneVerification = vi.fn();

vi.mock("@/lib/supabase", () => ({
  appConfig: { webOrigin: "https://example.com" },
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));

vi.mock("@/lib/auth/contactPhoneVerify", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/contactPhoneVerify")>();
  return {
    ...actual,
    startContactPhoneVerification: (...args: unknown[]) => startContactPhoneVerification(...args),
    confirmContactPhoneCode: vi.fn(),
    submitContactPhoneProof: vi.fn(),
  };
});

vi.mock("@/lib/auth/firebasePhone", () => ({
  subscribeNativeFirebasePhoneAutoVerify: () => () => {},
}));

vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));

vi.mock("@/ui/auth/AuthFields", () => ({
  AuthLabeledField: ({ children }: { children?: unknown }) => createElement("div", null, children),
  AuthPhoneField: ({
    value,
    onChangeText,
    testID,
  }: {
    value: string;
    onChangeText: (v: string) => void;
    testID?: string;
  }) =>
    createElement("input", {
      "data-testid": testID,
      value,
      onChange: (e: { target: { value: string } }) => onChangeText(e.target.value),
    }),
}));

vi.mock("@/ui/Button", () => ({
  Button: ({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) =>
    createElement("button", { type: "button", "data-testid": testID, onClick: onPress }, label),
}));

vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: unknown }) => createElement("span", null, children),
}));

vi.mock("@/ui/ErrorBanner", () => ({
  ErrorBanner: ({ children }: { children?: unknown }) =>
    createElement("div", { role: "alert", "data-testid": "contact-phone-error" }, children),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => (key === "phoneVerify.sendCode" ? "Send code" : i18n.t(key)),
  }),
}));

let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  startContactPhoneVerification.mockReset();
});

it("shows one alert with Firebase -39 copy and no duplicate on a second send", async () => {
  await i18n.changeLanguage("en");
  const refused = i18n.t("auth.firebaseSendNumberRefused");
  startContactPhoneVerification
    .mockResolvedValueOnce({
      ok: false,
      error: "send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    })
    .mockResolvedValueOnce({
      ok: false,
      error: "send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    });

  const { ContactPhoneVerify } = await import("../auth/ContactPhoneVerify");
  host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(ContactPhoneVerify, {
        initialPhone: "1012345678",
        onVerified: async () => {},
      }),
    ),
  );

  host.querySelector<HTMLButtonElement>('[data-testid="contact-phone-send"]')?.click();
  await vi.waitFor(() => {
    expect(startContactPhoneVerification).toHaveBeenCalled();
    expect(host.textContent).toContain(refused.slice(0, 20));
    expect(host.querySelectorAll('[role="alert"]').length).toBe(1);
  });

  host.querySelector<HTMLButtonElement>('[data-testid="contact-phone-send"]')?.click();
  await vi.waitFor(() => {
    expect(startContactPhoneVerification).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll('[role="alert"]').length).toBe(1);
    expect(host.textContent).toContain(refused.slice(0, 20));
  });

  root.unmount();
});
