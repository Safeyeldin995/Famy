import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/lib/i18n";
import { OtpScreen, type OtpContextData } from "@/pages/otp";

const mockNav = vi.hoisted(() => vi.fn());
const mockResendPhoneOtpFlow = vi.hoisted(() => vi.fn());
const OTP_TEST_REFUSED = "OTP-UI-TEST-REFUSED-39";
const mockVerifyPhoneOtpCode = vi.hoisted(() => vi.fn());
const mockToast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  message: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({
    useParams: () => ({}),
    useSearch: () => ({}),
    useRouteContext: () => ({}),
  }),
  useNavigate: () => mockNav,
  // Used by AuthLayout (frame only).
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname: "/otp" } }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  createFileRoute: () => () => ({
    beforeLoad: async () => ({}),
    component: () => null,
  }),
}));

vi.mock("sonner", () => ({
  toast: mockToast,
}));

vi.mock("@/lib/otp/phoneOtpFlow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp/phoneOtpFlow")>();
  return {
    ...actual,
    resendPhoneOtpFlow: (...args: unknown[]) => mockResendPhoneOtpFlow(...args),
    verifyPhoneOtpCode: (...args: unknown[]) => mockVerifyPhoneOtpCode(...args),
    phoneOtpFlowErrorMessage: (
      error: Parameters<typeof actual.phoneOtpFlowErrorMessage>[0],
      t: Parameters<typeof actual.phoneOtpFlowErrorMessage>[1],
      retryAfter?: number,
      firebaseAuthCode?: string,
    ) => {
      if (error === "firebase_send_failed" && firebaseAuthCode === "auth/error-code:-39") {
        return OTP_TEST_REFUSED;
      }
      return actual.phoneOtpFlowErrorMessage(error, t, retryAfter, firebaseAuthCode);
    },
  };
});

