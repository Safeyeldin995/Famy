import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/lib/i18n";
import { Forgot } from "@/pages/auth.forgot";

const mocks = vi.hoisted(() => ({
  startPhoneOtpFlow: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
      select({ location: { pathname: "/auth/forgot" } }),
    Link: ({ children, ...props }: { children: React.ReactNode; to: string }) => (
      <a href={props.to}>{children}</a>
    ),
    createFileRoute: () => () => ({ component: () => null }),
  };
});

vi.mock("@/lib/store", () => ({
  useApp: () => ({ setProfile: vi.fn() }),
}));

vi.mock("@/lib/otp/OtpService", () => ({
  otpService: {},
  normalizePhone: (phone: string) => `+20${phone.replace(/\D/g, "").slice(-10)}`,
}));

vi.mock("@/lib/otp/phoneOtpFlow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp/phoneOtpFlow")>();
  return {
    ...actual,
    startPhoneOtpFlow: (...args: unknown[]) => mocks.startPhoneOtpFlow(...args),
  };
});

describe("forgot phone send failure", () => {
  beforeEach(() => {
    cleanup();
    mocks.startPhoneOtpFlow.mockReset();
    mocks.startPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    });
  });

  it("shows one in-form alert for Firebase -39, including on repeat", async () => {
    await i18n.changeLanguage("en");
    const refused = i18n.t("auth.firebaseSendNumberRefused");
    const user = userEvent.setup();
    render(<Forgot />);
    const input = screen.getByLabelText(i18n.t("auth.phoneNumber"));
    await user.click(input);
    await user.paste("1012345678");
    await user.click(screen.getByRole("button", { name: i18n.t("common.sendCode") }));

    await waitFor(() => {
      expect(screen.getAllByTestId("auth-phone-send-error")).toHaveLength(1);
      expect(screen.getByTestId("auth-phone-send-error").textContent).toContain(
        refused.slice(0, 24),
      );
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    });

    await user.click(screen.getByRole("button", { name: i18n.t("common.sendCode") }));
    await waitFor(() => expect(mocks.startPhoneOtpFlow).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId("auth-phone-send-error")).toHaveLength(1);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});
