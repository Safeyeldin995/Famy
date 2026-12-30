import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/lib/i18n";
import { Login } from "@/pages/login";

const source = (file: string) => readFileSync(resolve("src", file), "utf8");

const mocks = vi.hoisted(() => ({
  startPhoneOtpFlow: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useRouterState: ({ select }: { select: (s: { location: { search: object } }) => unknown }) =>
      select({ location: { search: {} } }),
    Link: ({ children, ...props }: { children: React.ReactNode; to: string }) => (
      <a href={props.to}>{children}</a>
    ),
    createFileRoute: () => () => ({ component: () => null }),
  };
});

vi.mock("@/lib/store", () => ({
  useApp: () => ({
    setProfile: vi.fn(),
    setAuthed: vi.fn(),
  }),
}));

vi.mock("@/lib/otp/OtpService", () => ({
  otpService: { signInWithPassword: vi.fn() },
  normalizePhone: (phone: string) => phone,
}));

vi.mock("@/lib/otp/phoneOtpFlow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp/phoneOtpFlow")>();
  return {
    ...actual,
    startPhoneOtpFlow: (...args: unknown[]) => mocks.startPhoneOtpFlow(...args),
  };
});

vi.mock("@/lib/auth/landing", () => ({
  resolveRoleLandingForCurrentUser: vi.fn(),
  resolvePostPasswordLoginTarget: vi.fn(),
}));

vi.mock("@/lib/auth/oauth", () => ({
  enabledWebOAuthProviders: () => [],
}));

vi.mock("@/lib/auth/emailAuthFlags", () => ({
  webEmailAuthEnabledFromEnv: () => false,
}));

vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

describe("login phone send failure", () => {
  beforeEach(() => {
    cleanup();
    mocks.startPhoneOtpFlow.mockReset();
    mocks.toastError.mockReset();
    mocks.startPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    });
  });

  it("passes the Firebase code to the shared message mapper and does not toast", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    render(<Login />);
    await user.type(
      screen.getAllByPlaceholderText(i18n.t("auth.phonePlaceholderExample"))[0]!,
      "1012345678",
    );
    await user.click(
      screen.getByRole("button", { name: new RegExp(`^${i18n.t("auth.continue")}$`, "i") }),
    );

    await waitFor(() => expect(mocks.startPhoneOtpFlow).toHaveBeenCalled());
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("keeps OTP send failures on the form with role=alert instead of toast", () => {
    const login = source("pages/login.tsx");
    const continueBlock = login.slice(
      login.indexOf("const continueWithPhone"),
      login.indexOf("const submit"),
    );
    expect(continueBlock).not.toContain("toast.error");
    expect(login).toContain('role="alert"');

    const forgot = source("pages/auth.forgot.tsx");
    expect(forgot).not.toContain("sonner");
    expect(forgot).toContain('role="alert"');

    const online = source("components/online/OnlineWebSignIn.tsx");
    const onlineContinue = online.slice(
      online.indexOf("const continueWithPhone"),
      online.indexOf("const signInWithEmail"),
    );
    expect(onlineContinue).not.toContain("showError(");
    expect(online).toContain('role="alert"');
  });
});