vi.mock("@/lib/otp/OtpService", () => ({
  otpService: {
    abandonOtpFlow: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock("@/lib/store", () => ({
  useApp: () => ({ profile: { phone: "+201012345678" } }),
}));

vi.mock("@/components/famio/ui", () => ({
  PhoneFrame: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PrimaryButton: ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/famio/CustomerPageHero", () => ({
  CustomerPageHero: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock("@/components/auth/OtpCodeInput", () => ({
  OtpCodeInput: ({ onComplete }: { onComplete?: (v: string) => void }) => (
    <button type="button" data-testid="otp-code-input" onClick={() => onComplete?.("123456")} />
  ),
}));

const baseContext: OtpContextData = {
  ok: true,
  maskedPhone: "+20 *** *** 0633",
  purpose: "signup",
  role: "customer",
  otpExpiresIn: 300,
  resendAvailableIn: 25,
  delivery: "server",
};

const firebaseContext: OtpContextData = {
  ...baseContext,
  delivery: "firebase",
  resendAvailableIn: 0,
};

describe("OtpScreen countdown copy", () => {
  afterEach(() => cleanup());

  it("shows Arabic resend timer without English unit suffix", async () => {
    await i18n.changeLanguage("ar");
    render(<OtpScreen otpContext={baseContext} />);
    expect(screen.getByText(/يمكنك طلب رمز جديد بعد/i)).toBeTruthy();
    expect(screen.getByText(/25 ثانية/)).toBeTruthy();
    expect(screen.queryByText(/25s/)).toBeNull();
  });

  it("updates timer copy after language switch while countdown is active", async () => {
    await i18n.changeLanguage("en");
    render(<OtpScreen otpContext={baseContext} />);
    expect(screen.getByText(/25 seconds/)).toBeTruthy();
    await i18n.changeLanguage("ar");
    expect(screen.getByText(/25 ثانية/)).toBeTruthy();
  });

  it("shows resend action when cooldown reaches zero", async () => {
    const user = userEvent.setup();
    await i18n.changeLanguage("en");
    render(<OtpScreen otpContext={{ ...baseContext, resendAvailableIn: 0 }} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));
  });
});

describe("OtpScreen Firebase resend failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResendPhoneOtpFlow.mockReset();
  });

  afterEach(() => {
    cleanup();
    void i18n.changeLanguage("en");
  });

  it("navigates to login and shows send-failed toast when resend abandons flow (confirm failure)", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      flowAbandoned: true,
    });

    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalled();
      expect(mockNav).toHaveBeenCalledWith({ to: "/login", replace: true });
    });
    expect(mockToast.success).not.toHaveBeenCalled();
    const errorArg = mockToast.error.mock.calls[0]?.[0] as string;
    expect(errorArg).toMatch(/verification message|send/i);
  });

  it("navigates to forgot when reset flow resend abandons after send failure", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      flowAbandoned: true,
    });

    const user = userEvent.setup();
    render(<OtpScreen otpContext={{ ...firebaseContext, purpose: "reset" }} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(mockNav).toHaveBeenCalledWith({ to: "/auth/forgot", replace: true });
    });
    expect(mockToast.success).not.toHaveBeenCalled();
  });

  it("restarts an online-web reset at the /online forgot page", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      flowAbandoned: true,
    });

    const user = userEvent.setup();
    render(
      <OtpScreen
        otpContext={{ ...firebaseContext, purpose: "reset" }}
        loginPath="/online/login"
        forgotPath="/online/forgot-phone"
      />,
    );
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(mockNav).toHaveBeenCalledWith({ to: "/online/forgot-phone", replace: true });
    });
  });

  it("shows code sent only after successful resend", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({ ok: true, retryAfter: 30 });

    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith("Code sent.");
    });
    expect(mockNav).not.toHaveBeenCalled();
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it("shows one in-form alert without toast when resend fails without abandon (rate limit)", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "rate_limited",
      retryAfter: 30,
    });

    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() =>
      expect(screen.getByTestId("otp-inline-error").textContent?.length).toBeGreaterThan(0),
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockToast.success).not.toHaveBeenCalled();
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("shows one in-form alert for Firebase -39 resend without abandon, including on repeat", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    });

    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(screen.getAllByTestId("otp-inline-error")).toHaveLength(1);
      expect(screen.getByTestId("otp-inline-error").textContent).toBe(OTP_TEST_REFUSED);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    });
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockNav).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /Resend code/i }));
    await waitFor(() => expect(mockResendPhoneOtpFlow).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId("otp-inline-error")).toHaveLength(1);
    expect(screen.getByTestId("otp-inline-error").textContent).toBe(OTP_TEST_REFUSED);
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it("still leaves OTP screen when abandon could not be confirmed (intentCleared false)", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockResolvedValue({
      ok: false,
      error: "firebase_send_failed",
      flowAbandoned: true,
      intentCleared: false,
    });

    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalledWith(
        "Could not send verification SMS. Try again later.",
      );
      expect(mockNav).toHaveBeenCalledWith({ to: "/login", replace: true });
    });
    expect(screen.queryByRole("button", { name: /Sending/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Resend code/i })).toBeTruthy();
  });

  it("clears resend loading when resendPhoneOtpFlow rejects unexpectedly", async () => {
    await i18n.changeLanguage("en");
    mockResendPhoneOtpFlow.mockRejectedValue(new Error("transport"));

    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByRole("button", { name: /Resend code/i }));

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalledWith(
        "Could not send verification SMS. Try again later.",
      );
      expect(mockNav).toHaveBeenCalledWith({ to: "/login", replace: true });
    });
    expect(screen.queryByRole("button", { name: /Sending/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Resend code/i })).toBeTruthy();
  });
});

describe("OtpScreen Firebase session message", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyPhoneOtpCode.mockReset();
  });
  afterEach(() => cleanup());

  it("does not show a session-expired message on mount", async () => {
    await i18n.changeLanguage("en");
    render(<OtpScreen otpContext={firebaseContext} />);
    expect(screen.queryByText(/session expired on this page/i)).toBeNull();
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it("shows the session message only when verify reports a lost session", async () => {
    await i18n.changeLanguage("en");
    mockVerifyPhoneOtpCode.mockResolvedValue({ ok: false, error: "firebase_session_lost" });
    const user = userEvent.setup();
    render(<OtpScreen otpContext={firebaseContext} />);
    await user.click(screen.getByTestId("otp-code-input"));
    await waitFor(() => expect(mockToast.error).toHaveBeenCalled());
    expect(screen.getByText(/session expired on this page/i)).toBeTruthy();
  });
});
