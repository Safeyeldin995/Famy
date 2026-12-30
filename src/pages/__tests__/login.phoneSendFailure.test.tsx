import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/lib/i18n";
import { Login } from "@/pages/login";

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
  useApp: () => ({ setProfile: vi.fn(), setAuthed: vi.fn() }),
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

vi.mock("@/lib/auth/oauth", () => ({ enabledWebOAuthProviders: () => [] }));
vi.mock("@/lib/auth/emailAuthFlags", () => ({ webEmailAuthEnabledFromEnv: () => false }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

describe("login phone send failure (smoke)", () => {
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

  const submitValidPhone = async () => {
    const user = userEvent.setup();
    render(<Login />);
    const input = screen.getAllByPlaceholderText(i18n.t("auth.phonePlaceholderExample"))[0]!;
    await user.click(input);
    await user.paste("1012345678");
    await user.click(
      screen.getByRole("button", { name: new RegExp(`^${i18n.t("auth.continue")}$`, "i") }),
    );
    await waitFor(() => expect(mocks.startPhoneOtpFlow).toHaveBeenCalled());
    return user;
  };

  it("shows one in-form alert for Firebase -39 without a toast, including on repeat", async () => {
    await i18n.changeLanguage("en");
    const refused = i18n.t("auth.firebaseSendNumberRefused");
    await submitValidPhone();
    await waitFor(() => {
      expect(screen.getAllByTestId("auth-phone-send-error")).toHaveLength(1);
      expect(screen.getByTestId("auth-phone-send-error").textContent).toBe(refused);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    });
    expect(mocks.toastError).not.toHaveBeenCalled();

    await screen
      .getByRole("button", { name: new RegExp(`^${i18n.t("auth.continue")}$`, "i") })
      .click();
    await waitFor(() => expect(mocks.startPhoneOtpFlow).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId("auth-phone-send-error")).toHaveLength(1);
    expect(screen.getByTestId("auth-phone-send-error").textContent).toBe(refused);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });
});
