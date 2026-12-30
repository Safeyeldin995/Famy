import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/lib/i18n";
import { OnlineWebSignIn } from "@/components/online/OnlineWebSignIn";

const mocks = vi.hoisted(() => ({
  startPhoneOtpFlow: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, ...props }: { children: React.ReactNode; to: string }) => (
    <a href={props.to}>{children}</a>
  ),
  createFileRoute: () => () => ({ component: () => null }),
}));

vi.mock("@/lib/web/useOnlineWebAuthRedirect", () => ({
  useOnlineWebAuthRedirect: () => {},
}));

vi.mock("@/lib/store", () => ({
  useApp: () => ({ setProfile: vi.fn(), setAuthed: vi.fn() }),
}));

vi.mock("@/lib/otp/OtpService", () => ({
  otpService: { signInWithPassword: vi.fn() },
}));

vi.mock("@/lib/otp/phoneOtpFlow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp/phoneOtpFlow")>();
  return {
    ...actual,
    startPhoneOtpFlow: (...args: unknown[]) => mocks.startPhoneOtpFlow(...args),
  };
});

vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

describe("OnlineWebSignIn phone send failure", () => {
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

  it("shows one in-form alert for Firebase -39 without a toast, including on repeat", async () => {
    await i18n.changeLanguage("en");
    const refused = i18n.t("auth.firebaseSendNumberRefused");
    const user = userEvent.setup();
    render(<OnlineWebSignIn returnTo="/online/lessons" initialMethod="phone" />);
    const input = screen.getByLabelText(i18n.t("auth.phoneNumber"));
    await user.click(input);
    await user.paste("1012345678");
    await user.click(
      screen.getByRole("button", { name: new RegExp(`^${i18n.t("auth.continue")}$`, "i") }),
    );

    await waitFor(() => {
      expect(screen.getAllByTestId("auth-phone-send-error")).toHaveLength(1);
      expect(screen.getByTestId("auth-phone-send-error").textContent).toBe(refused);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    });
    expect(mocks.toastError).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: new RegExp(`^${i18n.t("auth.continue")}$`, "i") }),
    );
    await waitFor(() => expect(mocks.startPhoneOtpFlow).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId("auth-phone-send-error")).toHaveLength(1);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });
});
